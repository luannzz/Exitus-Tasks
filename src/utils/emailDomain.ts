/**
 * Restrição de domínio de acesso ao Prisma.
 *
 * Fonte única da regra, usada pelo frontend (authService/AuthModal) e pelo
 * backend (server/authContext.ts e /mcp). A mesma regra também está espelhada
 * em firestore.rules (função isAuthenticated), que é a barreira para acessos
 * diretos ao Firestore.
 */
export const ALLOWED_EMAIL_DOMAIN = 'px.com.br';

export const EMAIL_DOMAIN_RESTRICTION_MESSAGE = 'Acesso permitido somente para contas @px.com.br.';

/**
 * true somente quando o e-mail termina exatamente em "@px.com.br"
 * (sem diferenciar maiúsculas/minúsculas). Rejeita domínios parecidos como
 * "@px.com.br.exemplo.com", "@sub.px.com.br" ou "@xpx.com.br", e endereços
 * com mais de um "@".
 */
export function isAllowedEmail(email: unknown): boolean {
  if (typeof email !== 'string') return false;
  const normalized = email.trim().toLowerCase();
  const parts = normalized.split('@');
  if (parts.length !== 2) return false;
  const [local, domain] = parts;
  return local.length > 0 && !/\s/.test(local) && domain === ALLOWED_EMAIL_DOMAIN;
}
