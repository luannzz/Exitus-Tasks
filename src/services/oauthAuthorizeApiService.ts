import { getCurrentAuthToken } from './invitationApiService.ts';

/**
 * Cliente HTTP do fluxo /authorize (Etapa 4). Reaproveita getCurrentAuthToken
 * (o mesmo helper usado por invitationApiService) para anexar o Firebase ID
 * Token via header Authorization — exatamente como todas as outras chamadas
 * autenticadas do app. Esse token nunca é enviado ao cliente OAuth: ele
 * trafega apenas entre este app e o próprio backend do TaskFlow.
 */

export interface OAuthAuthorizeParams {
  clientId: string;
  redirectUri: string;
  responseType: string;
  codeChallenge: string;
  codeChallengeMethod: string;
  scope: string;
  state?: string;
  resource?: string;
}

export interface OAuthAuthorizeDetails {
  clientId: string;
  clientName: string;
  redirectUri: string;
  scope: string;
  state?: string;
  userEmail: string;
}

export interface OAuthAuthorizeApiResult {
  details?: OAuthAuthorizeDetails;
  redirectUrl?: string;
  error?: string;
  errorDescription?: string;
}

/** Lê os parâmetros OAuth da querystring atual (window.location.search). */
export function parseOAuthAuthorizeParamsFromLocation(search: string): OAuthAuthorizeParams {
  const params = new URLSearchParams(search);
  return {
    clientId: params.get('client_id') || '',
    redirectUri: params.get('redirect_uri') || '',
    responseType: params.get('response_type') || '',
    codeChallenge: params.get('code_challenge') || '',
    codeChallengeMethod: params.get('code_challenge_method') || '',
    scope: params.get('scope') || '',
    state: params.get('state') ?? undefined,
    resource: params.get('resource') ?? undefined,
  };
}

function toDetailsQueryString(params: OAuthAuthorizeParams): string {
  const qs = new URLSearchParams({
    client_id: params.clientId,
    redirect_uri: params.redirectUri,
    response_type: params.responseType,
    code_challenge: params.codeChallenge,
    code_challenge_method: params.codeChallengeMethod,
  });
  if (params.scope) qs.set('scope', params.scope);
  if (params.state !== undefined) qs.set('state', params.state);
  if (params.resource) qs.set('resource', params.resource);
  return qs.toString();
}

export const oauthAuthorizeApiService = {
  /** GET /api/oauth/authorize/details — valida a solicitação e retorna dados para exibir o consentimento. */
  async fetchDetails(params: OAuthAuthorizeParams): Promise<OAuthAuthorizeApiResult> {
    const token = await getCurrentAuthToken();
    if (!token) {
      throw new Error('Sessão não autenticada. Faça login novamente.');
    }

    const response = await fetch(`/api/oauth/authorize/details?${toDetailsQueryString(params)}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      return { error: data.error || 'server_error', errorDescription: data.error_description };
    }
    if (data.redirectUrl) {
      return { redirectUrl: data.redirectUrl };
    }
    return { details: data };
  },

  /** POST /api/oauth/authorize/decision — envia a decisão do usuário (aprovar/recusar). */
  async submitDecision(params: OAuthAuthorizeParams, approve: boolean): Promise<OAuthAuthorizeApiResult> {
    const token = await getCurrentAuthToken();
    if (!token) {
      throw new Error('Sessão não autenticada. Faça login novamente.');
    }

    const response = await fetch('/api/oauth/authorize/decision', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        client_id: params.clientId,
        redirect_uri: params.redirectUri,
        response_type: params.responseType,
        code_challenge: params.codeChallenge,
        code_challenge_method: params.codeChallengeMethod,
        scope: params.scope,
        state: params.state,
        resource: params.resource,
        approve,
      }),
    });
    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      return { error: data.error || 'server_error', errorDescription: data.error_description };
    }
    return { redirectUrl: data.redirectUrl };
  },
};
