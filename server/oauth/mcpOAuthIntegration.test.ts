/**
 * Testes de integração da Etapa 5 — OAuth ⇄ /mcp.
 * `bun test server/oauth/mcpOAuthIntegration.test.ts`
 *
 * Sobe um servidor Express real que espelha a fiação de produção feita em
 * server.ts: /register (DCR, Etapa 2), /token (Etapa 3, via tokenHandler do
 * SDK), metadata OAuth/MCP (createOAuthMetadata + mcpAuthMetadataRouter) e
 * /mcp protegido por requireBearerAuth, usando o MESMO FirestoreOAuthProvider
 * (Etapa 3) sobre um Firestore fake em memória (sem emulator disponível
 * neste repositório — mesmo padrão das etapas anteriores).
 *
 * O passo de login/consentimento da Etapa 4 (tela React + /api/oauth/authorize/*)
 * já tem sua própria suíte de testes (authorizeRoutes.test.ts) e não é
 * reproduzido aqui; para obter um authorization code "como se" o usuário
 * tivesse aprovado, chamamos `provider.authorize()` diretamente com um
 * `req.authenticatedUser` fake — exatamente o contrato que authorizeRoutes.ts
 * já usa em produção após a aprovação.
 */
import { describe, test, expect, beforeAll, afterAll } from 'bun:test';

beforeAll(() => {
  process.env.MCP_OAUTH_JWT_SECRET = 'unit-test-secret-do-not-use-in-production';
  process.env.MCP_ISSUER_URL = 'https://mcp.test.local';
});

import express from 'express';
import type { Server } from 'node:http';
import type { Firestore } from 'firebase-admin/firestore';
import pkceChallenge from 'pkce-challenge';
import { clientRegistrationHandler } from '@modelcontextprotocol/sdk/server/auth/handlers/register.js';
import { tokenHandler } from '@modelcontextprotocol/sdk/server/auth/handlers/token.js';
import { requireBearerAuth } from '@modelcontextprotocol/sdk/server/auth/middleware/bearerAuth.js';
import {
  createOAuthMetadata,
  mcpAuthMetadataRouter,
  getOAuthProtectedResourceMetadataUrl,
} from '@modelcontextprotocol/sdk/server/auth/router.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { OAuthClientInformationFull } from '@modelcontextprotocol/sdk/shared/auth.js';
import { verifyAuthToken } from '../authContext';
import { FirestoreOAuthClientsStore } from './clientsStore';
import { FirestoreOAuthProvider } from './provider';
import { getOAuthIssuerUrl } from './config';
import { createMcpServer } from '../mcp/server';

// ---------------------------------------------------------------------------
// Firestore fake (get/set/update/runTransaction) — mesmo padrão das etapas anteriores
// ---------------------------------------------------------------------------

class FakeDocRef {
  constructor(
    private readonly docs: Map<string, any>,
    private readonly id: string
  ) {}
  async get() {
    const data = this.docs.get(this.id);
    return { exists: data !== undefined, data: () => data };
  }
  async set(data: any) {
    this.docs.set(this.id, data);
  }
  async update(partial: Record<string, any>) {
    const existing = this.docs.get(this.id);
    if (existing === undefined) throw new Error(`FakeDocRef.update: documento "${this.id}" não existe.`);
    this.docs.set(this.id, { ...existing, ...partial });
  }
}

class FakeQuery {
  constructor(
    private readonly docs: Map<string, any>,
    private readonly filters: Array<{ field: string; value: any }> = [],
    private readonly limitCount?: number
  ) {}

  where(field: string, _op: string, value: any) {
    return new FakeQuery(this.docs, [...this.filters, { field, value }], this.limitCount);
  }

  limit(n: number) {
    return new FakeQuery(this.docs, this.filters, n);
  }

  async get() {
    let matches = [...this.docs.entries()].filter(([, data]) =>
      this.filters.every(f => data?.[f.field] === f.value)
    );
    if (this.limitCount !== undefined) {
      matches = matches.slice(0, this.limitCount);
    }
    return {
      empty: matches.length === 0,
      docs: matches.map(([id, data]) => ({ id, data: () => data })),
    };
  }
}

class FakeCollectionRef {
  private readonly docs = new Map<string, any>();
  doc(id: string) {
    return new FakeDocRef(this.docs, id);
  }
  where(field: string, op: string, value: any) {
    return new FakeQuery(this.docs).where(field, op, value);
  }
}

