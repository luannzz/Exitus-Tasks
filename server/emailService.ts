import { Resend } from 'resend';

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

// Lazy initialization of Resend client
let resendClient: Resend | null = null;

function getResendClient(): Resend | null {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey || apiKey.trim() === '') {
    return null;
  }
  if (!resendClient) {
    resendClient = new Resend(apiKey.trim());
  }
  return resendClient;
}

/**
 * Returns the configured sender email.
 * Defaults to RESEND_FROM_EMAIL or 'onboarding@resend.dev' (Resend sandbox default for testing).
 */
export function getSenderEmail(): string {
  const customSender = process.env.RESEND_FROM_EMAIL;
  if (customSender && customSender.trim()) {
    return customSender.trim();
  }
  // Resend default test sender
  return 'Exitus Tasks <onboarding@resend.dev>';
}

/**
 * Checks if email sending is fully configured
 */
export function isEmailConfigured(): { configured: boolean; reason?: string } {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey || apiKey.trim() === '') {
    return {
      configured: false,
      reason: 'RESEND_API_KEY não está configurada no ambiente.',
    };
  }
  return { configured: true };
}

/**
 * Sends a workspace invitation email via Resend safely without logging secrets or full tokens.
 */
export async function sendInvitationEmail(
  params: SendInvitationEmailParams
): Promise<EmailSendResult> {
  const configCheck = isEmailConfigured();
  if (!configCheck.configured) {
    return {
      success: false,
      missingConfig: true,
      error: configCheck.reason,
    };
  }

  const resend = getResendClient();
  if (!resend) {
    return {
      success: false,
      missingConfig: true,
      error: 'Não foi possível inicializar o cliente do Resend.',
    };
  }

  const fromAddress = getSenderEmail();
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
                    <span style="font-size: 20px; font-weight: 700; color: #0f172a; letter-spacing: -0.5px;">Exitus Tasks</span>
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
                    <a href="${params.inviteUrl}" target="_blank" rel="noopener noreferrer" style="display: inline-block; background-color: #2563eb; color: #ffffff; font-size: 15px; font-weight: 600; text-decoration: none; padding: 12px 28px; border-radius: 8px; box-shadow: 0 2px 4px rgba(37, 99, 235, 0.2);">
                      Aceitar Convite
                    </a>
                  </td>
                </tr>
              </table>

              <p style="margin: 0 0 12px 0; font-size: 13px; line-height: 1.5; color: #64748b;">
                Ou copie e cole este link diretamente no seu navegador:<br>
                <a href="${params.inviteUrl}" target="_blank" rel="noopener noreferrer" style="color: #2563eb; word-break: break-all; font-size: 12px;">
                  ${params.inviteUrl}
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
                Exitus Tasks • Gestão Segura de Workspaces e Projetos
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
Você foi convidado para colaborar no Exitus Tasks!

${params.inviterName} convidou você para participar do workspace "${params.workspaceName}" como ${params.role}.

Para aceitar o convite, acesse o link abaixo:
${params.inviteUrl}

Validade do convite: até ${formattedExpiry} (7 dias).

Se você não esperava este convite, pode ignorar esta mensagem com segurança.
`;

  try {
    const response = await resend.emails.send({
      from: fromAddress,
      to: [params.toEmail],
      subject: `Convite para colaborar no workspace ${params.workspaceName} - Exitus Tasks`,
      html: htmlContent,
      text: textContent,
    });

    if (response.error) {
      console.error('[Resend Error Response]', {
        message: response.error.message,
        name: response.error.name,
      });
      return {
        success: false,
        error: response.error.message || 'Falha ao enviar e-mail via Resend.',
      };
    }

    console.log('[Resend Success]', {
      messageId: response.data?.id,
      recipient: params.toEmail,
      from: fromAddress,
    });

    return {
      success: true,
      messageId: response.data?.id,
    };
  } catch (err: any) {
    console.error('[Resend Exception]', {
      name: err.name,
      message: err.message,
    });
    return {
      success: false,
      error: err.message || 'Erro inesperado na comunicação com o provedor de e-mail.',
    };
  }
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}
