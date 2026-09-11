/**
 * Testes unitários do FirestoreOAuthClientsStore (Etapa 2 — Client Store e DCR).
 * Roda com o test runner nativo do Bun: `bun test server/oauth/clientsStore.test.ts`.
 *
 * O Firestore Admin real não está disponível neste ambiente (sem emulador
 * configurado no repo), então usamos um fake mínimo que implementa apenas a
 * fatia da API usada pelo store (`collection(name).doc(id).get()/.set()`),
 * o suficiente para validar getClient/registerClient e a persistência dos
 * documentos exatamente como seriam gravados via Admin SDK.
 */
import { describe, test, expect, beforeEach } from 'bun:test';
import type { Firestore } from 'firebase-admin/firestore';
import { FirestoreOAuthClientsStore, assertValidClientMetadata } from './clientsStore';
import { OAUTH_CLIENTS_COLLECTION } from './config';

class FakeDocRef {
  constructor(
    private readonly docs: Map<string, unknown>,
    private readonly id: string
  ) {}

  async get() {
    const data = this.docs.get(this.id);
    return {
      exists: data !== undefined,
      data: () => data,
    };
  }

  async set(data: unknown) {
    this.docs.set(this.id, data);
  }
}

class FakeCollectionRef {
  private readonly docs = new Map<string, unknown>();

  doc(id: string) {
    return new FakeDocRef(this.docs, id);
  }
}

class FakeFirestore {
  private readonly collections = new Map<string, FakeCollectionRef>();

  collection(name: string) {
    if (!this.collections.has(name)) {
      this.collections.set(name, new FakeCollectionRef());
    }
    return this.collections.get(name)!;
  }
}

function createFakeFirestore(): Firestore {
  return new FakeFirestore() as unknown as Firestore;
}

const VALID_PUBLIC_CLIENT = {
  redirect_uris: ['https://client.example.com/callback'],
  token_endpoint_auth_method: 'none',
  grant_types: ['authorization_code'],
  response_types: ['code'],
  client_name: 'Test MCP Client',
};

const VALID_CONFIDENTIAL_CLIENT = {
  redirect_uris: ['https://client.example.com/callback'],
  token_endpoint_auth_method: 'client_secret_basic',
  grant_types: ['authorization_code', 'refresh_token'],
  response_types: ['code'],
  client_name: 'Test Confidential MCP Client',
};

