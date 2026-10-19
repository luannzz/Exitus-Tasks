/**
 * Testes da restrição de domínio de acesso (@px.com.br).
 * `bun test src/utils/emailDomain.test.ts`
 */
import { describe, test, expect } from 'bun:test';
import { isAllowedEmail, EMAIL_DOMAIN_RESTRICTION_MESSAGE } from './emailDomain.ts';

// Mesma expressão usada em firestore.rules (isAuthenticated), aplicada sobre
// email.lower() — rules `matches` exige casamento da string inteira.
const firestoreRuleMatches = (email: string) => /^[^@]+@px[.]com[.]br$/.test(email.toLowerCase());

const ALLOWED = ['ana@px.com.br', 'Ana.Paula@PX.COM.BR', 'comercial03.exitus@Px.Com.Br', '  joao@px.com.br  '];
const DENIED = [
  'ana@gmail.com',
  'ana@px.com.br.exemplo.com',
  'ana@sub.px.com.br',
  'ana@xpx.com.br',
  'ana@px.com',
  'ana@pxcom.br',
  'ana@px-com.br',
  'px.com.br',
  '@px.com.br',
  'ana@px.com.br@gmail.com',
  'ana@gmail.com@px.com.br',
  'ana silva@px.com.br',
  '',
];

describe('isAllowedEmail', () => {
  test.each(ALLOWED)('aceita %p', (email) => {
    expect(isAllowedEmail(email)).toBe(true);
  });

  test.each(DENIED)('rejeita %p', (email) => {
    expect(isAllowedEmail(email)).toBe(false);
  });

  test('rejeita valores que não são string', () => {
    expect(isAllowedEmail(undefined)).toBe(false);
    expect(isAllowedEmail(null)).toBe(false);
    expect(isAllowedEmail(123)).toBe(false);
  });

  test('mensagem de erro exibida ao usuário', () => {
    expect(EMAIL_DOMAIN_RESTRICTION_MESSAGE).toBe('Acesso permitido somente para contas @px.com.br.');
  });
});

describe('paridade com a regra do Firestore', () => {
  // E-mails vindos do token do Firebase Auth (sem espaços nas bordas).
  test.each([...ALLOWED.map((e) => e.trim()), ...DENIED.filter((e) => !e.includes(' '))])(
    'mesma decisão para %p',
    (email) => {
      expect(firestoreRuleMatches(email)).toBe(isAllowedEmail(email));
    }
  );
});