class FakeTransaction {
  async get(docRef: FakeDocRef) {
    return docRef.get();
  }
  set(docRef: FakeDocRef, data: any) {
    void docRef.set(data);
    return this;
  }
  update(docRef: FakeDocRef, data: any) {
    void docRef.update(data);
    return this;
  }
}

class FakeFirestore {
  private readonly collections = new Map<string, FakeCollectionRef>();
  collection(name: string) {
    if (!this.collections.has(name)) this.collections.set(name, new FakeCollectionRef());
    return this.collections.get(name)!;
  }
  async runTransaction<T>(fn: (tx: FakeTransaction) => Promise<T>): Promise<T> {
    return fn(new FakeTransaction());
  }
}

function createFakeFirestore(): Firestore {
  return new FakeFirestore() as unknown as Firestore;
}

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const REDIRECT_URI = 'https://client.example.com/callback';
const WORKSPACE_ID = 'ws_test_1';
const OWNER_UID = 'firebase-uid-owner-999';
const OUTSIDER_UID = 'firebase-uid-outsider-111';

let firestore: Firestore;
let clientsStore: FirestoreOAuthClientsStore;
let provider: FirestoreOAuthProvider;
let server: Server;
let baseUrl: string;
let resourceMetadataPath: string;

async function registerTestClient(): Promise<OAuthClientInformationFull> {
  const res = await fetch(`${baseUrl}/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      redirect_uris: [REDIRECT_URI],
      token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      client_name: 'MCP OAuth Integration Test Client',
    }),
  });
  expect(res.status).toBe(201);
  return res.json();
}

/** Simula a aprovação do usuário na Etapa 4 chamando o provider diretamente (já testado em provider.test.ts / authorizeRoutes.test.ts). */
async function issueAuthorizationCode(client: OAuthClientInformationFull, userId: string, codeChallenge: string) {
  let redirectUrl: string | undefined;
  const fakeRes = {
    req: { authenticatedUser: { uid: userId, email: `${userId}@example.com`, emailVerified: true } },
    redirect: (url: string) => {
      redirectUrl = url;
    },
  } as any;
  await provider.authorize(client, { redirectUri: REDIRECT_URI, codeChallenge }, fakeRes);
  return new URL(redirectUrl!).searchParams.get('code')!;
}

async function exchangeToken(body: Record<string, string>) {
  const res = await fetch(`${baseUrl}/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(body).toString(),
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, body: json };
}

/** Registra um client + emite um access_token válido de ponta a ponta via /token (código + PKCE). */
async function issueAccessTokenForUser(userId: string) {
  const client = await registerTestClient();
  const { code_verifier, code_challenge } = await pkceChallenge();
  const code = await issueAuthorizationCode(client, userId, code_challenge);
  const { status, body } = await exchangeToken({
    grant_type: 'authorization_code',
    code,
    code_verifier,
    client_id: client.client_id,
    redirect_uri: REDIRECT_URI,
  });
  expect(status).toBe(200);
  return { accessToken: body.access_token as string, client };
}

