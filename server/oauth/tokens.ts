/**
 * Emissão e verificação de tokens do provider OAuth do MCP — Etapa 3.
 *
 * - Access tokens: JWT HS256 assinados com MCP_OAUTH_JWT_SECRET, de curta
 *   duração, com `sub` = firebaseUid e `iss`/`aud` = MCP_ISSUER_URL.
 * - Authorization codes e refresh tokens: valores opacos aleatórios; apenas
 *   o hash SHA-256 é persistido no Firestore, nunca o valor em texto puro.
 *
 * Importante: nenhuma função aqui deve logar o valor bruto de um código ou
 * token — apenas mensagens de erro genéricas.
 */
import * as crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { InvalidTokenError } from '@modelcontextprotocol/sdk/server/auth/errors.js';
import { getOAuthIssuerUrl, getOAuthJwtSecret } from './config';
import type { OAuthAccessTokenClaims } from './types';

/** Access tokens são de curta duração. */
export const ACCESS_TOKEN_TTL_SECONDS = 60 * 60; // 1 hora

/**
 * Authorization codes devem ser trocados logo após o redirect. 60s se
 * mostrou curto demais na prática: qualquer latência entre o redirect do
 * navegador de volta ao cliente OAuth e a chamada servidor-a-servidor a
 * /token (handshake TLS, processamento no backend do cliente, rede) fazia o
 * code expirar antes da troca, retornando invalid_grant em /token logo após
 * o usuário clicar em Autorizar (ver investigação ofid_aac7dd1ce0b64cae).
 */
export const AUTHORIZATION_CODE_TTL_SECONDS = 300; // 5 minutos

/** Refresh tokens vivem bem mais que access tokens, mas são revogáveis a qualquer momento. */
export const REFRESH_TOKEN_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 dias

const JWT_ALGORITHM: jwt.Algorithm = 'HS256';

/** Gera um valor opaco aleatório (authorization code ou refresh token), em hex. */
export function generateOpaqueToken(byteLength = 32): string {
  return crypto.randomBytes(byteLength).toString('hex');
}

/** Hash SHA-256 (hex) usado como chave de persistência de codes/refresh tokens. */
export function hashOpaqueToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export interface SignAccessTokenParams {
  /** firebaseUid do usuário dono do token. */
  sub: string;
  clientId: string;
  scope: string;
}

export interface SignedAccessToken {
  token: string;
  /** Segundos desde a época em que o token expira. */
  expiresAt: number;
  jti: string;
}

/**
 * Assina um access token JWT (HS256) com MCP_OAUTH_JWT_SECRET.
 * `sub` é sempre o firebaseUid do usuário — nunca o client_id.
 */
export function signAccessTokenJwt(params: SignAccessTokenParams): SignedAccessToken {
  const secret = getOAuthJwtSecret();
  const issuer = getOAuthIssuerUrl();
  const jti = crypto.randomUUID();
  const expiresAt = Math.floor(Date.now() / 1000) + ACCESS_TOKEN_TTL_SECONDS;

  const token = jwt.sign(
    {
      scope: params.scope,
      client_id: params.clientId,
    },
    secret,
    {
      algorithm: JWT_ALGORITHM,
      issuer,
      audience: issuer,
      subject: params.sub,
      jwtid: jti,
      expiresIn: ACCESS_TOKEN_TTL_SECONDS,
    }
  );

  return { token, expiresAt, jti };
}

/**
 * Verifica um access token JWT emitido por `signAccessTokenJwt`. Lança
 * `InvalidTokenError` (SDK MCP) para qualquer falha — assinatura inválida,
 * expirado, issuer/audience incorretos, malformado ou faltando claims
 * obrigatórias. Nunca inclui o token bruto nem o erro interno do `jsonwebtoken`
 * na mensagem lançada, para não vazar material sensível em logs.
 */
export function verifyAccessTokenJwt(token: string): OAuthAccessTokenClaims {
  const secret = getOAuthJwtSecret();
  const issuer = getOAuthIssuerUrl();

  let decoded: jwt.JwtPayload;
  try {
    const result = jwt.verify(token, secret, {
      algorithms: [JWT_ALGORITHM],
      issuer,
      audience: issuer,
    });
    if (typeof result === 'string') {
      throw new Error('unexpected string payload');
    }
    decoded = result;
  } catch {
    throw new InvalidTokenError('Access token inválido ou expirado.');
  }

  if (
    typeof decoded.sub !== 'string' ||
    typeof decoded.client_id !== 'string' ||
    typeof decoded.scope !== 'string' ||
    typeof decoded.iat !== 'number' ||
    typeof decoded.exp !== 'number' ||
    typeof decoded.jti !== 'string'
  ) {
    throw new InvalidTokenError('Access token com claims inválidas.');
  }

  return {
    iss: issuer,
    aud: issuer,
    sub: decoded.sub,
    client_id: decoded.client_id,
    scope: decoded.scope,
    iat: decoded.iat,
    exp: decoded.exp,
    jti: decoded.jti,
  };
}
