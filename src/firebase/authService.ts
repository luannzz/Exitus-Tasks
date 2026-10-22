import {
  signInWithEmailAndPassword,
  signOut,
  verifyPasswordResetCode,
  confirmPasswordReset,
  onAuthStateChanged,
} from 'firebase/auth';
import type { User } from 'firebase/auth';
import { auth, isFirebaseConfigured } from './config.ts';
import { dbService } from './dbService.ts';
import { UserProfile } from '../types/index.ts';
import { isAllowedEmail, EMAIL_DOMAIN_RESTRICTION_MESSAGE } from '../utils/emailDomain.ts';

const LOCAL_USER_KEY = 'taskflow_current_user';
const LOCAL_USERS_DB_KEY = 'taskflow_registered_users';

type AuthListener = (user: UserProfile | null) => void;
const listeners: Set<AuthListener> = new Set();

export function formatAuthErrorMessage(error: any): string {
  if (!error) return 'Ocorreu um erro ao processar a autenticação.';
  const code = error.code || '';
  switch (code) {
    case 'auth/user-not-found':
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      return 'E-mail ou senha incorretos.';
    case 'auth/weak-password':
    case 'auth/password-does-not-meet-requirements':
      return 'A senha não atende aos requisitos mínimos. Utilize pelo menos 6 caracteres.';
    case 'auth/expired-action-code':
      return 'Este link de redefinição expirou. Solicite um novo link na tela de login.';
    case 'auth/invalid-action-code':
      return 'Este link de redefinição é inválido ou já foi utilizado. Solicite um novo link na tela de login.';
    case 'auth/invalid-email':
      return 'O endereço de e-mail informado é inválido.';
    case 'auth/operation-not-allowed':
      return 'O login por e-mail e senha não está habilitado. Contate o administrador do Prisma.';
    case 'auth/user-disabled':
      return 'Esta conta de usuário foi desativada.';
    case 'auth/network-request-failed':
      return 'Falha de conexão com a rede. Verifique sua internet.';
    case 'auth/too-many-requests':
      return 'Muitas tentativas consecutivas. Aguarde alguns instantes antes de tentar novamente.';
    default:
      return error.message || 'Ocorreu um erro ao processar a autenticação.';
  }
}

