/**
 * Rotas HTTP do fluxo /authorize — Etapa 4 (tela de login e consentimento).
 *
 * O `authorizationHandler` do SDK MCP foi desenhado para uma única
 * requisição de navegador que termina num redirect imediato, sem um passo
 * de consentimento explícito. Como aqui a UI de consentimento é uma SPA
 * React (ver src/components/auth/OAuthAuthorizePage.tsx), o fluxo é
 * dividido em duas chamadas JSON, ambas autenticadas com o MESMO Firebase ID
 * Token já usado pelo restante do app (nunca repassado ao cliente OAuth):
 *
 *   GET  /api/oauth/authorize/details  — valida client_id/redirect_uri/PKCE
 *                                        e devolve os dados para renderizar a
 *                                        tela de consentimento (somente leitura,
 *                                        não emite nenhum code).
 *   POST /api/oauth/authorize/decision — revalida tudo de novo (nunca confia
 *                                        que /details foi chamado antes) e,
 *                                        se aprovado, chama
 *                                        FirestoreOAuthProvider.authorize()
 *                                        (Etapa 3) para emitir o
 *                                        authorization code; se recusado,
 *                                        monta um redirect de erro
 *                                        (access_denied) sem chamar o provider.
 *
 * `redirectUriMatches` é reaproveitado do próprio SDK MCP — a mesma checagem
 * usada pelo authorizationHandler oficial, incluindo a relaxação de porta
 * para loopback do RFC 8252.
 */
import type { Request, Response } from 'express';
import { redirectUriMatches } from '@modelcontextprotocol/sdk/server/auth/handlers/authorize.js';
import { OAuthError } from '@modelcontextprotocol/sdk/server/auth/errors.js';
import type { OAuthClientInformationFull } from '@modelcontextprotocol/sdk/shared/auth.js';
import { verifyAuthToken as defaultVerifyAuthToken } from '../authContext';
import type { AuthenticatedUser } from '../authContext';
import { S256_CODE_CHALLENGE_PATTERN } from './provider';
import type { FirestoreOAuthProvider, OAuthAuthorizeRequest } from './provider';

type VerifyAuthTokenFn = (req: Request) => Promise<AuthenticatedUser | null>;

export interface OAuthAuthorizeRouteOptions {
  /** Injeção de dependência para testes. Em produção usa sempre o verifyAuthToken real (Firebase Admin). */
  verifyAuthToken?: VerifyAuthTokenFn;
}

interface ParsedAuthorizeRequest {
  clientId: string;
  redirectUri: string;
  responseType: string;
  codeChallenge: string;
  codeChallengeMethod: string;
  scope: string;
  state?: string;
  resource?: string;
}

function parseAuthorizeParams(source: Record<string, unknown>): ParsedAuthorizeRequest {
  const str = (key: string): string => (typeof source[key] === 'string' ? (source[key] as string) : '');
  return {
    clientId: str('client_id'),
    redirectUri: str('redirect_uri'),
    responseType: str('response_type'),
    codeChallenge: str('code_challenge'),
    codeChallengeMethod: str('code_challenge_method'),
    scope: str('scope'),
    state: typeof source.state === 'string' ? (source.state as string) : undefined,
    resource: typeof source.resource === 'string' ? (source.resource as string) : undefined,
  };
}

function safeParseResourceUrl(resource?: string): URL | undefined {
  if (!resource) return undefined;
  try {
    return new URL(resource);
  } catch {
    return undefined;
  }
}

/** Erros que NÃO podem ser comunicados via redirect: não há uma URI segura conhecida ainda. */
class PreRedirectAuthorizeError extends Error {
  constructor(
    readonly errorCode: string,
    message: string
  ) {
    super(message);
  }
}

function buildErrorRedirectUrl(redirectUri: string, errorCode: string, description: string, state?: string): string {
  const url = new URL(redirectUri);
  url.searchParams.set('error', errorCode);
  url.searchParams.set('error_description', description);
  if (state !== undefined) {
    url.searchParams.set('state', state);
  }
  return url.toString();
}

/**
 * Resolve e valida client_id + redirect_uri — as únicas checagens que devem
 * resultar em resposta direta (nunca em redirect), pois só depois delas
 * temos uma URI de confiança para onde mandar o usuário de volta.
 */
