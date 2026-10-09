import { getConfiguredEmailProvider, type EmailProvider, type EmailSendOutcome } from './emailProvider';

export interface SendInvitationEmailParams {
  toEmail: string;
  workspaceName: string;
  inviterName: string;
  role: string;
  inviteUrl: string;
  expiresAt: string;
}

export interface EmailSendResult {
  success: boolean;
  messageId?: string;
  error?: string;
  missingConfig?: boolean;
}

/**
 * Checks if email sending is fully configured.
 * Usa a mesma configuração do resumo diário (EMAIL_PROVIDER, EMAIL_PROVIDER_API_KEY,
 * EMAIL_FROM — ver server/emailProvider.ts).
 */
export function isEmailConfigured(): { configured: boolean; reason?: string } {
  const configured = getConfiguredEmailProvider();
  return configured.provider ? { configured: true } : { configured: false, reason: configured.reason };
}

/**
 * Sends a workspace invitation email via the configured provider safely without logging secrets or full tokens.
 * `provider` é injetável apenas para testes; por padrão usa o provedor do ambiente.
 */
export async function sendInvitationEmail(
  params: SendInvitationEmailParams,
  provider?: EmailProvider
): Promise<EmailSendResult> {
  let emailProvider = provider ?? null;
  if (!emailProvider) {
    const configured = getConfiguredEmailProvider();
    if (!configured.provider) {
      return {
        success: false,
        missingConfig: true,
        error: configured.reason,
      };
    }
    emailProvider = configured.provider;
  }

  const formattedExpiry = new Date(params.expiresAt).toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  const htmlContent = `
<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Convite para o workspace ${escapeHtml(params.workspaceName)}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f8fafc; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #1e293b;">
  <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #f8fafc; padding: 40px 20px;">
    <tr>
      <td align="center">
        <table width="100%" border="0" cellspacing="0" cellpadding="0" style="max-width: 560px; background-color: #ffffff; border-radius: 12px; border: 1px solid #e2e8f0; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05);">
          <!-- Header -->
          <tr>
            <td style="padding: 32px 32px 24px 32px; border-bottom: 1px solid #f1f5f9;">
              <table width="100%" border="0" cellspacing="0" cellpadding="0">
                <tr>
                  <td>
                    <span style="font-size: 20px; font-weight: 700; color: #0f172a; letter-spacing: -0.5px;">Prisma</span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Body -->
          <tr>
            <td style="padding: 32px;">
              <h1 style="margin: 0 0 16px 0; font-size: 22px; font-weight: 600; color: #0f172a; line-height: 1.3;">
                Você foi convidado para colaborar
              </h1>
              <p style="margin: 0 0 20px 0; font-size: 15px; line-height: 1.6; color: #475569;">
                Olá! <strong>${escapeHtml(params.inviterName)}</strong> convidou você para fazer parte do workspace <strong>${escapeHtml(params.workspaceName)}</strong> com o cargo de <strong>${escapeHtml(params.role)}</strong>.
              </p>

              <!-- CTA Button -->
              <table width="100%" border="0" cellspacing="0" cellpadding="0" style="margin: 28px 0;">
                <tr>
                  <td align="center">
                    <a href="${escapeHtml(params.inviteUrl)}" target="_blank" rel="noopener noreferrer" style="display: inline-block; background-color: #2955e8; color: #ffffff; font-size: 15px; font-weight: 600; text-decoration: none; padding: 12px 28px; border-radius: 8px; box-shadow: 0 2px 4px rgba(41, 85, 232, 0.2);">
                      Aceitar Convite
                    </a>
                  </td>
                </tr>
              </table>

              <p style="margin: 0 0 12px 0; font-size: 13px; line-height: 1.5; color: #64748b;">
                Ou copie e cole este link diretamente no seu navegador:<br>
                <a href="${escapeHtml(params.inviteUrl)}" target="_blank" rel="noopener noreferrer" style="color: #2955e8; word-break: break-all; font-size: 12px;">
                  ${escapeHtml(params.inviteUrl)}
                </a>
              </p>

              <div style="margin-top: 24px; padding: 12px 16px; background-color: #f1f5f9; border-radius: 6px; font-size: 12px; color: #64748b; line-height: 1.4;">
                ⏳ <strong>Validade:</strong> Este convite expira em <strong>${formattedExpiry}</strong> (7 dias).
              </div>

              <hr style="margin: 28px 0 20px 0; border: none; border-top: 1px solid #f1f5f9;">

              <p style="margin: 0; font-size: 12px; line-height: 1.5; color: #94a3b8;">
                Se você não esperava por este convite ou não reconhece o remetente, por favor desconsidere este e-mail. Nenhuma ação será realizada na sua conta sem a sua aprovação.
              </p>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="padding: 20px 32px; background-color: #f8fafc; border-top: 1px solid #f1f5f9; text-align: center;">
              <p style="margin: 0; font-size: 12px; color: #94a3b8;">
                Prisma • Gestão Segura de Workspaces e Projetos
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
`;

  const textContent = `
Você foi convidado para colaborar no Prisma!

${params.inviterName} convidou você para participar do workspace "${params.workspaceName}" como ${params.role}.

Para aceitar o convite, acesse o link abaixo:
${params.inviteUrl}

Validade do convite: até ${formattedExpiry} (7 dias).

Se você não esperava este convite, pode ignorar esta mensagem com segurança.
`;

  const subject = `Convite para colaborar no workspace ${params.workspaceName} - Prisma`;
  let result: EmailSendOutcome;
  try {
    result = await emailProvider.send({
      to: params.toEmail,
      subject,
      html: htmlContent,
      text: textContent,
    });
  } catch (err: any) {
    result = { success: false, error: err?.message || 'Erro inesperado na comunicação com o provedor de e-mail.' };
  }

  if (!result.success) {
    console.error('[Invite Email Error]', { provider: emailProvider.name, message: result.error });
    return {
      success: false,
      error: result.error || 'Falha ao enviar o e-mail de convite.',
    };
  }

  console.log('[Invite Email Sent]', { provider: emailProvider.name, messageId: result.messageId });
  return {
    success: true,
    messageId: result.messageId,
  };
}

export function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}