describe('FirestoreOAuthClientsStore', () => {
  let firestore: Firestore;
  let store: FirestoreOAuthClientsStore;

  beforeEach(() => {
    firestore = createFakeFirestore();
    store = new FirestoreOAuthClientsStore(firestore);
  });

  test('1. registra um cliente válido e retorna client_id/client_id_issued_at gerados', async () => {
    const registered = await store.registerClient({ ...VALID_PUBLIC_CLIENT } as any);

    expect(typeof registered.client_id).toBe('string');
    expect(registered.client_id.length).toBeGreaterThan(0);
    expect(registered.client_id_issued_at).toBeGreaterThan(0);
    expect(registered.redirect_uris).toEqual(VALID_PUBLIC_CLIENT.redirect_uris);
    // Cliente público: nenhum client_secret é gerado/retornado.
    expect(registered.client_secret).toBeUndefined();
  });

  test('registra um cliente confidencial e retorna client_secret em texto puro apenas na resposta', async () => {
    const registered = await store.registerClient({
      ...VALID_CONFIDENTIAL_CLIENT,
      client_secret: 'plain-secret-value-from-handler',
    } as any);

    expect(registered.client_secret).toBe('plain-secret-value-from-handler');
  });

  test('2. recupera o cliente pelo client_id após o registro', async () => {
    const registered = await store.registerClient({ ...VALID_PUBLIC_CLIENT } as any);

    const fetched = await store.getClient(registered.client_id);

    expect(fetched).toBeDefined();
    expect(fetched?.client_id).toBe(registered.client_id);
    expect(fetched?.client_name).toBe(VALID_PUBLIC_CLIENT.client_name);
    expect(fetched?.redirect_uris).toEqual(VALID_PUBLIC_CLIENT.redirect_uris);
  });

  test('getClient retorna undefined para client_id desconhecido', async () => {
    const fetched = await store.getClient('does-not-exist');
    expect(fetched).toBeUndefined();
  });

  test('getClient nunca reconstrói o client_secret em texto puro a partir do Firestore', async () => {
    const registered = await store.registerClient({
      ...VALID_CONFIDENTIAL_CLIENT,
      client_secret: 'plain-secret-value-from-handler',
    } as any);

    const fetched = await store.getClient(registered.client_id);
    expect(fetched?.client_secret).toBeUndefined();
  });

  test('3. rejeita metadados inválidos: redirect_uris vazio', async () => {
    await expect(
      store.registerClient({ ...VALID_PUBLIC_CLIENT, redirect_uris: [] } as any)
    ).rejects.toThrow(/redirect_uris/);
  });

  test('3. rejeita metadados inválidos: grant_type não suportado', async () => {
    await expect(
      store.registerClient({ ...VALID_PUBLIC_CLIENT, grant_types: ['client_credentials'] } as any)
    ).rejects.toThrow(/grant_type/);
  });

  test('3. rejeita metadados inválidos: response_type diferente de "code"', async () => {
    await expect(
      store.registerClient({ ...VALID_PUBLIC_CLIENT, response_types: ['token'] } as any)
    ).rejects.toThrow(/response_type/);
  });

  test('3. rejeita metadados inválidos: token_endpoint_auth_method desconhecido', async () => {
    await expect(
      store.registerClient({ ...VALID_PUBLIC_CLIENT, token_endpoint_auth_method: 'client_secret_jwt' } as any)
    ).rejects.toThrow(/token_endpoint_auth_method/);
  });

  test('3. rejeita metadados inválidos: redirect_uri http:// fora de loopback', async () => {
    await expect(
      store.registerClient({
        ...VALID_PUBLIC_CLIENT,
        redirect_uris: ['http://malicious.example.com/callback'],
      } as any)
    ).rejects.toThrow(/loopback/);
  });

  test('3. aceita redirect_uri http:// em loopback (localhost/127.0.0.1)', async () => {
    const registered = await store.registerClient({
      ...VALID_PUBLIC_CLIENT,
      redirect_uris: ['http://127.0.0.1:8090/callback', 'http://localhost:8090/callback'],
    } as any);
    expect(registered.redirect_uris).toHaveLength(2);
  });

  test('4. confirma que os dados persistem no Firestore, com o secret apenas como hash', async () => {
    const registered = await store.registerClient({
      ...VALID_CONFIDENTIAL_CLIENT,
      client_secret: 'plain-secret-value-from-handler',
    } as any);

    const snap = await (firestore as any)
      .collection(OAUTH_CLIENTS_COLLECTION)
      .doc(registered.client_id)
      .get();

    expect(snap.exists).toBe(true);
    const record = snap.data();
    expect(record.client_id).toBe(registered.client_id);
    expect(record.createdAt).toBeTruthy();
    expect(record.updatedAt).toBeTruthy();
    // Persistência segura: o hash é salvo, o texto puro nunca é gravado.
    expect(record.clientSecretHash).toBeTruthy();
    expect(record.clientSecretHash).not.toBe('plain-secret-value-from-handler');
    expect(JSON.stringify(record)).not.toContain('plain-secret-value-from-handler');
  });
});

describe('assertValidClientMetadata', () => {
  test('aceita metadados mínimos válidos, aplicando defaults do RFC 7591', () => {
    expect(() =>
      assertValidClientMetadata({ redirect_uris: ['https://client.example.com/callback'] } as any)
    ).not.toThrow();
  });

  test('exige ao menos uma redirect_uri', () => {
    expect(() => assertValidClientMetadata({ redirect_uris: [] } as any)).toThrow(/redirect_uris/);
  });

  test('exige grant_types incluir authorization_code quando informado explicitamente', () => {
    expect(() =>
      assertValidClientMetadata({
        redirect_uris: ['https://client.example.com/callback'],
        grant_types: ['refresh_token'],
      } as any)
    ).toThrow(/authorization_code/);
  });
});
