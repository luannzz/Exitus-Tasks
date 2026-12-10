import { sendEmailVerification } from 'firebase/auth';
import { auth, isFirebaseConfigured } from '../firebase/config.ts';
import { WorkspaceInvitation, WorkspaceRole } from '../types/index.ts';

export interface CreateInvitationResponse {
  success: boolean;
  message?: string;
  invitation?: {
    id: string;
    workspaceId: string;
    workspaceName: string;
    email: string;
    role: WorkspaceRole;
    status: string;
    expiresAt: string;
    createdAt: string;
  };
  inviteUrl?: string;
  emailSent?: boolean;
  emailMessageId?: string;
  // Preenchidos quando o convite foi gerado mas o e-mail não pôde ser enviado (HTTP 502).
  emailError?: string;
  emailConfigMissing?: boolean;
  error?: string;
}

export interface ActionInvitationResponse {
  success: boolean;
  message?: string;
  error?: string;
  inviteUrl?: string;
  expiresAt?: string;
  emailSent?: boolean;
  emailError?: string;
  emailConfigMissing?: boolean;
}

/**
 * HTTP 502 com inviteUrl = o convite foi gerado/renovado (o link já é o único
 * válido), mas o envio do e-mail falhou. Não é um erro do convite: devolve o
 * link para que a tela o mostre e permita copiá-lo.
 */
function emailFailureWithLink(status: number, data: any): (CreateInvitationResponse & ActionInvitationResponse) | null {
  if (status !== 502 || typeof data?.inviteUrl !== 'string' || !data.inviteUrl) return null;
  return {
    success: true,
    inviteUrl: data.inviteUrl,
    expiresAt: data.expiresAt,
    emailSent: false,
    emailError: data.error,
    emailConfigMissing: Boolean(data.emailConfigMissing),
  };
}

export interface ValidateInvitationResponse {
  valid: boolean;
  workspaceName?: string;
  inviterName?: string;
  email?: string;
  role?: WorkspaceRole;
  expiresAt?: string;
  error?: string;
}

export interface AcceptInvitationResponse {
  success: boolean;
  message?: string;
  workspaceId?: string;
  workspaceName?: string;
  role?: WorkspaceRole;
  alreadyMember?: boolean;
  error?: string;
}

/**
 * Retrieves the current Firebase Auth ID Token for sending Bearer header.
 */
export async function getCurrentAuthToken(): Promise<string | null> {
  if (isFirebaseConfigured() && auth?.currentUser) {
    try {
      return await auth.currentUser.getIdToken();
    } catch (err) {
      console.warn('Falha ao obter getIdToken do Firebase Auth:', err);
    }
  }
  return null;
}

