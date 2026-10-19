/**
 * Testes da restrição de domínio no backend (verifyAuthToken e /mcp).
 * `bun test server/authContext.test.ts`
 *
 * O Firebase Admin real não está disponível aqui; o verifyIdToken é
 * substituído por um fake que só reconhece os tokens de teste abaixo e
 * rejeita qualquer outro (como o real faria).
 */
import { describe, test, expect, mock } from 'bun:test';

const FAKE_ID_TOKENS: Record<string, { uid: string; email?: string }> = {
  'token-px': { uid: 'uid_px', email: 'Ana@PX.com.br' },
  'token-gmail': { uid: 'uid_gmail', email: 'ana@gmail.com' },
  'token-lookalike': { uid: 'uid_look', email: 'ana@px.com.br.exemplo.com' },
  'token-sem-email': { uid: 'uid_anon' },
};

mock.module('firebase-admin/auth', () => ({
  getAuth: () => ({
    verifyIdToken: async (token: string) => {
      const found = FAKE_ID_TOKENS[token];
      if (!found) throw new Error('auth/argument-error');
      return { ...found, email_verified: true };
    },
    getUser: async () => {
      throw new Error('getUser não deve ser chamado nestes testes');
    },
  }),
}));

const { verifyAuthToken, isUidFromAllowedDomain } = await import('./authContext');

const reqWith = (token?: string) =>
  ({ headers: token ? { authorization: `Bearer ${token}` } : {} }) as any;

describe('verifyAuthToken — restrição @px.com.br', () => {
  test('aceita conta @px.com.br (e-mail normalizado em minúsculas)', async () => {
    const user = await verifyAuthToken(reqWith('token-px'));
    expect(user?.uid).toBe('uid_px');
    expect(user?.email).toBe('ana@px.com.br');
  });

  test('rejeita token válido de outro domínio (ex.: conta Google antiga)', async () => {
    expect(await verifyAuthToken(reqWith('token-gmail'))).toBeNull();
  });

  test('rejeita domínio parecido', async () => {
    expect(await verifyAuthToken(reqWith('token-lookalike'))).toBeNull();
  });

  test('rejeita conta sem e-mail', async () => {
    expect(await verifyAuthToken(reqWith('token-sem-email'))).toBeNull();
  });

  test('rejeita requisição sem token ou com token inválido', async () => {
    expect(await verifyAuthToken(reqWith())).toBeNull();
    expect(await verifyAuthToken(reqWith('qualquer-coisa'))).toBeNull();
  });
});

describe('isUidFromAllowedDomain — tokens OAuth do /mcp', () => {
  test('permite uid de conta @px.com.br', async () => {
    expect(await isUidFromAllowedDomain('mcp_px', async () => 'luan@px.com.br')).toBe(true);
  });

  test('nega uid de conta de outro domínio', async () => {
    expect(await isUidFromAllowedDomain('mcp_gmail', async () => 'luan@gmail.com')).toBe(false);
  });

  test('nega quando a conta não tem e-mail', async () => {
    expect(await isUidFromAllowedDomain('mcp_sem_email', async () => undefined)).toBe(false);
  });

  test('falha fechada quando não é possível consultar a conta', async () => {
    const failing = async () => {
      throw new Error('auth/user-not-found');
    };
    expect(await isUidFromAllowedDomain('mcp_erro', failing)).toBe(false);
  });
});
