import type express from 'express';
import { isAllowedEmail, EMAIL_DOMAIN_RESTRICTION_MESSAGE } from '../../src/utils/emailDomain';
import { getConfiguredEmailProvider, type EmailProvider } from '../emailProvider';
import { FixedWindowRateLimiter } from './rateLimiter';
import { buildPasswordResetEmail } from './template';

/**
 * Redefinição de senha enviada pelo backend (POST /api/auth/password-reset).
 *
 * O link gerado pelo Admin SDK (generatePasswordResetLink) aponta sempre para
 * o manipulador de ações configurado no Firebase (por padrão
 * https://tasks-exitus.firebaseapp.com/__/auth/action) — ActionCodeSettings.url
 * vira apenas o "continueUrl". Por isso extraímos o oobCode desse link e
 * montamos o link da página própria do Prisma (/redefinir-senha), onde o
 * client SDK valida (verifyPasswordResetCode) e troca a senha
 * (confirmPasswordReset) na mesma conta.
 *
 * Nunca registra oobCode, links ou credenciais nos logs.
 */

export const DEFAULT_PASSWORD_RESET_PAGE_URL = 'https://task-flow-uthv.onrender.com/redefinir-senha';

export const PASSWORD_RESET_GENERIC_MESSAGE =
  'Se houver uma conta do Prisma com este e-mail, enviaremos as instruções de redefinição de senha.';

const MAX_EMAIL_LENGTH = 254;

/**
 * URL fixa da página de redefinição. Vem só do ambiente (nunca dos cabeçalhos
 * da requisição, para que ninguém consiga desviar o oobCode para outro host).
 * Aceita https, ou http apenas para localhost.
 */
export function getPasswordResetPageUrl(env: NodeJS.ProcessEnv = process.env): string {
  const raw = env.PASSWORD_RESET_PAGE_URL?.trim() || DEFAULT_PASSWORD_RESET_PAGE_URL;
  const url = new URL(raw);
  const isLocalhost = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLocalhost)) {
    throw new Error('PASSWORD_RESET_PAGE_URL deve usar https (http só em localhost).');
  }
  if (url.search || url.hash) {
    throw new Error('PASSWORD_RESET_PAGE_URL não deve ter parâmetros nem fragmento.');
  }
  return url.toString();
}

/** Troca o host do link do Firebase pela página do Prisma, mantendo só o necessário. */
export function buildPasswordResetPageLink(firebaseLink: string, pageUrl: string): string {
  const source = new URL(firebaseLink);
  const mode = source.searchParams.get('mode');
  const oobCode = source.searchParams.get('oobCode');
  if (mode !== 'resetPassword' || !oobCode) {
    throw new Error('Link do Firebase sem mode=resetPassword ou oobCode.');
  }
  const target = new URL(pageUrl);
  target.searchParams.set('mode', 'resetPassword');
  target.searchParams.set('oobCode', oobCode);
  target.searchParams.set('lang', 'pt-BR');
  return target.toString();
}

/** "comercial03.exitus@px.com.br" → "co***@px.com.br" (para logs). */
export function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  return `${local.slice(0, 2)}***@${domain ?? ''}`;
}

/** Só o código do erro: mensagens do Firebase podem conter o e-mail. */
function errorCode(err: any): string {
  return String(err?.code || err?.errorInfo?.code || err?.name || 'unknown');
}

/** Mensagem do provedor de e-mail sem URLs, limitada em tamanho. */
function sanitizeProviderError(message: string | undefined): string {
  return (message || 'erro desconhecido').replace(/https?:\/\/\S+/g, '[url]').slice(0, 200);
}

/** Subconjunto do firebase-admin/auth usado aqui (injetável nos testes). */
export interface PasswordResetAuth {
  getUserByEmail(email: string): Promise<{ uid: string; email?: string; disabled: boolean }>;
  generatePasswordResetLink(email: string): Promise<string>;
}

export interface PasswordResetDeps {
  getAuth: () => PasswordResetAuth;
  getEmailProvider?: () => EmailProvider | null;
  pageUrl?: string;
  logger?: Pick<Console, 'log' | 'warn' | 'error'>;
}

export type PasswordResetOutcome =
  | 'sent'
  | 'invalid_domain'
  | 'not_found'
  | 'disabled'
  | 'firebase_error'
  | 'email_not_configured'
  | 'email_error';