function getStoredLocalUsers(): Record<string, { profile: UserProfile; passwordHash: string }> {
  try {
    const raw = localStorage.getItem(LOCAL_USERS_DB_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function saveLocalUser(profile: UserProfile, passwordHash: string) {
  const users = getStoredLocalUsers();
  users[profile.email.toLowerCase()] = { profile, passwordHash };
  localStorage.setItem(LOCAL_USERS_DB_KEY, JSON.stringify(users));
}

function getStoredSessionUser(): UserProfile | null {
  try {
    const raw = localStorage.getItem(LOCAL_USER_KEY);
    const parsed: UserProfile | null = raw ? JSON.parse(raw) : null;
    // Sessões salvas antes da restrição de domínio não são reaproveitadas.
    return parsed && isAllowedEmail(parsed.email) ? parsed : null;
  } catch {
    return null;
  }
}

function setStoredSessionUser(user: UserProfile | null) {
  if (user) {
    try {
      localStorage.setItem(LOCAL_USER_KEY, JSON.stringify(user));
    } catch {
      // ignore
    }
  } else {
    try {
      localStorage.removeItem(LOCAL_USER_KEY);
    } catch {
      // ignore
    }
  }
}

function toUserProfile(user: User, fallbackEmail = ''): UserProfile {
  return {
    uid: user.uid,
    email: user.email || fallbackEmail,
    displayName: user.displayName || user.email?.split('@')[0] || 'Usuário',
    photoURL: user.photoURL || undefined,
    createdAt: user.metadata.creationTime || new Date().toISOString(),
  };
}

/** Lança o erro de domínio quando o e-mail não é @px.com.br. */
function assertAllowedEmail(email: string) {
  if (!isAllowedEmail(email)) {
    throw new Error(EMAIL_DOMAIN_RESTRICTION_MESSAGE);
  }
}

/**
 * Encerra a sessão Firebase de uma conta fora do domínio permitido (ex.: conta
 * Google antiga ou e-mail de outro domínio) sem tocar nos dados dela.
 */
async function rejectFirebaseSession() {
  setStoredSessionUser(null);
  if (auth) {
    await signOut(auth).catch(() => undefined);
  }
}

export const authService = {
  onAuthStateChange(callback: AuthListener): () => void {
    listeners.add(callback);

    if (isFirebaseConfigured() && auth) {
      const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
        if (firebaseUser && !isAllowedEmail(firebaseUser.email)) {
          // Sessão persistida de uma conta fora do domínio: desconecta e trata
          // como não autenticado, sem sincronizar perfil nem workspaces.
          await rejectFirebaseSession();
          callback(null);
          return;
        }
        if (firebaseUser) {
          const profile = toUserProfile(firebaseUser);
          setStoredSessionUser(profile);
          // Sync profile and ensure workspace membership in background; o nome
          // salvo no Firestore substitui o do Auth assim que for lido.
          dbService
            .ensureUserWorkspaceAccess(profile)
            .then((storedName) => {
              if (storedName && storedName !== profile.displayName) {
                const updated = { ...profile, displayName: storedName };
                setStoredSessionUser(updated);
                callback(updated);
              }
            })
            .catch((e) => {
              console.warn('Sync profile on auth state change warning:', e);
            });
          callback(profile);
        } else {
          setStoredSessionUser(null);
          callback(null);
        }
      });
      return () => {
        unsubscribe();
        listeners.delete(callback);
      };
    }

    // Local / Offline mode
    const existing = getStoredSessionUser();
    if (!existing) setStoredSessionUser(null);
    callback(existing);

    return () => {
      listeners.delete(callback);
    };
  },

  async signInWithEmail(email: string, pass: string): Promise<UserProfile> {
    // Validado antes de qualquer chamada ao Firebase.
    assertAllowedEmail(email);

    if (isFirebaseConfigured() && auth) {
      let profile: UserProfile;
      try {
        const cred = await signInWithEmailAndPassword(auth, email.trim(), pass);
        profile = toUserProfile(cred.user, email);
      } catch (error: any) {
        throw new Error(formatAuthErrorMessage(error));
      }
      // Confere o e-mail que o Firebase de fato autenticou.
      if (!isAllowedEmail(profile.email)) {
        await rejectFirebaseSession();
        throw new Error(EMAIL_DOMAIN_RESTRICTION_MESSAGE);
      }
      const storedName = await dbService.ensureUserWorkspaceAccess(profile);
      if (storedName) profile = { ...profile, displayName: storedName };
      setStoredSessionUser(profile);
      return profile;
    }

    // Local persistence check (modo offline, sem Firebase configurado)
    const lowerEmail = email.toLowerCase().trim();
    const users = getStoredLocalUsers();
    const found = users[lowerEmail];

    if (!found) {
      // Auto-create on first demo/test login if password matches basic requirement
      if (pass.length >= 6) {
        const generatedUser: UserProfile = {
          uid: 'user_' + Date.now(),
          email: lowerEmail,
          displayName: lowerEmail.split('@')[0],
          photoURL: `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(lowerEmail)}`,
          createdAt: new Date().toISOString(),
        };
        saveLocalUser(generatedUser, pass);
        setStoredSessionUser(generatedUser);
        return generatedUser;
      }
      throw new Error('Usuário não encontrado ou senha inválida.');
    }

    if (found.passwordHash !== pass) {
      throw new Error('Senha incorreta.');
    }

    setStoredSessionUser(found.profile);
    return found.profile;
  },

  async resetPassword(email: string): Promise<void> {
    assertAllowedEmail(email);

    if (isFirebaseConfigured() && auth) {
      // O backend gera o link para /redefinir-senha e envia o e-mail; a
      // resposta é a mesma exista ou não a conta.
      let response: Response;
      try {
        response = await fetch('/api/auth/password-reset', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: email.trim() }),
        });
      } catch {
        throw new Error('Não foi possível conectar ao servidor. Verifique sua conexão e tente novamente.');
      }
      if (response.ok) return;
      const body = (await response.json().catch(() => ({}))) as { error?: string };
      if (response.status === 400 || response.status === 429) {
        throw new Error(body.error || 'Não foi possível solicitar a redefinição agora. Tente novamente.');
      }
      throw new Error('Não foi possível solicitar a redefinição agora. Tente novamente em instantes.');
    }
    const lowerEmail = email.toLowerCase().trim();
    const users = getStoredLocalUsers();
    if (!users[lowerEmail]) {
      throw new Error('E-mail não cadastrado no sistema.');
    }
  },

  /**
   * Valida o código (oobCode) do link de redefinição enviado por e-mail e
   * retorna o e-mail da conta. Usado pela página /redefinir-senha.
   */
  async verifyPasswordResetCode(oobCode: string): Promise<string> {
    if (!isFirebaseConfigured() || !auth) {
      throw new Error('A redefinição de senha não está disponível neste ambiente.');
    }
    let email: string;
    try {
      email = await verifyPasswordResetCode(auth, oobCode);
    } catch (error: any) {
      throw new Error(formatAuthErrorMessage(error));
    }
    assertAllowedEmail(email);
    return email;
  },

  /** Define a nova senha da conta dona do oobCode (mesmo UID, sem criar conta). */
  async confirmPasswordReset(oobCode: string, newPassword: string): Promise<void> {
    if (!isFirebaseConfigured() || !auth) {
      throw new Error('A redefinição de senha não está disponível neste ambiente.');
    }
    try {
      await confirmPasswordReset(auth, oobCode, newPassword);
    } catch (error: any) {
      throw new Error(formatAuthErrorMessage(error));
    }
  },

  async signOut(): Promise<void> {
    if (isFirebaseConfigured() && auth) {
      await signOut(auth);
    }
    setStoredSessionUser(null);
  },

  getCurrentUser(): UserProfile | null {
    if (isFirebaseConfigured() && auth?.currentUser) {
      const u = auth.currentUser;
      return isAllowedEmail(u.email) ? toUserProfile(u) : null;
    }
    return getStoredSessionUser();
  },
};
