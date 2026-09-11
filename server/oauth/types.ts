/**
 * Tipos do provider OAuth 2.1 do MCP (RFC 6749/7591/8414 + PKCE via RFC 7636).
 * Apenas estruturas de dados — nenhuma lógica de endpoint é implementada aqui.
 * Usado pelas próximas etapas: provider, /authorize, /token, DCR e middleware do /mcp.
 */

// ---------------------------------------------------------------------------
// Client (Dynamic Client Registration - RFC 7591)
// ---------------------------------------------------------------------------

export type OAuthGrantType = 'authorization_code' | 'refresh_token';

export type OAuthResponseType = 'code';

export type OAuthTokenEndpointAuthMethod = 'none' | 'client_secret_basic' | 'client_secret_post';

export type PkceCodeChallengeMethod = 'S256';

/**
 * Documento persistido na coleção `oauthClients`, indexado por client_id.
 * Espelha `OAuthClientInformationFull` do SDK MCP (RFC 7591), exceto
 * `client_secret`: o valor em texto puro nunca é persistido — apenas seu
 * hash SHA-256 é salvo em `clientSecretHash` (ausente para clientes
 * públicos, isto é, `token_endpoint_auth_method === 'none'`).
 * Ver `server/oauth/clientsStore.ts`.
 */
export interface OAuthClientFirestoreRecord {
  client_id: string;
  client_id_issued_at?: number;
  client_secret_expires_at?: number;
  clientSecretHash?: string;
  redirect_uris: string[];
  token_endpoint_auth_method?: string;
  grant_types?: string[];
  response_types?: string[];
  client_name?: string;
  client_uri?: string;
  logo_uri?: string;
  scope?: string;
  contacts?: string[];
  tos_uri?: string;
  policy_uri?: string;
  jwks_uri?: string;
  jwks?: unknown;
  software_id?: string;
  software_version?: string;
  software_statement?: string;
  createdAt: string;
  updatedAt: string;
}

// ---------------------------------------------------------------------------
// Authorization Code (com PKCE obrigatório)
// ---------------------------------------------------------------------------

/**
 * Documento persistido na coleção `oauthAuthorizationCodes`, indexado pelo
 * hash do código de autorização emitido em /authorize e trocado em /token.
 * Uso único: `used` é marcado true assim que o código é trocado, e uma nova
 * tentativa de troca do mesmo código deve revogar os tokens já emitidos.
 */
export interface OAuthAuthorizationCodeRecord {
  codeHash: string;
  clientId: string;
  userId: string;
  redirectUri: string;
  scope: string;
  codeChallenge: string;
  codeChallengeMethod: PkceCodeChallengeMethod;
  createdAt: string;
  expiresAt: string;
  used: boolean;
}

// ---------------------------------------------------------------------------
// Refresh Token
// ---------------------------------------------------------------------------

/**
 * Documento persistido na coleção `oauthRefreshTokens`, indexado pelo hash
 * SHA-256 do refresh token bruto (o valor bruto nunca é armazenado).
 */
export interface OAuthRefreshTokenRecord {
  tokenHash: string;
  clientId: string;
  userId: string;
  scope: string;
  createdAt: string;
  expiresAt: string;
  revoked: boolean;
  /** Preenchido quando este token é trocado por um novo (rotação de refresh token). */
  replacedByTokenHash?: string;
}

// ---------------------------------------------------------------------------
// Access Token (JWT assinado com MCP_OAUTH_JWT_SECRET)
// ---------------------------------------------------------------------------

/** Claims do access token JWT emitido pelo endpoint /token. */
export interface OAuthAccessTokenClaims {
  iss: string;
  aud: string;
  sub: string;
  client_id: string;
  scope: string;
  iat: number;
  exp: number;
  jti: string;
}

// ---------------------------------------------------------------------------
// Respostas HTTP padrão (RFC 6749)
// ---------------------------------------------------------------------------

export type OAuthErrorCode =
  | 'invalid_request'
  | 'invalid_client'
  | 'invalid_grant'
  | 'unauthorized_client'
  | 'unsupported_grant_type'
  | 'invalid_scope'
  | 'access_denied'
  | 'server_error'
  | 'temporarily_unavailable';

export interface OAuthErrorResponse {
  error: OAuthErrorCode;
  error_description?: string;
  error_uri?: string;
}

export interface OAuthTokenResponse {
  access_token: string;
  token_type: 'Bearer';
  expires_in: number;
  refresh_token?: string;
  scope?: string;
}

/** Metadata do authorization server (RFC 8414), servida em /.well-known/oauth-authorization-server. */
export interface OAuthAuthorizationServerMetadata {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  registration_endpoint?: string;
  scopes_supported?: string[];
  response_types_supported: OAuthResponseType[];
  grant_types_supported: OAuthGrantType[];
  token_endpoint_auth_methods_supported: OAuthTokenEndpointAuthMethod[];
  code_challenge_methods_supported: PkceCodeChallengeMethod[];
}
