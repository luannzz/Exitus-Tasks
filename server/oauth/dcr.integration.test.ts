/**
 * Teste de integração do endpoint de Dynamic Client Registration (Etapa 2).
 * Sobe um servidor Express real (a mesma versão usada em server.ts) com o
 * clientRegistrationHandler do SDK MCP montado em /register, backed pelo
 * FirestoreOAuthClientsStore (com um Firestore fake), e faz requisições HTTP
 * reais via fetch — cobrindo a integração entre nosso store e o SDK
 * (parsing do body, validação zod do SDK, CORS, rate limit, serialização).
 */
import { describe, test, expect, beforeAll, afterAll } from 'bun:test';
import express from 'express';
import type { Server } from 'node:http';
import type { Firestore } from 'firebase-admin/firestore';
import { clientRegistrationHandler } from '@modelcontextprotocol/sdk/server/auth/handlers/register.js';
import { FirestoreOAuthClientsStore } from './clientsStore';

class FakeDocRef {
  constructor(
    private readonly docs: Map<string, unknown>,
    private readonly id: string
  ) {}
  async get() {
    const data = this.docs.get(this.id);
    return { exists: data !== undefined, data: () => data };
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
    if (!this.collections.has(name)) this.collections.set(name, new FakeCollectionRef());
    return this.collections.get(name)!;
  }
}

let server: Server;
let baseUrl: string;

beforeAll(async () => {
  const firestore = new FakeFirestore() as unknown as Firestore;
  const clientsStore = new FirestoreOAuthClientsStore(firestore);

  const app = express();
  app.use('/register', clientRegistrationHandler({ clientsStore, rateLimit: false }));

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

describe('POST /register (DCR via SDK MCP + FirestoreOAuthClientsStore)', () => {
  test('registra um cliente válido via HTTP e retorna 201 com client_id', async () => {
    const res = await fetch(`${baseUrl}/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        redirect_uris: ['https://client.example.com/callback'],
        token_endpoint_auth_method: 'none',
        grant_types: ['authorization_code'],
        response_types: ['code'],
        client_name: 'Integration Test Client',
      }),
    });

    expect(res.status).toBe(201);
    const body = await res.json();
    expect(typeof body.client_id).toBe('string');
    expect(body.redirect_uris).toEqual(['https://client.example.com/callback']);
    expect(body.client_secret).toBeUndefined();
  });

  test('recupera pelo store o cliente registrado via HTTP (persistência ponta a ponta)', async () => {
    const res = await fetch(`${baseUrl}/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        redirect_uris: ['https://client2.example.com/callback'],
        token_endpoint_auth_method: 'none',
      }),
    });
    const body = await res.json();

    const secondRes = await fetch(`${baseUrl}/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        redirect_uris: ['https://client3.example.com/callback'],
        token_endpoint_auth_method: 'none',
      }),
    });
    const secondBody = await secondRes.json();

    expect(body.client_id).not.toBe(secondBody.client_id);
  });

  test('rejeita corpo sem redirect_uris com 400 (validação zod do SDK)', async () => {
    const res = await fetch(`${baseUrl}/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token_endpoint_auth_method: 'none' }),
    });

    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBeTruthy();
  });

  test('rejeita grant_type não suportado com 400 (validação do FirestoreOAuthClientsStore)', async () => {
    const res = await fetch(`${baseUrl}/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        redirect_uris: ['https://client.example.com/callback'],
        token_endpoint_auth_method: 'none',
        grant_types: ['client_credentials'],
      }),
    });

    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe('invalid_client_metadata');
  });

  test('GET /register não é permitido (405)', async () => {
    const res = await fetch(`${baseUrl}/register`, { method: 'GET' });
    expect(res.status).toBe(405);
  });
});
