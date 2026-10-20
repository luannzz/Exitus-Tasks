/**
 * Testes da redefinição de senha pelo backend (POST /api/auth/password-reset).
 * `bun test server/passwordReset`
 *
 * O Firebase Admin e o provedor de e-mail são substituídos por fakes; a rota
 * roda num servidor Express real.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import express from 'express';
import type { Server } from 'node:http';
import type { EmailProvider, EmailSendOutcome, OutgoingEmail } from '../emailProvider';
import { FixedWindowRateLimiter } from './rateLimiter';
import {
  PASSWORD_RESET_GENERIC_MESSAGE,
  buildPasswordResetPageLink,
  createPasswordResetRequestHandler,
  getClientIp,
  getPasswordResetPageUrl,
  maskEmail,
  processPasswordResetRequest,
  type PasswordResetAuth,
  type PasswordResetOutcome,
} from './passwordReset';

const PAGE_URL = 'https://prisma.test/redefinir-senha';
const OOB = 'oob-SECRETO-123';
const FIREBASE_LINK = `https://tasks-exitus.firebaseapp.com/__/auth/action?mode=resetPassword&oobCode=${OOB}&apiKey=AIza-fake&lang=en`;

class FakeAuth implements PasswordResetAuth {
  users = new Map<string, { uid: string; email: string; disabled: boolean }>();
  linkCalls: string[] = [];
  lookupError: any = null;
  linkError: any = null;
  link = FIREBASE_LINK;

  async getUserByEmail(email: string) {
    if (this.lookupError) throw this.lookupError;
    const user = this.users.get(email);
    if (!user) throw Object.assign(new Error(`There is no user record corresponding to ${email}`), { code: 'auth/user-not-found' });
    return user;
  }
  async generatePasswordResetLink(email: string) {
    this.linkCalls.push(email);
    if (this.linkError) throw this.linkError;
    return this.link;
  }
}

function fakeProvider(outcome: EmailSendOutcome | Error = { success: true, messageId: 'msg-1' }) {
  const sent: OutgoingEmail[] = [];
  const provider: EmailProvider & { sent: OutgoingEmail[] } = {
    name: 'fake',
    sent,
    async send(email) {
      sent.push(email);
      if (outcome instanceof Error) throw outcome;
      return outcome;
    },
  };
  return provider;
}

function captureLogger() {
  const lines: string[] = [];
  const push = (...args: unknown[]) => lines.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' '));
  return { logger: { log: push, warn: push, error: push }, lines };
}

let auth: FakeAuth;
beforeEach(() => {
  auth = new FakeAuth();
  auth.users.set('ana@px.com.br', { uid: 'uid-ana', email: 'ana@px.com.br', disabled: false });
});

describe('buildPasswordResetPageLink', () => {
  test('troca o host pela página do Prisma e mantém só mode, oobCode e lang', () => {
    const link = new URL(buildPasswordResetPageLink(FIREBASE_LINK, PAGE_URL));
    expect(link.origin + link.pathname).toBe(PAGE_URL);
    expect(link.searchParams.get('mode')).toBe('resetPassword');
    expect(link.searchParams.get('oobCode')).toBe(OOB);
    expect(link.searchParams.get('lang')).toBe('pt-BR');
    expect(link.searchParams.has('apiKey')).toBe(false);
  });

  test('rejeita link sem oobCode ou de outra ação', () => {
    expect(() => buildPasswordResetPageLink('https://x.test/__/auth/action?mode=resetPassword', PAGE_URL)).toThrow();
    expect(() => buildPasswordResetPageLink(`https://x.test/__/auth/action?mode=verifyEmail&oobCode=${OOB}`, PAGE_URL)).toThrow();
  });
});

describe('getPasswordResetPageUrl', () => {
  test('padrão aponta para a página publicada', () => {
    expect(getPasswordResetPageUrl({})).toBe('https://task-flow-uthv.onrender.com/redefinir-senha');
  });
  test('aceita https e http://localhost; recusa http externo e parâmetros', () => {
    expect(getPasswordResetPageUrl({ PASSWORD_RESET_PAGE_URL: PAGE_URL })).toBe(PAGE_URL);
    expect(getPasswordResetPageUrl({ PASSWORD_RESET_PAGE_URL: 'http://localhost:3000/redefinir-senha' })).toBe(
      'http://localhost:3000/redefinir-senha'
    );
    expect(() => getPasswordResetPageUrl({ PASSWORD_RESET_PAGE_URL: 'http://prisma.test/redefinir-senha' })).toThrow();
    expect(() => getPasswordResetPageUrl({ PASSWORD_RESET_PAGE_URL: `${PAGE_URL}?x=1` })).toThrow();
  });
});

describe('processPasswordResetRequest', () => {
  test('conta válida: gera o link para a conta existente e envia para a página do Prisma', async () => {
    const provider = fakeProvider();
    const { logger, lines } = captureLogger();
    const outcome = await processPasswordResetRequest('  Ana@PX.com.br ', {
      getAuth: () => auth,
      getEmailProvider: () => provider,
      pageUrl: PAGE_URL,
      logger,
    });

    expect(outcome).toBe('sent');
    expect(auth.linkCalls).toEqual(['ana@px.com.br']);
    expect(provider.sent).toHaveLength(1);
    const email = provider.sent[0];
    expect(email.to).toBe('ana@px.com.br');
    expect(email.subject).toBe('Redefinição de senha - Prisma');
    const expected = `${PAGE_URL}?mode=resetPassword&oobCode=${OOB}&lang=pt-BR`;
    expect(email.text).toContain(expected);
    expect(email.html).toContain(`href="${expected.replace(/&/g, '&amp;')}"`);
    expect(email.html).not.toContain('firebaseapp.com');
    expect(lines.join('\n')).not.toContain(OOB);
    expect(lines.join('\n')).not.toContain('ana@px.com.br');
  });

  test('domínio inválido: não consulta o Firebase nem envia', async () => {
    const provider = fakeProvider();
    for (const email of ['ana@gmail.com', 'ana@px.com.br.evil.com', 'ana@sub.px.com.br']) {
      expect(
        await processPasswordResetRequest(email, { getAuth: () => auth, getEmailProvider: () => provider, pageUrl: PAGE_URL })
      ).toBe('invalid_domain');
    }
    expect(auth.linkCalls).toEqual([]);
    expect(provider.sent).toEqual([]);
  });

  test('e-mail inexistente: nada é gerado nem enviado, log sem e-mail completo', async () => {
    const provider = fakeProvider();
    const { logger, lines } = captureLogger();
    const outcome = await processPasswordResetRequest('ninguem@px.com.br', {
      getAuth: () => auth,
      getEmailProvider: () => provider,
      pageUrl: PAGE_URL,
      logger,
    });
    expect(outcome).toBe('not_found');
    expect(auth.linkCalls).toEqual([]);
    expect(provider.sent).toEqual([]);
    expect(lines.join('\n')).not.toContain('ninguem@px.com.br');
  });

  test('conta desativada: nada é enviado', async () => {
    auth.users.set('bia@px.com.br', { uid: 'uid-bia', email: 'bia@px.com.br', disabled: true });
    const provider = fakeProvider();
    const outcome = await processPasswordResetRequest('bia@px.com.br', {
      getAuth: () => auth,
      getEmailProvider: () => provider,
      pageUrl: PAGE_URL,
      logger: captureLogger().logger,
    });
    expect(outcome).toBe('disabled');
    expect(provider.sent).toEqual([]);
  });

  test('falha do Firebase na consulta ou na geração do link: firebase_error, só o código no log', async () => {
    const { logger, lines } = captureLogger();
    const provider = fakeProvider();
    const deps = { getAuth: () => auth, getEmailProvider: () => provider, pageUrl: PAGE_URL, logger };

    auth.lookupError = Object.assign(new Error('credencial inválida para ana@px.com.br'), { code: 'app/invalid-credential' });
    expect(await processPasswordResetRequest('ana@px.com.br', deps)).toBe('firebase_error');

    auth.lookupError = null;
    auth.linkError = Object.assign(new Error('quota'), { code: 'auth/internal-error' });
    expect(await processPasswordResetRequest('ana@px.com.br', deps)).toBe('firebase_error');

    expect(provider.sent).toEqual([]);
    const log = lines.join('\n');
    expect(log).toContain('app/invalid-credential');
    expect(log).toContain('auth/internal-error');
    expect(log).not.toContain('ana@px.com.br');
  });

  test('Admin SDK indisponível (getAuth lança): firebase_error', async () => {
    const outcome = await processPasswordResetRequest('ana@px.com.br', {
      getAuth: () => {
        throw Object.assign(new Error('no app'), { code: 'app/no-app' });
      },
      getEmailProvider: () => fakeProvider(),
      pageUrl: PAGE_URL,
      logger: captureLogger().logger,
    });
    expect(outcome).toBe('firebase_error');
  });

  test('link inesperado do Firebase (sem oobCode): firebase_error, nada enviado', async () => {
    auth.link = 'https://tasks-exitus.firebaseapp.com/__/auth/action?mode=resetPassword';
    const provider = fakeProvider();
    const outcome = await processPasswordResetRequest('ana@px.com.br', {
      getAuth: () => auth,
      getEmailProvider: () => provider,
      pageUrl: PAGE_URL,
      logger: captureLogger().logger,
    });
    expect(outcome).toBe('firebase_error');
    expect(provider.sent).toEqual([]);
  });

  test('Brevo recusa ou lança: email_error, sem link nem oobCode no log', async () => {
    for (const failure of [
      { success: false, error: `invalid sender; link https://prisma.test/redefinir-senha?oobCode=${OOB}` },
      new Error('network down'),
    ] as const) {
      const { logger, lines } = captureLogger();
      const outcome = await processPasswordResetRequest('ana@px.com.br', {
        getAuth: () => auth,
        getEmailProvider: () => fakeProvider(failure as any),
        pageUrl: PAGE_URL,
        logger,
      });
      expect(outcome).toBe('email_error');
      expect(lines.join('\n')).not.toContain(OOB);
    }
  });

  test('provedor de e-mail não configurado: email_not_configured', async () => {
    const outcome = await processPasswordResetRequest('ana@px.com.br', {
      getAuth: () => auth,
      getEmailProvider: () => null,
      pageUrl: PAGE_URL,
      logger: captureLogger().logger,
    });
    expect(outcome).toBe('email_not_configured');
  });
});

describe('FixedWindowRateLimiter', () => {
  test('bloqueia após o limite e libera na janela seguinte', () => {
    let now = 0;
    const limiter = new FixedWindowRateLimiter(2, 1000, () => now);
    expect(limiter.consume('a')).toBe(true);
    expect(limiter.consume('a')).toBe(true);
    expect(limiter.consume('a')).toBe(false);
    expect(limiter.consume('b')).toBe(true);
    now = 1000;
    expect(limiter.consume('a')).toBe(true);
  });

  test('não cresce além de maxKeys sob inundação de chaves', () => {
    const limiter = new FixedWindowRateLimiter(1, 60_000, () => 0, 3);
    expect(['k1', 'k2', 'k3'].map((k) => limiter.consume(k))).toEqual([true, true, true]);
    expect(limiter.consume('k4')).toBe(false);
  });
});

describe('helpers', () => {
  test('maskEmail', () => {
    expect(maskEmail('comercial03.exitus@px.com.br')).toBe('co***@px.com.br');
  });
  test('getClientIp usa a última entrada de X-Forwarded-For', () => {
    const req = { headers: { 'x-forwarded-for': '6.6.6.6, 203.0.113.9' }, socket: { remoteAddress: '10.0.0.1' } } as any;
    expect(getClientIp(req)).toBe('203.0.113.9');
    expect(getClientIp({ headers: {}, socket: { remoteAddress: '10.0.0.1' } } as any)).toBe('10.0.0.1');
  });
});

// ---------------------------------------------------------------------------
// Rota HTTP
// ---------------------------------------------------------------------------

describe('POST /api/auth/password-reset', () => {
  let server: Server;
  let baseUrl: string;
  let provider: ReturnType<typeof fakeProvider>;
  let pending: Promise<PasswordResetOutcome>[];
  let routeAuth: FakeAuth;

  beforeAll(async () => {
    routeAuth = new FakeAuth();
    routeAuth.users.set('ana@px.com.br', { uid: 'uid-ana', email: 'ana@px.com.br', disabled: false });
    routeAuth.users.set('caio@px.com.br', { uid: 'uid-caio', email: 'caio@px.com.br', disabled: false });
    provider = fakeProvider();
    pending = [];

    const app = express();
    app.use(express.json());
    app.post(
      '/api/auth/password-reset',
      createPasswordResetRequestHandler({
        getAuth: () => routeAuth,
        getEmailProvider: () => provider,
        pageUrl: PAGE_URL,
        logger: captureLogger().logger,
        ipLimiter: new FixedWindowRateLimiter(8, 60_000),
        emailLimiter: new FixedWindowRateLimiter(2, 60_000),
        globalLimiter: new FixedWindowRateLimiter(100, 60_000),
        onProcessed: (work) => pending.push(work),
      })
    );
    await new Promise<void>((resolve) => {
      server = app.listen(0, () => resolve());
    });
    const address = server.address();
    baseUrl = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`;
  });

  afterAll(() => server?.close());

  const post = (body: unknown, ip = '198.51.100.1') =>
    fetch(`${baseUrl}/api/auth/password-reset`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': ip },
      body: JSON.stringify(body),
    });

  test('existente e inexistente recebem exatamente a mesma resposta', async () => {
    const a = await post({ email: 'ana@px.com.br' });
    const b = await post({ email: 'ninguem@px.com.br' });
    expect(a.status).toBe(202);
    expect(b.status).toBe(202);
    expect(await a.json()).toEqual({ message: PASSWORD_RESET_GENERIC_MESSAGE });
    expect(await b.json()).toEqual({ message: PASSWORD_RESET_GENERIC_MESSAGE });

    expect(await Promise.all(pending)).toEqual(['sent', 'not_found']);
    expect(provider.sent.map((e) => e.to)).toEqual(['ana@px.com.br']);
  });

  test('domínio inválido ou corpo malformado: 400 sem consultar o Firebase', async () => {
    const before = routeAuth.linkCalls.length;
    for (const body of [{ email: 'ana@gmail.com' }, { email: 42 }, {}, { email: `${'a'.repeat(250)}@px.com.br` }]) {
      expect((await post(body, '198.51.100.2')).status).toBe(400);
    }
    expect(routeAuth.linkCalls.length).toBe(before);
  });

  test('limite por e-mail: resposta continua genérica, mas não envia de novo', async () => {
    pending.length = 0;
    provider.sent.length = 0;
    for (let i = 0; i < 3; i++) {
      expect((await post({ email: 'caio@px.com.br' }, `198.51.100.${10 + i}`)).status).toBe(202);
    }
    await Promise.all(pending);
    expect(provider.sent).toHaveLength(2);
  });

  test('limite por IP: 429 depois de esgotar a janela', async () => {
    const ip = '198.51.100.99';
    const statuses: number[] = [];
    for (let i = 0; i < 9; i++) statuses.push((await post({ email: 'x@gmail.com' }, ip)).status);
    expect(statuses.slice(0, 8).every((s) => s === 400)).toBe(true);
    expect(statuses[8]).toBe(429);
  });
});
