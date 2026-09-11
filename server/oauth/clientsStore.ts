/**
 * OAuthRegisteredClientsStore (SDK MCP) sobre Firestore — Etapa 2.
 *
 * Implementa apenas o armazenamento de clientes OAuth (DCR, RFC 7591):
 * getClient() e registerClient(). Não implementa /authorize, /token,
 * refresh/access tokens nem qualquer alteração na autenticação atual do
 * /mcp — isso fica para as próximas etapas.
 */
import * as crypto from 'node:crypto';
import type { Firestore } from 'firebase-admin/firestore';
import type { OAuthRegisteredClientsStore } from '@modelcontextprotocol/sdk/server/auth/clients.js';
import type { OAuthClientInformationFull } from '@modelcontextprotocol/sdk/shared/auth.js';
import { InvalidClientMetadataError } from '@modelcontextprotocol/sdk/server/auth/errors.js';
import { getOAuthClientsCollection } from './config';
import type { OAuthClientFirestoreRecord } from './types';

const ALLOWED_TOKEN_ENDPOINT_AUTH_METHODS = ['none', 'client_secret_basic', 'client_secret_post'];
const ALLOWED_GRANT_TYPES = ['authorization_code', 'refresh_token'];
const ALLOWED_RESPONSE_TYPES = ['code'];
const LOOPBACK_HOSTNAMES = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

type NewClientMetadata = Omit<OAuthClientInformationFull, 'client_id' | 'client_id_issued_at'>;

function hashClientSecret(secret: string): string {
  return crypto.createHash('sha256').update(secret).digest('hex');
}

/**
 * Validações obrigatórias adicionais além do `OAuthClientMetadataSchema`
 * (frouxo, aceita praticamente qualquer string) já aplicado pelo
 * `clientRegistrationHandler` do SDK MCP antes de chegar aqui. Cobre os
 * requisitos do RFC 7591 relevantes para o fluxo padrão do MCP: PKCE via
 * `authorization_code` + `response_type=code`, e métodos de autenticação de
 * cliente reconhecidos por este servidor.
 */
export function assertValidClientMetadata(client: NewClientMetadata): void {
  if (!Array.isArray(client.redirect_uris) || client.redirect_uris.length === 0) {
    throw new InvalidClientMetadataError('redirect_uris é obrigatório e deve conter ao menos uma URI.');
  }

  for (const uri of client.redirect_uris) {
    let parsed: URL;
    try {
      parsed = new URL(uri);
    } catch {
      throw new InvalidClientMetadataError(`redirect_uri inválida: "${uri}".`);
    }
    if (parsed.protocol === 'http:' && !LOOPBACK_HOSTNAMES.has(parsed.hostname)) {
      throw new InvalidClientMetadataError(
        `redirect_uri "${uri}" usa http:// em um host que não é loopback. Use https:// ou um endereço loopback (localhost/127.0.0.1).`
      );
    }
  }

  const authMethod = client.token_endpoint_auth_method ?? 'client_secret_basic';
  if (!ALLOWED_TOKEN_ENDPOINT_AUTH_METHODS.includes(authMethod)) {
    throw new InvalidClientMetadataError(
      `token_endpoint_auth_method "${authMethod}" não suportado. Valores permitidos: ${ALLOWED_TOKEN_ENDPOINT_AUTH_METHODS.join(', ')}.`
    );
  }

  const grantTypes = client.grant_types && client.grant_types.length > 0 ? client.grant_types : ['authorization_code'];
  for (const grantType of grantTypes) {
    if (!ALLOWED_GRANT_TYPES.includes(grantType)) {
      throw new InvalidClientMetadataError(
        `grant_type "${grantType}" não suportado. Este servidor MCP suporta apenas: ${ALLOWED_GRANT_TYPES.join(', ')}.`
      );
    }
  }
  if (!grantTypes.includes('authorization_code')) {
    throw new InvalidClientMetadataError(
      'grant_types deve incluir "authorization_code" (fluxo padrão do MCP com PKCE).'
    );
  }

  const responseTypes =
    client.response_types && client.response_types.length > 0 ? client.response_types : ['code'];
  for (const responseType of responseTypes) {
    if (!ALLOWED_RESPONSE_TYPES.includes(responseType)) {
      throw new InvalidClientMetadataError(
        `response_type "${responseType}" não suportado. Este servidor MCP suporta apenas: ${ALLOWED_RESPONSE_TYPES.join(', ')}.`
      );
    }
  }
}

function recordToClientInformation(record: OAuthClientFirestoreRecord): OAuthClientInformationFull {
  const { clientSecretHash: _clientSecretHash, createdAt: _createdAt, updatedAt: _updatedAt, ...metadata } = record;
  // client_secret nunca foi persistido em texto puro, então nunca é devolvido aqui.
  return metadata as OAuthClientInformationFull;
}

/**
 * Implementação de `OAuthRegisteredClientsStore` sobre a coleção Firestore
 * `oauthClients`. Segredos de clientes confidenciais nunca são persistidos
 * em texto puro: apenas o hash SHA-256 é salvo (`clientSecretHash`).
 */
export class FirestoreOAuthClientsStore implements OAuthRegisteredClientsStore {
  constructor(private readonly firestore: Firestore) {}

  async getClient(clientId: string): Promise<OAuthClientInformationFull | undefined> {
    if (!clientId) return undefined;

    const snap = await getOAuthClientsCollection(this.firestore).doc(clientId).get();
    if (!snap.exists) return undefined;

    const record = snap.data();
    if (!record) return undefined;

    return recordToClientInformation(record);
  }

  async registerClient(client: NewClientMetadata): Promise<OAuthClientInformationFull> {
    assertValidClientMetadata(client);

    // Por padrão o clientRegistrationHandler do SDK já gera client_id e
    // client_id_issued_at antes de chamar registerClient (clientIdGeneration:
    // true). Geramos aqui apenas como reforço, caso essa opção seja desligada.
    const generated = client as Partial<OAuthClientInformationFull>;
    const clientId = generated.client_id ?? crypto.randomUUID();
    const clientIdIssuedAt = generated.client_id_issued_at ?? Math.floor(Date.now() / 1000);

    const { client_secret: plainSecret, ...metadata } = client as OAuthClientInformationFull;

    const clientInformation: OAuthClientInformationFull = {
      ...metadata,
      client_id: clientId,
      client_id_issued_at: clientIdIssuedAt,
      client_secret: plainSecret,
    };

    const now = new Date().toISOString();
    const record: OAuthClientFirestoreRecord = {
      ...metadata,
      client_id: clientId,
      client_id_issued_at: clientIdIssuedAt,
      clientSecretHash: plainSecret ? hashClientSecret(plainSecret) : undefined,
      createdAt: now,
      updatedAt: now,
    };

    await getOAuthClientsCollection(this.firestore).doc(clientId).set(record);

    // O retorno ao cliente MUST incluir o client_secret em texto puro
    // (RFC 7591) — é a única vez que ele existe fora do hash persistido.
    return clientInformation;
  }
}
