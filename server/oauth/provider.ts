/**
 * Núcleo do OAuth Provider do MCP — Etapa 3.
 *
 * Implementa `OAuthServerProvider` (SDK MCP) sobre Firestore:
 * - Authorization codes: uso único, expiração curta, vinculados a
 *   client_id + redirect_uri + PKCE (S256) + firebaseUid do usuário.
 * - Access tokens: JWT HS256 assinados com MCP_OAUTH_JWT_SECRET (ver
 *   `./tokens.ts`), `sub` = firebaseUid, `iss`/`aud` = MCP_ISSUER_URL.
 * - Refresh tokens: valores opacos, persistidos (hash) e revogáveis, com
 *   rotação a cada uso (o antigo é revogado ao emitir o novo).
 *
 * NÃO implementado ainda (etapas futuras): tela de login/consentimento,
 * integração com /mcp, rotas HTTP (/authorize, /token, /revoke).
 *
 * Nunca logar client_secret, código de autorização ou token em texto puro.
 */
import type { Response } from 'express';
import type { Firestore } from 'firebase-admin/firestore';
import { verifyChallenge } from 'pkce-challenge';
import type {
  OAuthServerProvider,
  AuthorizationParams,
} from '@modelcontextprotocol/sdk/server/auth/provider.js';
import type { OAuthRegisteredClientsStore } from '@modelcontextprotocol/sdk/server/auth/clients.js';
import type {
  OAuthClientInformationFull,
  OAuthTokens,
  OAuthTokenRevocationRequest,
} from '@modelcontextprotocol/sdk/shared/auth.js';
import type { AuthInfo } from '@modelcontextprotocol/sdk/server/auth/types.js';
import {
  InvalidRequestError,
  InvalidGrantError,
  InvalidScopeError,
  AccessDeniedError,
} from '@modelcontextprotocol/sdk/server/auth/errors.js';
import type { AuthenticatedUser } from '../authContext';
import { getOAuthAuthorizationCodesCollection, getOAuthRefreshTokensCollection } from './config';
import type { OAuthAuthorizationCodeRecord, OAuthRefreshTokenRecord } from './types';
import {
  ACCESS_TOKEN_TTL_SECONDS,
  AUTHORIZATION_CODE_TTL_SECONDS,
  REFRESH_TOKEN_TTL_SECONDS,
  generateOpaqueToken,
  hashOpaqueToken,
  signAccessTokenJwt,
  verifyAccessTokenJwt,
} from './tokens';

/** Formato de um code_challenge S256: base64url de um digest SHA-256 (32 bytes) => sempre 43 caracteres. */
export const S256_CODE_CHALLENGE_PATTERN = /^[A-Za-z0-9_-]{43}$/;

/**
 * A assinatura de `OAuthServerProvider.authorize()` é fixa pelo SDK MCP:
 * `(client, params, res)` — não recebe o usuário autenticado diretamente.
 * A futura tela de login/consentimento é responsável por autenticar o
 * usuário e popular `req.authenticatedUser` ANTES de chamar
 * `provider.authorize(...)`; lemos esse campo aqui via `res.req`.
 */
export interface OAuthAuthorizeRequest {
  authenticatedUser?: AuthenticatedUser;
}

function scopesToString(scopes: string[] | undefined): string {
  return (scopes ?? []).filter(Boolean).join(' ');
}

/**
 * Implementação Firestore de `OAuthServerProvider` (SDK MCP).
 */
export class FirestoreOAuthProvider implements OAuthServerProvider {
  /**
   * O PKCE é validado por este provider (dentro de exchangeAuthorizationCode),
   * não pelo tokenHandler do SDK. Isso evita duplicidade/ambiguidade entre a
   * validação embutida do SDK e a nossa, e garante que exchangeAuthorizationCode
   * seja auto-suficiente e testável isoladamente (a própria interface do SDK
   * documenta que skipLocalPkceValidation deve ser true quando "o servidor
   * upstream" — aqui, nós mesmos — realiza a validação de fato).
   */
  readonly skipLocalPkceValidation = true;

