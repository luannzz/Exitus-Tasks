/**
 * Testes unitários/integração local de server/oauth/provider.ts (Etapa 3).
 * `bun test server/oauth/provider.test.ts`
 *
 * Sem Firestore emulator disponível neste repositório (ver clientsStore.test.ts
 * da Etapa 2), usamos um Firestore fake em memória que implementa a fatia da
 * API usada pelo provider: collection().doc().get()/.set()/.update() e
 * runTransaction(). É suficiente para validar toda a lógica de negócio do
 * provider (uso único de codes, PKCE, expiração, rotação/revogação de
 * refresh tokens) da mesma forma que aconteceria com o Admin SDK real.
 */
import { describe, test, expect, beforeAll, beforeEach } from 'bun:test';

beforeAll(() => {
  process.env.MCP_OAUTH_JWT_SECRET = 'unit-test-secret-do-not-use-in-production';
  process.env.MCP_ISSUER_URL = 'https://mcp.test.local';
});

import * as crypto from 'node:crypto';
import type { Firestore } from 'firebase-admin/firestore';
import pkceChallenge from 'pkce-challenge';
import type { OAuthClientInformationFull } from '@modelcontextprotocol/sdk/shared/auth.js';
import { FirestoreOAuthProvider } from './provider';
import { FirestoreOAuthClientsStore } from './clientsStore';
import { verifyAccessTokenJwt } from './tokens';

// ---------------------------------------------------------------------------
// Firestore fake (get/set/update/runTransaction)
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
// Fixtures
// ---------------------------------------------------------------------------

function createFakeResponse(authenticatedUser?: { uid: string; email: string; emailVerified: boolean }) {
  let redirectUrl: string | undefined;
  const res: any = {
    req: authenticatedUser ? { authenticatedUser } : {},
    redirect(url: string) {
      redirectUrl = url;
    },
  };
  return { res, getRedirectUrl: () => redirectUrl };
}

const TEST_USER = { uid: 'firebase-uid-123', email: 'user@example.com', emailVerified: true };
const REDIRECT_URI = 'https://client.example.com/callback';

async function registerTestClient(clientsStore: FirestoreOAuthClientsStore): Promise<OAuthClientInformationFull> {
  return clientsStore.registerClient({
    redirect_uris: [REDIRECT_URI],
    token_endpoint_auth_method: 'none',
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    client_name: 'Provider Test Client',
  } as any);
}

async function runAuthorize(
  provider: FirestoreOAuthProvider,
  client: OAuthClientInformationFull,
  codeChallenge: string,
  opts: { redirectUri?: string; user?: typeof TEST_USER; scopes?: string[]; state?: string } = {}
) {
  const { res, getRedirectUrl } = createFakeResponse(opts.user ?? TEST_USER);
  await provider.authorize(
    client,
    {
      redirectUri: opts.redirectUri ?? REDIRECT_URI,
      codeChallenge,
      scopes: opts.scopes,
      state: opts.state,
    },
    res
  );
  const url = new URL(getRedirectUrl()!);
  return { code: url.searchParams.get('code')!, url };
}