beforeAll(async () => {
  firestore = createFakeFirestore();
  clientsStore = new FirestoreOAuthClientsStore(firestore);
  provider = new FirestoreOAuthProvider(firestore, clientsStore);

  // Semeia um workspace real para provar que o firebaseUid extraído do
  // access token realmente chega à checagem de role dentro da tool.
  await firestore.collection('workspaces').doc(WORKSPACE_ID).set({
    id: WORKSPACE_ID,
    name: 'Workspace de Teste OAuth',
    ownerId: OWNER_UID,
  });
  await firestore.collection('workspaceMembers').doc(`${WORKSPACE_ID}_${OWNER_UID}`).set({
    id: `${WORKSPACE_ID}_${OWNER_UID}`,
    workspaceId: WORKSPACE_ID,
    userId: OWNER_UID,
    role: 'Owner',
  });

  const issuerUrl = new URL(getOAuthIssuerUrl());
  const resourceServerUrl = new URL('/mcp', issuerUrl);
  resourceMetadataPath = new URL(getOAuthProtectedResourceMetadataUrl(resourceServerUrl)).pathname;

  const app = express();
  app.use(express.json());

  app.use('/register', clientRegistrationHandler({ clientsStore }));
  app.use('/token', tokenHandler({ provider }));

  const oauthMetadata = createOAuthMetadata({ provider, issuerUrl });
  app.use(
    mcpAuthMetadataRouter({
      oauthMetadata,
      resourceServerUrl,
      resourceName: 'TaskFlow MCP Server (test)',
    })
  );

  const resourceMetadataUrl = getOAuthProtectedResourceMetadataUrl(resourceServerUrl);
  app.post('/mcp', requireBearerAuth({ verifier: provider, resourceMetadataUrl }), async (req, res) => {
    try {
      const firebaseUid = req.auth?.extra?.firebaseUid;
      if (typeof firebaseUid !== 'string' || !firebaseUid) {
        res.status(401).json({ jsonrpc: '2.0', error: { code: -32001, message: 'firebaseUid ausente' }, id: null });
        return;
      }
      const mcpServer = createMcpServer({ uid: firebaseUid }, firestore);
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
      await mcpServer.connect(transport);
      await transport.handleRequest(req, res, req.body);
      res.on('close', () => {
        transport.close();
        mcpServer.close();
      });
    } catch (err) {
      if (!res.headersSent) {
        res.status(500).json({ jsonrpc: '2.0', error: { code: -32603, message: 'Internal server error' }, id: null });
      }
    }
  });

  await new Promise<void>(resolve => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Falha ao iniciar servidor de teste');
  baseUrl = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  await new Promise<void>(resolve => server.close(() => resolve()));
});

// ---------------------------------------------------------------------------
// 1. Metadata OAuth
// ---------------------------------------------------------------------------

describe('1. Metadata OAuth/MCP', () => {
  test('Authorization Server Metadata (RFC 8414)', async () => {
    const res = await fetch(`${baseUrl}/.well-known/oauth-authorization-server`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.issuer).toBe('https://mcp.test.local/');
    expect(body.token_endpoint).toBe('https://mcp.test.local/token');
    expect(body.registration_endpoint).toBe('https://mcp.test.local/register');
    expect(body.response_types_supported).toContain('code');
    expect(body.code_challenge_methods_supported).toContain('S256');
  });

  test('Protected Resource Metadata (RFC 9728) para o recurso /mcp', async () => {
    const res = await fetch(`${baseUrl}${resourceMetadataPath}`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.resource).toBe('https://mcp.test.local/mcp');
    expect(body.authorization_servers).toContain('https://mcp.test.local/');
  });
});

// ---------------------------------------------------------------------------
// 2. /register
// ---------------------------------------------------------------------------

describe('2. /register (DCR)', () => {
  test('continua funcionando e retornando client_id', async () => {
    const client = await registerTestClient();
    expect(typeof client.client_id).toBe('string');
    expect(client.redirect_uris).toEqual([REDIRECT_URI]);
  });
});

// ---------------------------------------------------------------------------
// 3 & 4. /token
// ---------------------------------------------------------------------------

describe('3. /token com authorization code + PKCE', () => {
  test('troca um code válido com o code_verifier correto por um access_token', async () => {
    const client = await registerTestClient();
    const { code_verifier, code_challenge } = await pkceChallenge();
    const code = await issueAuthorizationCode(client, OWNER_UID, code_challenge);

    const { status, body } = await exchangeToken({
      grant_type: 'authorization_code',
      code,
      code_verifier,
      client_id: client.client_id,
      redirect_uri: REDIRECT_URI,
    });

    expect(status).toBe(200);
    expect(typeof body.access_token).toBe('string');
    expect(body.token_type.toLowerCase()).toBe('bearer');
    expect(typeof body.refresh_token).toBe('string');
  });

  test('rejeita PKCE inválido (code_verifier errado)', async () => {
    const client = await registerTestClient();
    const { code_challenge } = await pkceChallenge();
    const code = await issueAuthorizationCode(client, OWNER_UID, code_challenge);

    const { status, body } = await exchangeToken({
      grant_type: 'authorization_code',
      code,
      code_verifier: 'verifier-completamente-errado-1234567890',
      client_id: client.client_id,
      redirect_uri: REDIRECT_URI,
    });

    expect(status).toBe(400);
    expect(body.error).toBe('invalid_grant');
  });
});

describe('4. /token com code inválido/reutilizado', () => {
  test('rejeita um code que nunca foi emitido', async () => {
    const client = await registerTestClient();
    const { code_verifier } = await pkceChallenge();

    const { status, body } = await exchangeToken({
      grant_type: 'authorization_code',
      code: 'codigo-que-nunca-existiu',
      code_verifier,
      client_id: client.client_id,
      redirect_uri: REDIRECT_URI,
    });

    expect(status).toBe(400);
    expect(body.error).toBe('invalid_grant');
  });

  test('rejeita a reutilização de um code já trocado', async () => {
    const client = await registerTestClient();
    const { code_verifier, code_challenge } = await pkceChallenge();
    const code = await issueAuthorizationCode(client, OWNER_UID, code_challenge);

    const first = await exchangeToken({
      grant_type: 'authorization_code',
      code,
      code_verifier,
      client_id: client.client_id,
      redirect_uri: REDIRECT_URI,
    });
    expect(first.status).toBe(200);

    const second = await exchangeToken({
      grant_type: 'authorization_code',
      code,
      code_verifier,
      client_id: client.client_id,
      redirect_uri: REDIRECT_URI,
    });
    expect(second.status).toBe(400);
    expect(second.body.error).toBe('invalid_grant');
  });
});

// ---------------------------------------------------------------------------
// 5, 6, 7, 8. /mcp
// ---------------------------------------------------------------------------

describe('/mcp — autenticação exclusivamente via access token OAuth', () => {
  test('5. sem token → 401', async () => {
    const res = await fetch(`${baseUrl}/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    });
    expect(res.status).toBe(401);
    expect(res.headers.get('www-authenticate')).toContain('Bearer');
  });

  test('6. com token inválido → 401', async () => {
    const res = await fetch(`${baseUrl}/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer token-invalido-e-nao-assinado' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    });
    expect(res.status).toBe(401);
  });

  test('7. com access token OAuth válido → autenticado (tool executa com sucesso)', async () => {
    const { accessToken } = await issueAccessTokenForUser(OWNER_UID);

    const transport = new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), {
      requestInit: { headers: { Authorization: `Bearer ${accessToken}` } },
    });
    const client = new Client({ name: 'oauth-integration-test-client', version: '1.0.0' });
    await client.connect(transport);

    // get_workspace_info não recebe nenhum parâmetro: o workspace é resolvido
    // automaticamente a partir do firebaseUid do access token (Etapa 6).
    const result = await client.callTool({ name: 'get_workspace_info', arguments: {} });
    expect(result.isError).not.toBe(true);
    const payload = JSON.parse((result.content as any[])[0].text);
    expect(payload.name).toBe('Workspace de Teste OAuth');
    expect(payload.role).toBe('Owner');

    await client.close();
  });

  test('8. firebaseUid correto chega à tool: dono do workspace acessa, usuário sem workspace não recebe dados de outro usuário', async () => {
    const { accessToken: outsiderToken } = await issueAccessTokenForUser(OUTSIDER_UID);

    const transport = new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), {
      requestInit: { headers: { Authorization: `Bearer ${outsiderToken}` } },
    });
    const client = new Client({ name: 'oauth-integration-test-client-outsider', version: '1.0.0' });
    await client.connect(transport);

    // OUTSIDER_UID não pertence a nenhum workspace na fixture: o firebaseUid
    // extraído do SEU access token é o que é resolvido, nunca o do OWNER_UID.
    const result = await client.callTool({ name: 'get_workspace_info', arguments: {} });
    expect(result.isError).toBe(true);
    expect((result.content as any[])[0].text).toContain('não pertence a nenhum workspace');

    await client.close();
  });
});

// ---------------------------------------------------------------------------
// 9. /api/* continuam usando Firebase ID Token
// ---------------------------------------------------------------------------

describe('9. /api/* continuam aceitando exclusivamente Firebase ID Token', () => {
  test('verifyAuthToken (usado por todas as rotas /api/*) rejeita requisição sem Authorization', async () => {
    const req = { headers: {} } as any;
    const user = await verifyAuthToken(req);
    expect(user).toBeNull();
  });

  test('verifyAuthToken rejeita um access token OAuth do MCP como se fosse um Firebase ID Token', async () => {
    const { accessToken } = await issueAccessTokenForUser(OWNER_UID);
    const req = { headers: { authorization: `Bearer ${accessToken}` } } as any;
    // Um access token OAuth (JWT HS256 emitido por MCP_OAUTH_JWT_SECRET) não é
    // um Firebase ID Token (RS256, emitido pelo Google) — verifyAuthToken deve
    // rejeitá-lo, provando que /api/* não aceita os novos tokens OAuth como
    // substituto do Firebase Auth, e que a lógica dessas rotas está inalterada.
    const user = await verifyAuthToken(req);
    expect(user).toBeNull();
  });
});
