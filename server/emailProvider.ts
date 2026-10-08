import { Resend } from 'resend';

/**
 * Camada de envio de e-mail independente de provedor, usada pelo resumo
 * diário. (O e-mail de convite continua em server/emailService.ts, inalterado.)
 *
 * Configuração por ambiente:
 *   EMAIL_PROVIDER          'brevo' (padrão) | 'resend'
 *   EMAIL_PROVIDER_API_KEY  chave de API do provedor escolhido
 *   EMAIL_FROM              remetente, ex.: 'Prisma <voce@empresa.com.br>'
 *
 * Brevo é o padrão porque o plano gratuito (300 e-mails/dia) permite enviar
 * para qualquer destinatário usando um remetente de e-mail verificado, sem
 * domínio próprio. No Resend, sem domínio verificado, só é possível enviar
 * para o e-mail do dono da conta.
 */

export interface OutgoingEmail {
  to: string;
  toName?: string;
  subject: string;
  html: string;
  text: string;
}

export interface EmailSendOutcome {
  success: boolean;
  messageId?: string;
  error?: string;
}

export interface EmailProvider {
  readonly name: string;
  send(email: OutgoingEmail): Promise<EmailSendOutcome>;
}

export type EmailProviderName = 'brevo' | 'resend';

/** Separa 'Nome <email@x>' em nome + e-mail (aceita também só o e-mail). */
export function parseSender(from: string): { name?: string; email: string } {
  const match = /^\s*(.*?)\s*<\s*([^<>\s]+)\s*>\s*$/.exec(from);
  if (match) {
    const name = match[1].replace(/^"|"$/g, '').trim();
    return { name: name || undefined, email: match[2] };
  }
  return { email: from.trim() };
}

export function createBrevoProvider(apiKey: string, from: string, fetchImpl: typeof fetch = fetch): EmailProvider {
  const sender = parseSender(from);
  return {
    name: 'brevo',
    async send(email) {
      try {
        const res = await fetchImpl('https://api.brevo.com/v3/smtp/email', {
          method: 'POST',
          headers: { 'api-key': apiKey, 'content-type': 'application/json', accept: 'application/json' },
          body: JSON.stringify({
            sender: sender.name ? { name: sender.name, email: sender.email } : { email: sender.email },
            to: [email.toName ? { email: email.to, name: email.toName } : { email: email.to }],
            subject: email.subject,
            htmlContent: email.html,
            textContent: email.text,
          }),
        });
        const body = (await res.json().catch(() => ({}))) as { messageId?: string; message?: string };
        if (!res.ok) {
          return { success: false, error: body.message || `Brevo respondeu HTTP ${res.status}.` };
        }
        return { success: true, messageId: body.messageId };
      } catch (err: any) {
        return { success: false, error: err?.message || 'Falha de rede ao chamar a API do Brevo.' };
      }
    },
  };
}

export function createResendProvider(apiKey: string, from: string): EmailProvider {
  const client = new Resend(apiKey);
  return {
    name: 'resend',
    async send(email) {
      try {
        const response = await client.emails.send({
          from,
          to: [email.to],
          subject: email.subject,
          html: email.html,
          text: email.text,
        });
        if (response.error) return { success: false, error: response.error.message };
        return { success: true, messageId: response.data?.id };
      } catch (err: any) {
        return { success: false, error: err?.message || 'Falha ao chamar a API do Resend.' };
      }
    },
  };
}

/**
 * Provedor configurado no ambiente, ou um motivo legível quando a configuração
 * está incompleta (nunca inclui o valor das credenciais).
 */
export function getConfiguredEmailProvider(
  env: NodeJS.ProcessEnv = process.env
): { provider: EmailProvider | null; reason?: string } {
  const name = (env.EMAIL_PROVIDER?.trim().toLowerCase() || 'brevo') as EmailProviderName;
  const apiKey = env.EMAIL_PROVIDER_API_KEY?.trim();
  const from = env.EMAIL_FROM?.trim();

  if (name !== 'brevo' && name !== 'resend') {
    return { provider: null, reason: `EMAIL_PROVIDER inválido: use "brevo" ou "resend".` };
  }
  if (!apiKey) return { provider: null, reason: 'EMAIL_PROVIDER_API_KEY não está configurada no ambiente.' };
  if (!from) return { provider: null, reason: 'EMAIL_FROM não está configurado no ambiente.' };

  return { provider: name === 'resend' ? createResendProvider(apiKey, from) : createBrevoProvider(apiKey, from) };
}