describe('FirestoreOAuthProvider', () => {
  let firestore: Firestore;
  let clientsStore: FirestoreOAuthClientsStore;
  let provider: FirestoreOAuthProvider;
  let client: OAuthClientInformationFull;
  let verifier: string;
  let challenge: string;

  beforeEach(async () => {
    firestore = createFakeFirestore();
    clientsStore = new FirestoreOAuthClientsStore(firestore);
    provider = new FirestoreOAuthProvider(firestore, clientsStore);
    client = await registerTestClient(clientsStore);
    const pair = await pkceChallenge();
    verifier = pair.code_verifier;
    challenge = pair.code_challenge;
  });

  // -------------------------------------------------------------------------
  // authorize()
  // -------------------------------------------------------------------------

  describe('authorize()', () => {
    test('emite um authorization code e redireciona com code + state', async () => {
      const { code, url } = await runAuthorize(provider, client, challenge, { state: 'xyz' });
      expect(code).toBeTruthy();
      expect(url.origin + url.pathname).toBe(REDIRECT_URI);
      expect(url.searchParams.get('state')).toBe('xyz');
    });

    test('redirect_uri inválido: rejeita quando não está registrada para o client', async () => {
      await expect(
        runAuthorize(provider, client, challenge, { redirectUri: 'https://evil.example.com/callback' })
      ).rejects.toThrow(/redirect_uri/);
    });

    test('exige usuário autenticado (sem tela de login: o chamador deve popular req.authenticatedUser)', async () => {
      const { res } = createFakeResponse(undefined);
      await expect(
        provider.authorize(client, { redirectUri: REDIRECT_URI, codeChallenge: challenge }, res)
      ).rejects.toThrow(/não autenticado/);
    });

    test('PKCE obrigatório: rejeita code_challenge ausente ou em formato inválido', async () => {
      const { res } = createFakeResponse(TEST_USER);
      await expect(
        provider.authorize(client, { redirectUri: REDIRECT_URI, codeChallenge: '' }, res)
      ).rejects.toThrow(/code_challenge/);

      const { res: res2 } = createFakeResponse(TEST_USER);
      await expect(
        provider.authorize(client, { redirectUri: REDIRECT_URI, codeChallenge: 'muito-curto' }, res2)
      ).rejects.toThrow(/code_challenge/);
    });
  });

  // -------------------------------------------------------------------------
  // challengeForAuthorizationCode()
  // -------------------------------------------------------------------------

  describe('challengeForAuthorizationCode()', () => {
    test('retorna o code_challenge associado ao code emitido', async () => {
      const { code } = await runAuthorize(provider, client, challenge);
      const returned = await provider.challengeForAuthorizationCode(client, code);
      expect(returned).toBe(challenge);
    });

    test('rejeita code inexistente', async () => {
      await expect(provider.challengeForAuthorizationCode(client, 'codigo-que-nunca-existiu')).rejects.toThrow(
        /inválido/
      );
    });

    test('client_id: rejeita quando o code foi emitido para outro client', async () => {
      const { code } = await runAuthorize(provider, client, challenge);
      const otherClient = await registerTestClient(clientsStore);
      await expect(provider.challengeForAuthorizationCode(otherClient, code)).rejects.toThrow(/client_id/);
    });
  });

  // -------------------------------------------------------------------------
  // exchangeAuthorizationCode()
  // -------------------------------------------------------------------------

  describe('exchangeAuthorizationCode()', () => {
    test('troca um code válido por access_token + refresh_token', async () => {
      const { code } = await runAuthorize(provider, client, challenge, { scopes: ['mcp:tools'] });
      const tokens = await provider.exchangeAuthorizationCode(client, code, verifier, REDIRECT_URI);

      expect(tokens.token_type).toBe('Bearer');
      expect(tokens.scope).toBe('mcp:tools');
      expect(typeof tokens.access_token).toBe('string');
      expect(typeof tokens.refresh_token).toBe('string');

      const claims = verifyAccessTokenJwt(tokens.access_token);
      expect(claims.sub).toBe(TEST_USER.uid); // firebaseUid como sub
      expect(claims.client_id).toBe(client.client_id);
    });

    test('PKCE inválido: rejeita code_verifier que não corresponde ao code_challenge', async () => {
      const { code } = await runAuthorize(provider, client, challenge);
      await expect(provider.exchangeAuthorizationCode(client, code, 'verifier-errado-completamente')).rejects.toThrow(
        /code_verifier/
      );
    });

    test('exige code_verifier (PKCE obrigatório)', async () => {
      const { code } = await runAuthorize(provider, client, challenge);
      await expect(provider.exchangeAuthorizationCode(client, code, undefined)).rejects.toThrow(/code_verifier/);
    });

    test('code reutilizado: rejeita a segunda troca do mesmo code', async () => {
      const { code } = await runAuthorize(provider, client, challenge);
      await provider.exchangeAuthorizationCode(client, code, verifier);
      await expect(provider.exchangeAuthorizationCode(client, code, verifier)).rejects.toThrow(/já foi utilizado/);
    });

    test('code expirado: rejeita a troca após o TTL', async () => {
      const { code } = await runAuthorize(provider, client, challenge);
      const codeHash = crypto.createHash('sha256').update(code).digest('hex');
      const docRef = firestore.collection('oauthAuthorizationCodes').doc(codeHash) as any;
      const snap = await docRef.get();
      await docRef.set({ ...snap.data(), expiresAt: new Date(Date.now() - 1000).toISOString() });

      await expect(provider.exchangeAuthorizationCode(client, code, verifier)).rejects.toThrow(/expirado/);
    });

    test('redirect_uri inválido: rejeita quando não corresponde à usada em authorize()', async () => {
      const { code } = await runAuthorize(provider, client, challenge);
      await expect(
        provider.exchangeAuthorizationCode(client, code, verifier, 'https://outra-uri.example.com/callback')
      ).rejects.toThrow(/redirect_uri/);
    });

    test('client_id: rejeita troca por um client diferente do que originou o code', async () => {
      const { code } = await runAuthorize(provider, client, challenge);
      const otherClient = await registerTestClient(clientsStore);
      await expect(provider.exchangeAuthorizationCode(otherClient, code, verifier)).rejects.toThrow(/client_id/);
    });

    test('client_id inexistente: clientsStore.getClient() não resolve um client desconhecido', async () => {
      // exchangeAuthorizationCode/authorize sempre recebem um client já resolvido
      // (a resolução de client_id -> client acontece antes, na clientsStore —
      // ver server/oauth/clientsStore.ts, Etapa 2). Confirma aqui a mesma
      // clientsStore usada por este provider rejeita client_id inexistente.
      const resolved = await clientsStore.getClient('client-id-que-nao-existe');
      expect(resolved).toBeUndefined();
    });
  });

  // -------------------------------------------------------------------------
  // exchangeRefreshToken()
  // -------------------------------------------------------------------------

  describe('exchangeRefreshToken()', () => {
    async function issueTokens() {
      const { code } = await runAuthorize(provider, client, challenge, { scopes: ['mcp:tools', 'mcp:read'] });
      return provider.exchangeAuthorizationCode(client, code, verifier);
    }

    test('troca um refresh token válido por um novo access_token e um novo refresh_token (rotação)', async () => {
      const first = await issueTokens();
      const second = await provider.exchangeRefreshToken(client, first.refresh_token!);

      expect(second.access_token).not.toBe(first.access_token);
      expect(second.refresh_token).not.toBe(first.refresh_token);
      expect(second.scope).toBe('mcp:tools mcp:read');
    });

    test('revoga o refresh token antigo após a rotação (reuso deve falhar)', async () => {
      const first = await issueTokens();
      await provider.exchangeRefreshToken(client, first.refresh_token!);

      await expect(provider.exchangeRefreshToken(client, first.refresh_token!)).rejects.toThrow(/revogado/);
    });

    test('rejeita refresh token inexistente', async () => {
      await expect(provider.exchangeRefreshToken(client, 'refresh-token-nunca-emitido')).rejects.toThrow(
        /inválido/
      );
    });

    test('rejeita refresh token emitido para outro client', async () => {
      const first = await issueTokens();
      const otherClient = await registerTestClient(clientsStore);
      await expect(provider.exchangeRefreshToken(otherClient, first.refresh_token!)).rejects.toThrow(/client_id/);
    });

    test('restringe escopo solicitado ao originalmente concedido', async () => {
      const first = await issueTokens();
      const narrowed = await provider.exchangeRefreshToken(client, first.refresh_token!, ['mcp:tools']);
      expect(narrowed.scope).toBe('mcp:tools');

      await expect(
        provider.exchangeRefreshToken(client, narrowed.refresh_token!, ['scope:nao:concedido'])
      ).rejects.toThrow(/excede/);
    });

    test('refresh token expirado: rejeita a troca após o TTL', async () => {
      const first = await issueTokens();
      const tokenHash = crypto.createHash('sha256').update(first.refresh_token!).digest('hex');
      const docRef = firestore.collection('oauthRefreshTokens').doc(tokenHash) as any;
      const snap = await docRef.get();
      await docRef.set({ ...snap.data(), expiresAt: new Date(Date.now() - 1000).toISOString() });

      await expect(provider.exchangeRefreshToken(client, first.refresh_token!)).rejects.toThrow(/expirado/);
    });
  });

  // -------------------------------------------------------------------------
  // verifyAccessToken()
  // -------------------------------------------------------------------------

  describe('verifyAccessToken()', () => {
    test('verifica um access token válido e retorna clientId/scopes/firebaseUid', async () => {
      const { code } = await runAuthorize(provider, client, challenge, { scopes: ['mcp:tools'] });
      const tokens = await provider.exchangeAuthorizationCode(client, code, verifier);

      const info = await provider.verifyAccessToken(tokens.access_token);
      expect(info.clientId).toBe(client.client_id);
      expect(info.scopes).toEqual(['mcp:tools']);
      expect(info.extra?.firebaseUid).toBe(TEST_USER.uid);
    });

    test('rejeita access token inválido/adulterado', async () => {
      await expect(provider.verifyAccessToken('token.invalido.aqui')).rejects.toThrow();
    });
  });

  // -------------------------------------------------------------------------
  // revokeToken()
  // -------------------------------------------------------------------------

  describe('revokeToken()', () => {
    test('revoga um refresh token e impede seu uso posterior', async () => {
      const { code } = await runAuthorize(provider, client, challenge);
      const tokens = await provider.exchangeAuthorizationCode(client, code, verifier);

      await provider.revokeToken(client, { token: tokens.refresh_token! });

      await expect(provider.exchangeRefreshToken(client, tokens.refresh_token!)).rejects.toThrow(/revogado/);
    });

    test('não faz nada (não lança) ao revogar um token inexistente', async () => {
      await expect(provider.revokeToken(client, { token: 'token-que-nunca-existiu' })).resolves.toBeUndefined();
    });

    test('não revoga um refresh token pertencente a outro client', async () => {
      const { code } = await runAuthorize(provider, client, challenge);
      const tokens = await provider.exchangeAuthorizationCode(client, code, verifier);
      const otherClient = await registerTestClient(clientsStore);

      await provider.revokeToken(otherClient, { token: tokens.refresh_token! });

      // Ainda deve funcionar, pois não foi revogado de fato.
      const rotated = await provider.exchangeRefreshToken(client, tokens.refresh_token!);
      expect(rotated.access_token).toBeTruthy();
    });
  });
});