export const invitationApiService = {
  /**
   * Calls POST /api/invitations to create a workspace invitation, generate a secure link and optionally send via email
   */
  async createInvitation(
    workspaceId: string,
    email: string,
    role: 'Admin' | 'Member' | 'Viewer',
    sendEmail: boolean = false
  ): Promise<CreateInvitationResponse> {
    const token = await getCurrentAuthToken();
    if (!token) {
      throw new Error('Sessão expirada ou não autenticada. Faça login novamente.');
    }

    const response = await fetch('/api/invitations', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        workspaceId,
        email: email.trim().toLowerCase(),
        role,
        sendEmail,
      }),
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      const partial = emailFailureWithLink(response.status, data);
      if (partial) return partial;
      throw new Error(data.error || `Erro ao gerar convite (${response.status})`);
    }

    return data;
  },

  /**
   * Calls POST /api/invitations/:id/resend to invalidate previous token and send a new link
   */
  async resendInvitation(invitationId: string): Promise<ActionInvitationResponse> {
    const token = await getCurrentAuthToken();
    if (!token) {
      throw new Error('Sessão expirada ou não autenticada. Faça login novamente.');
    }

    const response = await fetch(`/api/invitations/${invitationId}/resend`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      const partial = emailFailureWithLink(response.status, data);
      if (partial) return partial;
      throw new Error(data.error || `Erro ao reenviar convite (${response.status})`);
    }

    return data;
  },

  /**
   * Calls POST /api/invitations/:id/cancel to cancel a pending invitation
   */
  async cancelInvitation(invitationId: string): Promise<ActionInvitationResponse> {
    const token = await getCurrentAuthToken();
    if (!token) {
      throw new Error('Sessão expirada ou não autenticada. Faça login novamente.');
    }

    const response = await fetch(`/api/invitations/${invitationId}/cancel`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      throw new Error(data.error || `Erro ao cancelar convite (${response.status})`);
    }

    return data;
  },

  /**
   * Calls GET /api/invitations/validate?token=... to inspect public invitation metadata
   */
  async validateInvitation(token: string): Promise<ValidateInvitationResponse> {
    if (!token || !token.trim()) {
      return { valid: false, error: 'Token de convite não fornecido.' };
    }
    try {
      const response = await fetch(`/api/invitations/validate?token=${encodeURIComponent(token.trim())}`);
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        return {
          valid: false,
          error: data.error || `Falha ao validar convite (${response.status})`,
          workspaceName: data.workspaceName,
        };
      }
      return data;
    } catch {
      return {
        valid: false,
        error: 'Erro de conexão ao validar o convite. Verifique sua rede.',
      };
    }
  },

  /**
   * Calls POST /api/invitations/accept with Bearer authorization to accept a workspace invitation
   */
  async acceptInvitation(token: string): Promise<AcceptInvitationResponse> {
    const idToken = await getCurrentAuthToken();
    if (!idToken) {
      throw new Error('Sessão não autenticada. Faça login para aceitar o convite.');
    }
    if (!token || !token.trim()) {
      throw new Error('Token de convite inválido.');
    }

    const response = await fetch('/api/invitations/accept', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        token: token.trim(),
      }),
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      const err = new Error(data.error || `Erro ao aceitar convite (${response.status})`) as Error & { code?: string };
      err.code = data.code;
      throw err;
    }

    return data;
  },

  /**
   * A conta logada ainda não confirmou o e-mail? (contas criadas pelo admin no
   * console do Firebase nascem não verificadas). Falso no modo local.
   */
  isCurrentEmailUnverified(): boolean {
    return Boolean(isFirebaseConfigured() && auth?.currentUser && !auth.currentUser.emailVerified);
  },

  /**
   * Envia o e-mail de verificação do Firebase para a conta logada. O link
   * volta para a página atual (o convite) quando o domínio é autorizado no
   * Firebase; senão, o e-mail é enviado sem o botão de retorno.
   */
  async sendVerificationEmail(): Promise<void> {
    const current = auth?.currentUser;
    if (!current) throw new Error('Faça login para verificar seu e-mail.');
    auth!.languageCode = 'pt-BR';
    try {
      await sendEmailVerification(current, { url: window.location.href });
    } catch (err: any) {
      const code = err?.code || '';
      if (code === 'auth/unauthorized-continue-uri' || code === 'auth/invalid-continue-uri') {
        await sendEmailVerification(current);
        return;
      }
      if (code === 'auth/too-many-requests') {
        throw new Error('Muitos envios seguidos. Aguarde alguns minutos e tente de novo.');
      }
      throw new Error('Não foi possível enviar o e-mail de verificação. Tente novamente.');
    }
  },

  /**
   * Relê a conta no Firebase e renova o token de login, para que o servidor
   * enxergue a verificação feita pelo link. Retorna true se já verificado.
   */
  async refreshEmailVerification(): Promise<boolean> {
    const current = auth?.currentUser;
    if (!current) return false;
    await current.reload();
    if (!auth!.currentUser?.emailVerified) return false;
    await auth!.currentUser.getIdToken(true);
    return true;
  },
};