async function resolveClientAndValidateRedirectUri(
  provider: FirestoreOAuthProvider,
  clientId: string,
  redirectUri: string
): Promise<OAuthClientInformationFull> {
  if (!clientId) {
    throw new PreRedirectAuthorizeError('invalid_request', 'client_id é obrigatório.');
  }
  if (!redirectUri) {
    throw new PreRedirectAuthorizeError('invalid_request', 'redirect_uri é obrigatório.');
  }

  const client = await provider.clientsStore.getClient(clientId);
  if (!client) {
    throw new PreRedirectAuthorizeError('invalid_client', 'client_id desconhecido.');
  }
  if (!client.redirect_uris.some(registered => redirectUriMatches(redirectUri, registered))) {
    throw new PreRedirectAuthorizeError('invalid_request', 'redirect_uri não registrada para este client_id.');
  }
  return client;
}

/** Validações posteriores à checagem de redirect_uri: já podem (e devem) ir via redirect com error=. */
function validateRedirectEligible(parsed: ParsedAuthorizeRequest): { errorCode: string; description: string } | null {
  if (parsed.responseType !== 'code') {
    return { errorCode: 'unsupported_response_type', description: 'Apenas response_type=code é suportado.' };
  }
  if (parsed.codeChallengeMethod !== 'S256' || !S256_CODE_CHALLENGE_PATTERN.test(parsed.codeChallenge)) {
    return {
      errorCode: 'invalid_request',
      description: 'code_challenge (PKCE, método S256) ausente ou em formato inválido.',
    };
  }
  return null;
}

/**
 * GET /api/oauth/authorize/details — somente leitura, usada pela SPA para
 * exibir "qual cliente está pedindo acesso" antes do usuário decidir.
 */
export function createOAuthAuthorizeDetailsHandler(
  provider: FirestoreOAuthProvider,
  options: OAuthAuthorizeRouteOptions = {}
) {
  const verifyAuthToken = options.verifyAuthToken ?? defaultVerifyAuthToken;

  return async (req: Request, res: Response): Promise<void> => {
    // --- Logging temporário de investigação (ofid_ffed0064a184bfdc) ---
    // Não loga Authorization/Firebase ID Token, code, tokens ou secrets.
    const logClientId = typeof req.query.client_id === 'string' ? req.query.client_id : '(vazio)';
    const logRedirectUri = typeof req.query.redirect_uri === 'string' ? req.query.redirect_uri : '(vazio)';
    console.log(
      `[OAuth][GET /api/oauth/authorize/details] entrada client_id=${logClientId} redirect_uri=${logRedirectUri}`
    );

    try {
      const authUser = await verifyAuthToken(req);
      if (!authUser) {
        console.warn('[OAuth][GET /api/oauth/authorize/details] 401 access_denied (usuário não autenticado)');
        res.status(401).json({
          error: 'access_denied',
          error_description: 'Autenticação necessária para autorizar este cliente.',
        });
        return;
      }

      const parsed = parseAuthorizeParams(req.query as Record<string, unknown>);

      let client: OAuthClientInformationFull;
      try {
        client = await resolveClientAndValidateRedirectUri(provider, parsed.clientId, parsed.redirectUri);
      } catch (err) {
        if (err instanceof PreRedirectAuthorizeError) {
          console.warn(
            `[OAuth][GET /api/oauth/authorize/details] 400 ${err.errorCode}: ${err.message} (client_id=${logClientId})`
          );
          res.status(400).json({ error: err.errorCode, error_description: err.message });
          return;
        }
        throw err;
      }

      const redirectError = validateRedirectEligible(parsed);
      if (redirectError) {
        console.warn(
          `[OAuth][GET /api/oauth/authorize/details] erro pré-redirect client_id=${client.client_id} error=${redirectError.errorCode}: ${redirectError.description}`
        );
        res.json({
          redirectUrl: buildErrorRedirectUrl(
            parsed.redirectUri,
            redirectError.errorCode,
            redirectError.description,
            parsed.state
          ),
        });
        return;
      }

      console.log(`[OAuth][GET /api/oauth/authorize/details] 200 ok client_id=${client.client_id}`);
      res.json({
        clientId: client.client_id,
        clientName: client.client_name || client.client_id,
        redirectUri: parsed.redirectUri,
        scope: parsed.scope,
        state: parsed.state,
        userEmail: authUser.email,
      });
    } catch (err) {
      console.error('[GET /api/oauth/authorize/details Error]', err);
      if (!res.headersSent) {
        res.status(500).json({ error: 'server_error', error_description: 'Erro interno ao validar a solicitação.' });
      }
    }
  };
}

/**
 * POST /api/oauth/authorize/decision — chamada quando o usuário clica em
 * "Autorizar" ou "Recusar" na tela de consentimento.
 */