  constructor(
    private readonly firestore: Firestore,
    private readonly registeredClientsStore: OAuthRegisteredClientsStore
  ) {}

  get clientsStore(): OAuthRegisteredClientsStore {
    return this.registeredClientsStore;
  }

  async authorize(client: OAuthClientInformationFull, params: AuthorizationParams, res: Response): Promise<void> {
    if (!client.redirect_uris.includes(params.redirectUri)) {
      throw new InvalidRequestError('redirect_uri não registrada para este client_id.');
    }

    if (!params.codeChallenge || !S256_CODE_CHALLENGE_PATTERN.test(params.codeChallenge)) {
      throw new InvalidRequestError('code_challenge (PKCE, método S256) ausente ou em formato inválido.');
    }

    const authenticatedUser = (res.req as unknown as OAuthAuthorizeRequest | undefined)?.authenticatedUser;
    if (!authenticatedUser) {
      throw new AccessDeniedError(
        'Usuário não autenticado. A tela de login/consentimento (etapa futura) deve autenticar o usuário antes de chamar authorize().'
      );
    }

    const rawCode = generateOpaqueToken();
    const codeHash = hashOpaqueToken(rawCode);
    const now = new Date();
    const record: OAuthAuthorizationCodeRecord = {
      codeHash,
      clientId: client.client_id,
      userId: authenticatedUser.uid,
      redirectUri: params.redirectUri,
      scope: scopesToString(params.scopes),
      codeChallenge: params.codeChallenge,
      codeChallengeMethod: 'S256',
      createdAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + AUTHORIZATION_CODE_TTL_SECONDS * 1000).toISOString(),
      used: false,
    };

    await getOAuthAuthorizationCodesCollection(this.firestore).doc(codeHash).set(record);

    // Logging temporário de investigação (ofid_ffed0064a184bfdc): nunca loga
    // o code/hash, apenas metadados não sensíveis da criação.
    console.log(
      `[OAuth][provider.authorize] authorization code criado clientId=${client.client_id} userId=${authenticatedUser.uid} expiresAt=${record.expiresAt}`
    );

