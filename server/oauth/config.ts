/**
 * Configuração e acesso a dados do provider OAuth 2.1 do MCP.
 * Etapa 1: apenas fundação (env vars + coleções Firestore). Nenhum endpoint
 * ou lógica de emissão/verificação de token é implementada aqui.
 *
 * As coleções abaixo só são lidas/escritas pelo backend via Firebase Admin
 * SDK, que ignora firestore.rules. Como nenhuma regra em firestore.rules
 * cobre essas coleções, o SDK cliente (não-Admin) já é bloqueado por padrão
 * — não é necessário alterar firestore.rules.
 */
import type { Firestore, CollectionReference } from 'firebase-admin/firestore';
import type {
  OAuthClientFirestoreRecord,
  OAuthAuthorizationCodeRecord,
  OAuthRefreshTokenRecord,
} from './types';

// ---------------------------------------------------------------------------
// Coleções Firestore (somente backend/Admin SDK)
// ---------------------------------------------------------------------------

export const OAUTH_CLIENTS_COLLECTION = 'oauthClients';
export const OAUTH_AUTHORIZATION_CODES_COLLECTION = 'oauthAuthorizationCodes';
export const OAUTH_REFRESH_TOKENS_COLLECTION = 'oauthRefreshTokens';

export function getOAuthClientsCollection(
  firestore: Firestore
): CollectionReference<OAuthClientFirestoreRecord> {
  return firestore.collection(
    OAUTH_CLIENTS_COLLECTION
  ) as CollectionReference<OAuthClientFirestoreRecord>;
}

export function getOAuthAuthorizationCodesCollection(
  firestore: Firestore
): CollectionReference<OAuthAuthorizationCodeRecord> {
  return firestore.collection(
    OAUTH_AUTHORIZATION_CODES_COLLECTION
  ) as CollectionReference<OAuthAuthorizationCodeRecord>;
}

export function getOAuthRefreshTokensCollection(
  firestore: Firestore
): CollectionReference<OAuthRefreshTokenRecord> {
  return firestore.collection(
    OAUTH_REFRESH_TOKENS_COLLECTION
  ) as CollectionReference<OAuthRefreshTokenRecord>;
}

// ---------------------------------------------------------------------------
// Variáveis de ambiente
// ---------------------------------------------------------------------------

const DEFAULT_ISSUER_URL = 'https://task-flow-uthv.onrender.com';

/**
 * URL emissora (iss) usada nos metadados do authorization server e nos
 * claims do access token JWT. Configurável via MCP_ISSUER_URL; cai para o
 * domínio público de produção quando a variável não está definida.
 */
export function getOAuthIssuerUrl(): string {
  const configured = process.env.MCP_ISSUER_URL?.trim();
  const issuer = configured || DEFAULT_ISSUER_URL;
  return issuer.replace(/\/+$/, '');
}

/**
 * Segredo usado para assinar/verificar os access tokens JWT emitidos pelo
 * endpoint /token (implementado em etapa futura). Lançar erro somente quando
 * efetivamente solicitado, para não afetar o comportamento atual do servidor
 * (que ainda não assina nem verifica tokens OAuth).
 */
export function getOAuthJwtSecret(): string {
  const secret = process.env.MCP_OAUTH_JWT_SECRET?.trim();
  if (!secret) {
    throw new Error(
      'MCP_OAUTH_JWT_SECRET não está configurado. Defina essa variável de ambiente antes de emitir ou verificar access tokens OAuth.'
    );
  }
  return secret;
}

/** Indica se o provider OAuth tem o segredo de assinatura configurado, sem lançar erro. */
export function isOAuthJwtSecretConfigured(): boolean {
  return Boolean(process.env.MCP_OAUTH_JWT_SECRET?.trim());
}
