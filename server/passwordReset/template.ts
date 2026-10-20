import { escapeHtml } from '../emailService';
import type { OutgoingEmail } from '../emailProvider';

/** E-mail de redefinição de senha do Prisma (mesmo visual do e-mail de convite). */
export function buildPasswordResetEmail(toEmail: string, resetUrl: string): OutgoingEmail {
  const url = escapeHtml(resetUrl);
  const html = `
<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Redefinição de senha do Prisma</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f8fafc; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #1e293b;">
  <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #f8fafc; padding: 40px 20px;">
    <tr>
      <td align="center">
        <table width="100%" border="0" cellspacing="0" cellpadding="0" style="max-width: 560px; background-color: #ffffff; border-radius: 12px; border: 1px solid #e2e8f0; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05);">
          <tr>
            <td style="padding: 32px 32px 24px 32px; border-bottom: 1px solid #f1f5f9;">
              <span style="font-size: 20px; font-weight: 700; color: #0f172a; letter-spacing: -0.5px;">Prisma</span>
            </td>
          </tr>
          <tr>
            <td style="padding: 32px;">
              <h1 style="margin: 0 0 16px 0; font-size: 22px; font-weight: 600; color: #0f172a; line-height: 1.3;">
                Redefina sua senha
              </h1>
              <p style="margin: 0 0 20px 0; font-size: 15px; line-height: 1.6; color: #475569;">
                Recebemos um pedido para definir uma nova senha para a conta <strong>${escapeHtml(toEmail)}</strong> no Prisma.
              </p>
              <table width="100%" border="0" cellspacing="0" cellpadding="0" style="margin: 28px 0;">
                <tr>
                  <td align="center">
                    <a href="${url}" target="_blank" rel="noopener noreferrer" style="display: inline-block; background-color: #2955e8; color: #ffffff; font-size: 15px; font-weight: 600; text-decoration: none; padding: 12px 28px; border-radius: 8px; box-shadow: 0 2px 4px rgba(41, 85, 232, 0.2);">
                      Definir nova senha
                    </a>
                  </td>
                </tr>
              </table>
              <p style="margin: 0 0 12px 0; font-size: 13px; line-height: 1.5; color: #64748b;">
                Ou copie e cole este link diretamente no seu navegador:<br>
                <a href="${url}" target="_blank" rel="noopener noreferrer" style="color: #2955e8; word-break: break-all; font-size: 12px;">${url}</a>
              </p>
              <div style="margin-top: 24px; padding: 12px 16px; background-color: #f1f5f9; border-radius: 6px; font-size: 12px; color: #64748b; line-height: 1.4;">
                ⏳ <strong>Validade:</strong> o link vale por 1 hora e só pode ser usado uma vez.
              </div>
              <hr style="margin: 28px 0 20px 0; border: none; border-top: 1px solid #f1f5f9;">
              <p style="margin: 0; font-size: 12px; line-height: 1.5; color: #94a3b8;">
                Se você não pediu a redefinição, ignore este e-mail. Sua senha atual continua valendo.
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding: 20px 32px; background-color: #f8fafc; border-top: 1px solid #f1f5f9; text-align: center;">
              <p style="margin: 0; font-size: 12px; color: #94a3b8;">Prisma • Gestão Segura de Workspaces e Projetos</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
`;

  const text = `
Redefina sua senha do Prisma

Recebemos um pedido para definir uma nova senha para a conta ${toEmail}.

Para definir a nova senha, acesse o link abaixo:
${resetUrl}

O link vale por 1 hora e só pode ser usado uma vez.

Se você não pediu a redefinição, ignore este e-mail. Sua senha atual continua valendo.
`;

  return { to: toEmail, subject: 'Redefinição de senha - Prisma', html, text };
}