    const redirectUrl = new URL(params.redirectUri);
    redirectUrl.searchParams.set('code', rawCode);
    if (params.state !== undefined) {
      redirectUrl.searchParams.set('state', params.state);
    }
    res.redirect(redirectUrl.toString());
  }

  async challengeForAuthorizationCode(
    client: OAuthClientInformationFull,
    authorizationCode: string
  ): Promise<string> {
    const codeHash = hashOpaqueToken(authorizationCode);
    const snap = await getOAuthAuthorizationCodesCollection(this.firestore).doc(codeHash).get();
    if (!snap.exists) {
      throw new InvalidGrantError('Código de autorização inválido.');
    }
    const record = snap.data() as OAuthAuthorizationCodeRecord;
    if (record.clientId !== client.client_id) {
      throw new InvalidGrantError('Código de autorização não foi emitido para este client_id.');
    }
    return record.codeChallenge;
  }

  async exchangeAuthorizationCode(
    client: OAuthClientInformationFull,
    authorizationCode: string,
    codeVerifier?: string,
    redirectUri?: string,
    resource?: URL
  ): Promise<OAuthTokens> {
    // --- Logging temporário de investigação (ofid_ffed0064a184bfdc) ---
    // Wrapper fino em torno da lógica original (movida, inalterada, para
    // exchangeAuthorizationCodeInternal): captura nome/mensagem/stack de
    // QUALQUER exceção (incluindo InvalidGrantError etc., já esperadas) e
    // relança o MESMO objeto de erro, preservando exatamente o
    // comportamento/status atual (400 para OAuthError, 500 para o resto,
    // decidido pelo tokenHandler do SDK). Nunca loga o code, tokens,
    // client_secret, code_verifier ou o header Authorization.
    try {
      return await this.exchangeAuthorizationCodeInternal(client, authorizationCode, codeVerifier, redirectUri, resource);
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      console.error(
        `[OAuth][provider.exchangeAuthorizationCode] EXCEÇÃO client_id=${client?.client_id ?? '(desconhecido)'} grant_type=authorization_code name=${error.name} message=${error.message} stack=${error.stack}`
      );
      throw err;
    }
  }

  private async exchangeAuthorizationCodeInternal(
    client: OAuthClientInformationFull,
    authorizationCode: string,
    codeVerifier?: string,
    redirectUri?: string,
    _resource?: URL
  ): Promise<OAuthTokens> {
    if (!codeVerifier) {
      throw new InvalidGrantError('code_verifier é obrigatório (PKCE).');
    }

    const codeHash = hashOpaqueToken(authorizationCode);
    const codeDocRef = getOAuthAuthorizationCodesCollection(this.firestore).doc(codeHash);

    const refreshTokenRaw = generateOpaqueToken();
    const refreshTokenHash = hashOpaqueToken(refreshTokenRaw);
    const refreshDocRef = getOAuthRefreshTokensCollection(this.firestore).doc(refreshTokenHash);

    const { userId, scope } = await this.firestore.runTransaction(async tx => {
      const snap = await tx.get(codeDocRef);
      if (!snap.exists) {
        throw new InvalidGrantError('Código de autorização inválido.');
      }
      const data = snap.data() as OAuthAuthorizationCodeRecord;

      if (data.clientId !== client.client_id) {
        throw new InvalidGrantError('Código de autorização não foi emitido para este client_id.');
      }
      if (data.used) {
        // RFC 6749 §4.1.2: reuso de um código já trocado deve ser rejeitado.
        // Os refresh/access tokens já emitidos a partir dele expiram/são
        // revogáveis normalmente pelos fluxos de revokeToken/expiração.
        throw new InvalidGrantError('Código de autorização já foi utilizado.');
      }
      if (new Date(data.expiresAt).getTime() < Date.now()) {
        throw new InvalidGrantError('Código de autorização expirado.');
      }
      if (redirectUri !== undefined && redirectUri !== data.redirectUri) {
        throw new InvalidGrantError('redirect_uri não corresponde à utilizada na autorização.');
      }

      const pkceValid = await verifyChallenge(codeVerifier, data.codeChallenge, 'S256');
      if (!pkceValid) {
        throw new InvalidGrantError('code_verifier inválido para o code_challenge informado.');
      }

      const now = new Date();
      const refreshRecord: OAuthRefreshTokenRecord = {
        tokenHash: refreshTokenHash,
        clientId: client.client_id,
        userId: data.userId,
        scope: data.scope,
        createdAt: now.toISOString(),
        expiresAt: new Date(now.getTime() + REFRESH_TOKEN_TTL_SECONDS * 1000).toISOString(),
        revoked: false,
      };

      tx.update(codeDocRef, { used: true });
      tx.set(refreshDocRef, refreshRecord);

      return { userId: data.userId, scope: data.scope };
    });

    const { token: accessToken } = signAccessTokenJwt({ sub: userId, clientId: client.client_id, scope });

    // Logging temporário de investigação (ofid_ffed0064a184bfdc): nunca loga
    // o code, o access_token nem o refresh_token, apenas o resultado da troca.
    console.log(
      `[OAuth][provider.exchangeAuthorizationCode] troca concluída com sucesso clientId=${client.client_id} userId=${userId}`
    );

    return {
      access_token: accessToken,
      token_type: 'Bearer',
      expires_in: ACCESS_TOKEN_TTL_SECONDS,
      refresh_token: refreshTokenRaw,
      scope,
    };
  }

  async exchangeRefreshToken(
    client: OAuthClientInformationFull,
    refreshToken: string,
    scopes?: string[],
    _resource?: URL
  ): Promise<OAuthTokens> {
    const oldTokenHash = hashOpaqueToken(refreshToken);
    const oldDocRef = getOAuthRefreshTokensCollection(this.firestore).doc(oldTokenHash);

    const newRefreshTokenRaw = generateOpaqueToken();
    const newTokenHash = hashOpaqueToken(newRefreshTokenRaw);
    const newDocRef = getOAuthRefreshTokensCollection(this.firestore).doc(newTokenHash);

    const { userId, scope } = await this.firestore.runTransaction(async tx => {
      const snap = await tx.get(oldDocRef);
      if (!snap.exists) {
        throw new InvalidGrantError('Refresh token inválido.');
      }
      const data = snap.data() as OAuthRefreshTokenRecord;

      if (data.clientId !== client.client_id) {
        throw new InvalidGrantError('Refresh token não foi emitido para este client_id.');
      }
      if (data.revoked) {
        throw new InvalidGrantError('Refresh token revogado.');
      }
      if (new Date(data.expiresAt).getTime() < Date.now()) {
        throw new InvalidGrantError('Refresh token expirado.');
      }

      // RFC 6749 §6: o escopo solicitado no refresh nunca pode exceder o
      // originalmente concedido.
      let effectiveScope = data.scope;
      if (scopes && scopes.length > 0) {
        const grantedScopes = new Set(data.scope.split(' ').filter(Boolean));
        const invalidScope = scopes.find(requested => !grantedScopes.has(requested));
        if (invalidScope) {
          throw new InvalidScopeError(`Escopo "${invalidScope}" excede o concedido originalmente.`);
        }
        effectiveScope = scopes.join(' ');
      }

      const now = new Date();
      const newRecord: OAuthRefreshTokenRecord = {
        tokenHash: newTokenHash,
        clientId: client.client_id,
        userId: data.userId,
        // O novo refresh token preserva o escopo ORIGINAL completo, não o
        // escopo (possivelmente reduzido) solicitado nesta troca específica.
        scope: data.scope,
        createdAt: now.toISOString(),
        expiresAt: new Date(now.getTime() + REFRESH_TOKEN_TTL_SECONDS * 1000).toISOString(),
        revoked: false,
      };

      // Rotação: revoga o token antigo e emite o novo atomicamente, prevenindo reuso.
      tx.set(newDocRef, newRecord);
      tx.update(oldDocRef, { revoked: true, replacedByTokenHash: newTokenHash });

      return { userId: data.userId, scope: effectiveScope };
    });

    const { token: accessToken } = signAccessTokenJwt({ sub: userId, clientId: client.client_id, scope });

    return {
      access_token: accessToken,
      token_type: 'Bearer',
      expires_in: ACCESS_TOKEN_TTL_SECONDS,
      refresh_token: newRefreshTokenRaw,
      scope,
    };
  }

  async verifyAccessToken(token: string): Promise<AuthInfo> {
    const claims = verifyAccessTokenJwt(token);
    return {
      token,
      clientId: claims.client_id,
      scopes: claims.scope ? claims.scope.split(' ').filter(Boolean) : [],
      expiresAt: claims.exp,
      extra: { firebaseUid: claims.sub },
    };
  }

  async revokeToken(client: OAuthClientInformationFull, request: OAuthTokenRevocationRequest): Promise<void> {
    // Apenas refresh tokens têm estado persistido/revogável nesta etapa.
    // Access tokens são JWTs stateless de curta duração (sem blocklist de
    // jti implementada ainda); revogar um access token aqui é um no-op
    // silencioso, consistente com o contrato da interface ("se o token for
    // inválido ou já revogado, este método não deve fazer nada").
    const tokenHash = hashOpaqueToken(request.token);
    const docRef = getOAuthRefreshTokensCollection(this.firestore).doc(tokenHash);
    const snap = await docRef.get();
    if (!snap.exists) {
      return;
    }
    const record = snap.data() as OAuthRefreshTokenRecord;
    // RFC 7009: nunca revelar a um client se um token pertence a outro client.
    if (record.clientId !== client.client_id) {
      return;
    }
    if (record.revoked) {
      return;
    }
    await docRef.update({ revoked: true });
  }
}
