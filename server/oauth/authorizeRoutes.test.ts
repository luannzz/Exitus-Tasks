/**
 * Testes de integração do fluxo /authorize (Etapa 4 — login e consentimento).
 * `bun test server/oauth/authorizeRoutes.test.ts`
 *
 * Sobe um servidor Express real com as duas rotas JSON
 * (GET /api/oauth/authorize/details, POST /api/oauth/authorize/decision)
 * montadas sobre um FirestoreOAuthProvider real (Etapa 3) + um Firestore
 * fake em memória (mesmo padrão dos testes das Etapas 2/3 — sem emulator
 * disponível neste repositório).
 *
 * A autenticação Firebase real (verifyAuthToken/Admin SDK) não está
 * disponível neste ambiente de teste, então injetamos um verifyAuthToken
 * fake via `options.verifyAuthToken` (suportado propositalmente pelos
 * handlers para este fim) — o comportamento em produção usa sempre o
 * verifyAuthToken real (Firebase Admin), inalterado.
 */
import { describe, test, expect, beforeAll, beforeEach, afterAll } from 'bun:test';

beforeAll(() => {
  process.env.MCP_OAUTH_JWT_SECRET = 'unit-test-secret-do-not-use-in-production';
  process.env.MCP_ISSUER_URL = 'https://mcp.test.local';
});

import express from 'express';
import type { Server } from 'node:http';
import type { Firestore } from 'firebase-admin/firestore';
import pkceChallenge from 'pkce-challenge';
import type { AuthenticatedUser } from '../authContext';
import { FirestoreOAuthClientsStore } from './clientsStore';
import { FirestoreOAuthProvider } from './provider';
import { createOAuthAuthorizeDetailsHandler, createOAuthAuthorizeDecisionHandler } from './authorizeRoutes';

// ---------------------------------------------------------------------------
// Firestore fake (get/set/update/runTransaction) — mesmo padrão de provider.test.ts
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

