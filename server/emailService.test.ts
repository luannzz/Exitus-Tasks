import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import type { EmailProvider, EmailSendOutcome, OutgoingEmail } from './emailProvider';
import { escapeHtml, isEmailConfigured, sendInvitationEmail, type SendInvitationEmailParams } from './emailService';

const PARAMS: SendInvitationEmailParams = {
  toEmail: 'convidado@empresa.com',
  workspaceName: 'Time <Marketing>',
  inviterName: 'Ana & Cia',
  role: 'Member',
  inviteUrl: 'https://prisma.example.com/?inviteToken=abc123',
  expiresAt: '2026-10-16T12:00:00.000Z',
};

function fakeProvider(outcome: EmailSendOutcome | Error): EmailProvider & { sent: OutgoingEmail[] } {
  const sent: OutgoingEmail[] = [];
  return {
    name: 'fake',
    sent,
    async send(email) {
      sent.push(email);
      if (outcome instanceof Error) throw outcome;
      return outcome;
    },
  };
}

const ENV_KEYS = ['EMAIL_PROVIDER', 'EMAIL_PROVIDER_API_KEY', 'EMAIL_FROM'] as const;
let savedEnv: Record<string, string | undefined>;

beforeEach(() => {
  savedEnv = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
  ENV_KEYS.forEach((k) => delete process.env[k]);
});

afterEach(() => {
  ENV_KEYS.forEach((k) => {
    if (savedEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnv[k];
  });
});

describe('sendInvitationEmail', () => {
  test('sem EMAIL_PROVIDER_API_KEY: missingConfig, sem envio', async () => {
    process.env.EMAIL_FROM = 'Prisma <a@b.com>';
    const result = await sendInvitationEmail(PARAMS);
    expect(result.success).toBe(false);
    expect(result.missingConfig).toBe(true);
    expect(result.error).toContain('EMAIL_PROVIDER_API_KEY');
    expect(isEmailConfigured().configured).toBe(false);
  });

  test('sem EMAIL_FROM: missingConfig', async () => {
    process.env.EMAIL_PROVIDER_API_KEY = 'chave-de-teste';
    const result = await sendInvitationEmail(PARAMS);
    expect(result).toMatchObject({ success: false, missingConfig: true });
    expect(result.error).toContain('EMAIL_FROM');
  });

  test('configuração completa é reconhecida', () => {
    process.env.EMAIL_PROVIDER_API_KEY = 'chave-de-teste';
    process.env.EMAIL_FROM = 'Prisma <a@b.com>';
    expect(isEmailConfigured()).toEqual({ configured: true });
  });

  test('envio bem-sucedido: destinatário, assunto, link e messageId', async () => {
    const provider = fakeProvider({ success: true, messageId: 'msg-1' });
    const result = await sendInvitationEmail(PARAMS, provider);

    expect(result).toEqual({ success: true, messageId: 'msg-1' });
    expect(provider.sent).toHaveLength(1);
    const email = provider.sent[0];
    expect(email.to).toBe('convidado@empresa.com');
    expect(email.subject).toBe('Convite para colaborar no workspace Time <Marketing> - Prisma');
    expect(email.html).toContain('href="https://prisma.example.com/?inviteToken=abc123"');
    expect(email.text).toContain('https://prisma.example.com/?inviteToken=abc123');
  });

  test('conteúdo dinâmico é escapado no HTML', async () => {
    const provider = fakeProvider({ success: true });
    await sendInvitationEmail(PARAMS, provider);
    const { html } = provider.sent[0];
    expect(html).not.toContain('Time <Marketing>');
    expect(html).toContain('Time &lt;Marketing&gt;');
    expect(html).toContain('Ana &amp; Cia');
  });

  test('falha do provedor é repassada', async () => {
    const result = await sendInvitationEmail(PARAMS, fakeProvider({ success: false, error: 'sender not verified' }));
    expect(result).toEqual({ success: false, error: 'sender not verified' });
  });

  test('exceção do provedor vira falha controlada', async () => {
    const result = await sendInvitationEmail(PARAMS, fakeProvider(new Error('timeout')));
    expect(result).toEqual({ success: false, error: 'timeout' });
  });
});

describe('escapeHtml', () => {
  test('mantém a saída usada pelo resumo diário', () => {
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe('&lt;a href=&quot;x&quot;&gt;&#039;&amp;&#039;&lt;/a&gt;');
  });
});
