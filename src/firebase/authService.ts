import {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut,
  sendPasswordResetEmail,
  onAuthStateChanged,
  GoogleAuthProvider,
  signInWithPopup,
  updateProfile,
} from 'firebase/auth';
import { auth, isFirebaseConfigured } from './config.ts';
import { dbService } from './dbService.ts';
import { UserProfile } from '../types/index.ts';

const LOCAL_USER_KEY = 'taskflow_current_user';
const LOCAL_USERS_DB_KEY = 'taskflow_registered_users';

type AuthListener = (user: UserProfile | null) => void;
const listeners: Set<AuthListener> = new Set();

export function formatAuthErrorMessage(error: any): string {
  if (!error) return 'Ocorreu um erro ao processar a autenticação.';
  const code = error.code || '';
  switch (code) {
    case 'auth/popup-closed-by-user':
      return 'A janela de login do Google foi fechada antes de concluir a autenticação.';
    case 'auth/cancelled-popup-request':
      return 'A solicitação de login com o Google foi cancelada.';
    case 'auth/popup-blocked':
      return 'O navegador bloqueou a janela pop-up do Google. Por favor, permita pop-ups para este site.';
    case 'auth/account-exists-with-different-credential':
      return 'Já existe uma conta associada a este e-mail com outro método de login.';
    case 'auth/operation-not-allowed':
      return 'O provedor Google ainda não foi habilitado no console do Firebase.';
    case 'auth/unauthorized-domain':
      return 'O domínio atual não está na lista de domínios autorizados do Firebase Console (Authentication > Configurações > Domínios autorizados).';
    case 'auth/user-not-found':
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      return 'E-mail ou senha incorretos.';
    case 'auth/email-already-in-use':
      return 'Este e-mail já está em uso por outra conta.';
    case 'auth/weak-password':
      return 'A senha é muito fraca. Utilize pelo menos 6 caracteres.';
    case 'auth/invalid-email':
      return 'O endereço de e-mail informado é inválido.';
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
    return raw ? JSON.parse(raw) : null;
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

export const authService = {
  onAuthStateChange(callback: AuthListener): () => void {
    listeners.add(callback);

    if (isFirebaseConfigured() && auth) {
      const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
        if (firebaseUser) {
          const profile: UserProfile = {
            uid: firebaseUser.uid,
            email: firebaseUser.email || '',
            displayName: firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'Usuário',
            photoURL: firebaseUser.photoURL || undefined,
            createdAt: firebaseUser.metadata.creationTime || new Date().toISOString(),
          };
          setStoredSessionUser(profile);
          // Sync profile and ensure workspace membership in background
          dbService.ensureUserWorkspaceAccess(profile).catch((e) => {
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
    callback(existing);

    return () => {
      listeners.delete(callback);
    };
  },

  async signUpWithEmail(name: string, email: string, pass: string): Promise<UserProfile> {
    if (isFirebaseConfigured() && auth) {
      try {
        const cred = await createUserWithEmailAndPassword(auth, email, pass);
        await updateProfile(cred.user, { displayName: name });
        const profile: UserProfile = {
          uid: cred.user.uid,
          email: cred.user.email || email,
          displayName: name,
          photoURL: cred.user.photoURL || undefined,
          createdAt: new Date().toISOString(),
        };
        setStoredSessionUser(profile);
        await dbService.ensureUserWorkspaceAccess(profile);
        return profile;
      } catch (error: any) {
        throw new Error(formatAuthErrorMessage(error));
      }
    }

    // Local persistence fallback
    const lowerEmail = email.toLowerCase().trim();
    const users = getStoredLocalUsers();
    if (users[lowerEmail]) {
      throw new Error('Já existe uma conta com este e-mail.');
    }

    const newUser: UserProfile = {
      uid: 'user_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7),
      email: lowerEmail,
      displayName: name.trim() || 'Usuário',
      photoURL: `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(name)}`,
      createdAt: new Date().toISOString(),
    };

    saveLocalUser(newUser, pass);
    setStoredSessionUser(newUser);
    return newUser;
  },

  async signInWithEmail(email: string, pass: string): Promise<UserProfile> {
    if (isFirebaseConfigured() && auth) {
      try {
        const cred = await signInWithEmailAndPassword(auth, email, pass);
        const profile: UserProfile = {
          uid: cred.user.uid,
          email: cred.user.email || email,
          displayName: cred.user.displayName || cred.user.email?.split('@')[0] || 'Usuário',
          photoURL: cred.user.photoURL || undefined,
          createdAt: cred.user.metadata.creationTime || new Date().toISOString(),
        };
        setStoredSessionUser(profile);
        await dbService.ensureUserWorkspaceAccess(profile);
        return profile;
      } catch (error: any) {
        throw new Error(formatAuthErrorMessage(error));
      }
    }

    // Local persistence check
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
    if (isFirebaseConfigured() && auth) {
      try {
        await sendPasswordResetEmail(auth, email);
        return;
      } catch (error: any) {
        throw new Error(formatAuthErrorMessage(error));
      }
    }
    const lowerEmail = email.toLowerCase().trim();
    const users = getStoredLocalUsers();
    if (!users[lowerEmail]) {
      throw new Error('E-mail não cadastrado no sistema.');
    }
  },

  async signInWithGoogle(): Promise<UserProfile> {
    if (isFirebaseConfigured() && auth) {
      try {
        const provider = new GoogleAuthProvider();
        provider.setCustomParameters({ prompt: 'select_account' });
        const cred = await signInWithPopup(auth, provider);
        const user = cred.user;
        const profile: UserProfile = {
          uid: user.uid,
          email: user.email || '',
          displayName: user.displayName || user.email?.split('@')[0] || 'Usuário Google',
          photoURL: user.photoURL || undefined,
          createdAt: user.metadata.creationTime || new Date().toISOString(),
        };
        setStoredSessionUser(profile);
        await dbService.ensureUserWorkspaceAccess(profile);
        return profile;
      } catch (error: any) {
        if (error?.code === 'auth/unauthorized-domain') {
          console.warn('Firebase Google Auth: O domínio atual precisa ser autorizado no console do Firebase:', typeof window !== 'undefined' ? window.location.hostname : '');
        } else {
          console.warn('Firebase Google Auth avisou:', error?.code || error?.message);
        }
        const customErr = new Error(formatAuthErrorMessage(error));
        (customErr as any).code = error?.code;
        throw customErr;
      }
    }

    // Local fallback
    return this.signInWithDemoGoogle('gestor@empresa.com', 'Gestor de Projetos');
  },

  async signInWithDemoGoogle(email = 'luangaspar2016@gmail.com', displayName = 'Luan Gaspar'): Promise<UserProfile> {
    const safeEmail = email.toLowerCase().trim();
    const demoGoogleUser: UserProfile = {
      uid: 'google_user_' + safeEmail.replace(/[^a-zA-Z0-9]/g, '_'),
      email: safeEmail,
      displayName: displayName || safeEmail.split('@')[0],
      photoURL: `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(displayName || safeEmail)}`,
      createdAt: new Date().toISOString(),
    };
    setStoredSessionUser(demoGoogleUser);
    await dbService.ensureUserWorkspaceAccess(demoGoogleUser);
    return demoGoogleUser;
  },

  async signInAsDemo(): Promise<UserProfile> {
    const demoUser: UserProfile = {
      uid: 'demo_user_1',
      email: 'demo@taskflow.io',
      displayName: 'Alexandre Silva',
      photoURL: 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=150&auto=format&fit=crop&q=80',
      createdAt: new Date().toISOString(),
    };
    setStoredSessionUser(demoUser);
    return demoUser;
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
      return {
        uid: u.uid,
        email: u.email || '',
        displayName: u.displayName || u.email?.split('@')[0] || 'Usuário',
        photoURL: u.photoURL || undefined,
        createdAt: u.metadata.creationTime || new Date().toISOString(),
      };
    }
    return getStoredSessionUser();
  },
};