class FakeCollectionRef {
  private readonly docs = new Map<string, any>();
  doc(id: string) {
    return new FakeDocRef(this.docs, id);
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
// Fixtures / servidor de teste
// ---------------------------------------------------------------------------

const TEST_USER: AuthenticatedUser = {
  uid: 'firebase-uid-123',
  email: 'user@example.com',
  emailVerified: true,
  displayName: 'Usuário de Teste',
};

const REDIRECT_URI = 'https://client.example.com/callback';

let firestore: Firestore;
let clientsStore: FirestoreOAuthClientsStore;
let provider: FirestoreOAuthProvider;
let server: Server;
let baseUrl: string;

/** Controlado por cada teste: null = requisição não autenticada. */
let currentAuthUser: AuthenticatedUser | null = TEST_USER;

async function registerTestClient() {
  return clientsStore.registerClient({
    redirect_uris: [REDIRECT_URI],
    token_endpoint_auth_method: 'none',
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    client_name: 'Consent Test Client',
  } as any);
}

beforeAll(async () => {
  firestore = createFakeFirestore();
  clientsStore = new FirestoreOAuthClientsStore(firestore);
  provider = new FirestoreOAuthProvider(firestore, clientsStore);

  const fakeVerifyAuthToken = async () => currentAuthUser;

  const app = express();
  app.use(express.json());
  app.get('/api/oauth/authorize/details', createOAuthAuthorizeDetailsHandler(provider, { verifyAuthToken: fakeVerifyAuthToken }));
  app.post(
    '/api/oauth/authorize/decision',
    createOAuthAuthorizeDecisionHandler(provider, { verifyAuthToken: fakeVerifyAuthToken })
  );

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

beforeEach(() => {
  currentAuthUser = TEST_USER;
});

async function getDetails(query: Record<string, string>) {
  const qs = new URLSearchParams(query).toString();
  const res = await fetch(`${baseUrl}/api/oauth/authorize/details?${qs}`);
  const body = await res.json();
  return { status: res.status, body };
}

async function postDecision(payload: Record<string, unknown>) {
  const res = await fetch(`${baseUrl}/api/oauth/authorize/decision`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const body = await res.json();
  return { status: res.status, body };
}

async function buildValidRequest(overrides: Partial<Record<string, string>> = {}) {
  const client = await registerTestClient();
  const { code_verifier, code_challenge } = await pkceChallenge();
  return {
    client,
    verifier: code_verifier,
    query: {
      client_id: client.client_id,
      redirect_uri: REDIRECT_URI,
      response_type: 'code',
      code_challenge,
      code_challenge_method: 'S256',
      scope: 'mcp:tools',
      state: 'state-abc-123',
      ...overrides,
    },
  };
}

describe('GET /api/oauth/authorize/details', () => {
  test('usuário não autenticado: rejeita com 401', async () => {
    currentAuthUser = null;
    const { query } = await buildValidRequest();
    const { status, body } = await getDetails(query);
    expect(status).toBe(401);
    expect(body.error).toBe('access_denied');
  });

  test('client_id inválido: rejeita com 400 invalid_client', async () => {
    const { query } = await buildValidRequest({ client_id: 'client-id-que-nao-existe' });
    const { status, body } = await getDetails(query);
    expect(status).toBe(400);
    expect(body.error).toBe('invalid_client');
  });

  test('redirect_uri inválido: rejeita com 400 invalid_request', async () => {
    const { query } = await buildValidRequest({ redirect_uri: 'https://nao-registrada.example.com/callback' });
    const { status, body } = await getDetails(query);
    expect(status).toBe(400);
    expect(body.error).toBe('invalid_request');
  });

  test('solicitação válida: retorna o nome do cliente e preserva scope/state', async () => {
    const { query } = await buildValidRequest();
    const { status, body } = await getDetails(query);
    expect(status).toBe(200);
    expect(body.clientName).toBe('Consent Test Client');
    expect(body.scope).toBe('mcp:tools');
    expect(body.state).toBe('state-abc-123');
    expect(body.userEmail).toBe(TEST_USER.email);
  });

  test('PKCE ausente/malformado: retorna redirectUrl com erro (não expõe code)', async () => {
    const { query } = await buildValidRequest({ code_challenge: 'muito-curto' });
    const { status, body } = await getDetails(query);
    expect(status).toBe(200);
    expect(body.redirectUrl).toBeTruthy();
    const url = new URL(body.redirectUrl);
    expect(url.searchParams.get('error')).toBe('invalid_request');
    expect(url.searchParams.has('code')).toBe(false);
  });
});

describe('POST /api/oauth/authorize/decision', () => {
  test('usuário não autenticado: rejeita com 401 e não emite code', async () => {
    currentAuthUser = null;
    const { query } = await buildValidRequest();
    const { status, body } = await postDecision({ ...query, approve: true });
    expect(status).toBe(401);
    expect(body.error).toBe('access_denied');
  });

  test('client_id inválido: rejeita com 400 invalid_client', async () => {
    const { query } = await buildValidRequest({ client_id: 'outro-client-inexistente' });
    const { status, body } = await postDecision({ ...query, approve: true });
    expect(status).toBe(400);
    expect(body.error).toBe('invalid_client');
  });

  test('redirect_uri inválido: rejeita com 400 invalid_request', async () => {
    const { query } = await buildValidRequest({ redirect_uri: 'https://outra-uri.example.com/callback' });
    const { status, body } = await postDecision({ ...query, approve: true });
    expect(status).toBe(400);
    expect(body.error).toBe('invalid_request');
  });

  test('autorização recusada: redireciona com error=access_denied e preserva state, sem emitir code', async () => {
    const { query } = await buildValidRequest();
    const { status, body } = await postDecision({ ...query, approve: false });
    expect(status).toBe(200);
    const url = new URL(body.redirectUrl);
    expect(url.origin + url.pathname).toBe(REDIRECT_URI);
    expect(url.searchParams.get('error')).toBe('access_denied');
    expect(url.searchParams.get('state')).toBe('state-abc-123');
    expect(url.searchParams.has('code')).toBe(false);
  });

  test('autorização aprovada: redireciona com code + state, sem expor o Firebase ID Token', async () => {
    const { query } = await buildValidRequest();
    const { status, body } = await postDecision({ ...query, approve: true });
    expect(status).toBe(200);

    const url = new URL(body.redirectUrl);
    expect(url.origin + url.pathname).toBe(REDIRECT_URI);
    expect(url.searchParams.get('state')).toBe('state-abc-123');
    expect(url.searchParams.has('error')).toBe(false);

    const code = url.searchParams.get('code');
    expect(code).toBeTruthy();

    // O ID Token do Firebase nunca aparece na resposta nem na URL de redirect.
    expect(JSON.stringify(body)).not.toContain('eyJ'); // prefixo típico de um JWT

    // O code deve realmente ter sido emitido pelo provider (Etapa 3), vinculado a este client.
    const challenge = await provider.challengeForAuthorizationCode(query as any, code!);
    expect(challenge).toBe(query.code_challenge);
  });

  test('state preservado: o state enviado retorna exatamente igual na URL de redirect', async () => {
    const { query } = await buildValidRequest({ state: 'state-com-caracteres-especiais-áéí-123' });
    const { body } = await postDecision({ ...query, approve: true });
    const url = new URL(body.redirectUrl);
    expect(url.searchParams.get('state')).toBe('state-com-caracteres-especiais-áéí-123');
  });

  test('PKCE preservado: o code emitido só é trocável com o code_verifier correspondente ao code_challenge enviado', async () => {
    const { query, verifier, client } = await buildValidRequest();
    const { body } = await postDecision({ ...query, approve: true });
    const url = new URL(body.redirectUrl);
    const code = url.searchParams.get('code')!;

    // code_verifier errado deve falhar.
    await expect(
      provider.exchangeAuthorizationCode(client, code, 'verifier-completamente-errado')
    ).rejects.toThrow(/code_verifier/);

    // o code_verifier correto (o mesmo par gerado para este code_challenge) deve funcionar.
    const tokens = await provider.exchangeAuthorizationCode(client, code, verifier);
    expect(tokens.access_token).toBeTruthy();
  });

  test('PKCE inválido na própria requisição: retorna redirectUrl de erro sem emitir code', async () => {
    const { query } = await buildValidRequest({ code_challenge_method: 'plain' });
    const { body } = await postDecision({ ...query, approve: true });
    const url = new URL(body.redirectUrl);
    expect(url.searchParams.get('error')).toBe('invalid_request');
    expect(url.searchParams.has('code')).toBe(false);
  });
});