export function createOAuthAuthorizeDecisionHandler(
  provider: FirestoreOAuthProvider,
  options: OAuthAuthorizeRouteOptions = {}
) {
  const verifyAuthToken = options.verifyAuthToken ?? defaultVerifyAuthToken;

  return async (req: Request, res: Response): Promise<void> => {
    // --- Logging temporário de investigação (ofid_ffed0064a184bfdc) ---
    // Não loga Authorization/Firebase ID Token, code, tokens ou secrets.
    const logClientId = typeof req.body?.client_id === 'string' ? req.body.client_id : '(vazio)';
    const logRedirectUri = typeof req.body?.redirect_uri === 'string' ? req.body.redirect_uri : '(vazio)';
    const logApprove = req.body?.approve === true ? 'aprovado' : req.body?.approve === false ? 'recusado' : '(vazio)';
    console.log(
      `[OAuth][POST /api/oauth/authorize/decision] entrada client_id=${logClientId} redirect_uri=${logRedirectUri} decisao=${logApprove}`
    );

    try {
      const authUser = await verifyAuthToken(req);
      if (!authUser) {
        console.warn('[OAuth][POST /api/oauth/authorize/decision] 401 access_denied (usuário não autenticado)');
        res.status(401).json({
          error: 'access_denied',
          error_description: 'Autenticação necessária para autorizar este cliente.',
        });
        return;
      }

      const body = (req.body ?? {}) as Record<string, unknown>;
      const parsed = parseAuthorizeParams(body);
      const approve = body.approve === true;

      let client: OAuthClientInformationFull;
      try {
        client = await resolveClientAndValidateRedirectUri(provider, parsed.clientId, parsed.redirectUri);
      } catch (err) {
        if (err instanceof PreRedirectAuthorizeError) {
          console.warn(
            `[OAuth][POST /api/oauth/authorize/decision] 400 ${err.errorCode}: ${err.message} (client_id=${logClientId})`
          );
          res.status(400).json({ error: err.errorCode, error_description: err.message });
          return;
        }
        throw err;
      }

      const redirectError = validateRedirectEligible(parsed);
      if (redirectError) {
        console.warn(
          `[OAuth][POST /api/oauth/authorize/decision] erro pré-redirect client_id=${client.client_id} error=${redirectError.errorCode}: ${redirectError.description}`
        );
        res.json({
          redirectUrl: buildErrorRedirectUrl(
            parsed.redirectUri,
            redirectError.errorCode,
            redirectError.description,
            parsed.state
          ),
        });
        return;
      }

      if (!approve) {
        console.log(
          `[OAuth][POST /api/oauth/authorize/decision] access_denied: usuário recusou client_id=${client.client_id}`
        );
        res.json({
          redirectUrl: buildErrorRedirectUrl(
            parsed.redirectUri,
            'access_denied',
            'O usuário recusou a autorização.',
            parsed.state
          ),
        });
        return;
      }

      // O Firebase ID Token já foi verificado acima pelo MESMO mecanismo usado
      // pelo resto do backend (server/authContext.ts) e NUNCA é repassado ao
      // cliente OAuth — apenas o firebaseUid resultante é propagado ao
      // provider, que o grava como `userId`/`sub` (ver server/oauth/provider.ts).
      (req as Request & OAuthAuthorizeRequest).authenticatedUser = authUser;

      let redirectUrl: string | undefined;
      const fakeRes = {
        req,
        redirect: (url: string) => {
          redirectUrl = url;
        },
      } as unknown as Response;

      try {
        await provider.authorize(
          client,
          {
            redirectUri: parsed.redirectUri,
            codeChallenge: parsed.codeChallenge,
            scopes: parsed.scope ? parsed.scope.split(' ').filter(Boolean) : [],
            state: parsed.state,
            resource: safeParseResourceUrl(parsed.resource),
          },
          fakeRes
        );
      } catch (err) {
        if (err instanceof OAuthError) {
          console.warn(
            `[OAuth][POST /api/oauth/authorize/decision] provider.authorize falhou client_id=${client.client_id} error=${err.errorCode}: ${err.message}`
          );
          res.json({
            redirectUrl: buildErrorRedirectUrl(parsed.redirectUri, err.errorCode, err.message, parsed.state),
          });
          return;
        }
        throw err;
      }

      // Nunca logar redirectUrl: contém o authorization code na querystring.
      console.log(
        `[OAuth][POST /api/oauth/authorize/decision] autorização concedida client_id=${client.client_id}, redirecionando`
      );
      res.json({ redirectUrl });
    } catch (err) {
      console.error('[POST /api/oauth/authorize/decision Error]', err);
      if (!res.headersSent) {
        res.status(500).json({ error: 'server_error', error_description: 'Erro interno ao processar a autorização.' });
      }
    }
  };
}