/** Processa um pedido já aceito pela rota. O resultado nunca vai para o cliente. */
export async function processPasswordResetRequest(
  rawEmail: string,
  deps: PasswordResetDeps
): Promise<PasswordResetOutcome> {
  const logger = deps.logger ?? console;
  const email = rawEmail.trim().toLowerCase();
  if (!isAllowedEmail(email)) return 'invalid_domain';
  const masked = maskEmail(email);

  let user: { uid: string; email?: string; disabled: boolean };
  let firebaseLink: string;
  try {
    const auth = deps.getAuth();
    try {
      user = await auth.getUserByEmail(email);
    } catch (err: any) {
      if (errorCode(err) === 'auth/user-not-found') {
        logger.log('[Password Reset] Conta inexistente; nada enviado.', { email: masked });
        return 'not_found';
      }
      throw err;
    }
    if (user.disabled || !isAllowedEmail(user.email)) {
      logger.warn('[Password Reset] Conta desativada ou fora do domínio; nada enviado.', { uid: user.uid });
      return 'disabled';
    }
    // Sem ActionCodeSettings: o continueUrl não é usado pela página do Prisma.
    firebaseLink = await auth.generatePasswordResetLink(user.email!);
  } catch (err) {
    logger.error('[Password Reset] Falha no Firebase Admin.', { email: masked, code: errorCode(err) });
    return 'firebase_error';
  }

  let resetUrl: string;
  try {
    resetUrl = buildPasswordResetPageLink(firebaseLink, deps.pageUrl ?? getPasswordResetPageUrl());
  } catch (err: any) {
    logger.error('[Password Reset] Não foi possível montar o link da página.', { uid: user.uid, reason: err?.message });
    return 'firebase_error';
  }

  const provider = deps.getEmailProvider ? deps.getEmailProvider() : getConfiguredEmailProvider().provider;
  if (!provider) {
    logger.error('[Password Reset] Provedor de e-mail não configurado.', { uid: user.uid });
    return 'email_not_configured';
  }

  let outcome;
  try {
    outcome = await provider.send(buildPasswordResetEmail(user.email!, resetUrl));
  } catch (err: any) {
    outcome = { success: false, error: err?.message };
  }
  if (!outcome.success) {
    logger.error('[Password Reset] Falha ao enviar o e-mail.', {
      uid: user.uid,
      provider: provider.name,
      error: sanitizeProviderError(outcome.error),
    });
    return 'email_error';
  }

  logger.log('[Password Reset] E-mail enviado.', { uid: user.uid, provider: provider.name, messageId: outcome.messageId });
  return 'sent';
}

/**
 * IP do cliente: a última entrada de X-Forwarded-For (a que o proxy da
 * hospedagem acrescenta; as anteriores podem ser forjadas pelo cliente).
 */
export function getClientIp(req: express.Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  const header = Array.isArray(forwarded) ? forwarded[forwarded.length - 1] : forwarded;
  const last = header?.split(',').map((part) => part.trim()).filter(Boolean).pop();
  return last || req.socket?.remoteAddress || 'unknown';
}

export interface PasswordResetRouteOptions extends PasswordResetDeps {
  ipLimiter?: FixedWindowRateLimiter;
  emailLimiter?: FixedWindowRateLimiter;
  globalLimiter?: FixedWindowRateLimiter;
  /** Recebe o processamento em segundo plano (os testes aguardam por aqui). */
  onProcessed?: (work: Promise<PasswordResetOutcome>) => void;
}

const MINUTE = 60_000;

/**
 * POST /api/auth/password-reset { email }
 *
 * - 400 para e-mail malformado ou fora de @px.com.br (regra já pública na tela de login);
 * - 429 quando o IP ou o limite global estoura;
 * - 202 com a mesma mensagem genérica em todos os outros casos. O envio roda
 *   depois da resposta, então nem o conteúdo nem o tempo de resposta revelam
 *   se o e-mail está cadastrado. O limite por e-mail descarta em silêncio.
 */
export function createPasswordResetRequestHandler(options: PasswordResetRouteOptions): express.RequestHandler {
  const ipLimiter = options.ipLimiter ?? new FixedWindowRateLimiter(5, 15 * MINUTE);
  const emailLimiter = options.emailLimiter ?? new FixedWindowRateLimiter(3, 60 * MINUTE);
  // Protege a cota diária do Brevo (300 no plano gratuito).
  const globalLimiter = options.globalLimiter ?? new FixedWindowRateLimiter(60, 60 * MINUTE);
  const logger = options.logger ?? console;

  return (req, res) => {
    if (!ipLimiter.consume(getClientIp(req))) {
      return res.status(429).json({ error: 'Muitas solicitações. Aguarde alguns minutos e tente novamente.' });
    }

    const rawEmail = req.body?.email;
    if (typeof rawEmail !== 'string' || rawEmail.length > MAX_EMAIL_LENGTH || !isAllowedEmail(rawEmail)) {
      return res.status(400).json({ error: EMAIL_DOMAIN_RESTRICTION_MESSAGE });
    }

    if (!globalLimiter.consume('global')) {
      logger.warn('[Password Reset] Limite global de solicitações atingido.');
      return res.status(429).json({ error: 'Muitas solicitações. Aguarde alguns minutos e tente novamente.' });
    }

    const email = rawEmail.trim().toLowerCase();
    res.status(202).json({ message: PASSWORD_RESET_GENERIC_MESSAGE });

    if (!emailLimiter.consume(email)) {
      logger.warn('[Password Reset] Limite por e-mail atingido; nada enviado.', { email: maskEmail(email) });
      return;
    }

    const work = processPasswordResetRequest(email, options).catch((err) => {
      logger.error('[Password Reset] Erro inesperado.', { code: errorCode(err) });
      return 'firebase_error' as const;
    });
    options.onProcessed?.(work);
  };
}
