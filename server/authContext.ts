import express from 'express';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { isAllowedEmail } from '../src/utils/emailDomain';

// Authenticated User Interface and Token Verification
export interface AuthenticatedUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  displayName?: string;
  photoURL?: string;
}

export function getFirestoreAdmin(): FirebaseFirestore.Firestore | null {
  try {
    return getFirestore();
  } catch (err) {
    console.warn('[Firestore Admin] Not available:', err);
    return null;
  }
}

/**
 * Valida o Firebase ID Token do cabeçalho Authorization e aplica a restrição
 * de domínio: tokens válidos de contas fora de @px.com.br (inclusive contas
 * Google antigas) são tratados como não autenticados (null => 401).
 */
export async function verifyAuthToken(req: express.Request): Promise<AuthenticatedUser | null> {
  const user = await verifyFirebaseIdToken(req);
  if (user && !isAllowedEmail(user.email)) {
    console.warn(`[verifyAuthToken] Acesso negado: conta fora do domínio permitido (uid=${user.uid}).`);
    return null;
  }
  return user;
}

async function verifyFirebaseIdToken(req: express.Request): Promise<AuthenticatedUser | null> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  const idToken = authHeader.split('Bearer ')[1].trim();
  if (!idToken) return null;

  // 1. Try Firebase Admin verifyIdToken (strict Firebase Admin Auth)
  try {
    const decoded = await getAuth().verifyIdToken(idToken);
    return {
      uid: decoded.uid,
      email: (decoded.email || '').toLowerCase(),
      emailVerified: Boolean(decoded.email_verified),
      displayName: decoded.name,
      photoURL: decoded.picture,
    };
  } catch (adminErr) {
    // 2. Fallback to Google Identity Toolkit accounts:lookup REST API if running without service account in container
    const apiKey = process.env.VITE_FIREBASE_API_KEY || '';
    if (apiKey) {
      try {
        const response = await fetch(
          `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${apiKey}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ idToken }),
          }
        );
        if (response.ok) {
          const data = (await response.json()) as any;
          if (data.users && data.users.length > 0) {
            const u = data.users[0];
            return {
              uid: u.localId,
              email: (u.email || '').toLowerCase(),
              emailVerified: Boolean(u.emailVerified),
              displayName: u.displayName,
              photoURL: u.photoUrl,
            };
          }
        }
      } catch (fetchErr) {
        console.error('[Auth Fallback Error]', fetchErr);
      }
    }
    console.error('[verifyAuthToken Error]', adminErr);
    return null;
  }
}

// Cache curto do resultado por uid para não consultar o Firebase Auth a cada
// requisição /mcp. Uma mudança de e-mail/remoção vale em até 5 minutos.
const DOMAIN_CHECK_TTL_MS = 5 * 60 * 1000;
const domainCheckCache = new Map<string, { allowed: boolean; expiresAt: number }>();

type GetUserEmailFn = (uid: string) => Promise<string | undefined>;
const defaultGetUserEmail: GetUserEmailFn = async (uid) => (await getAuth().getUser(uid)).email;

/**
 * Para tokens que carregam apenas o uid (access tokens OAuth do /mcp):
 * confirma no Firebase Auth que a conta ainda pertence ao domínio permitido.
 * Falha fechada — se não for possível consultar a conta, nega o acesso.
 */
export async function isUidFromAllowedDomain(
  uid: string,
  getUserEmail: GetUserEmailFn = defaultGetUserEmail
): Promise<boolean> {
  const cached = domainCheckCache.get(uid);
  if (cached && cached.expiresAt > Date.now()) return cached.allowed;
  try {
    const allowed = isAllowedEmail(await getUserEmail(uid));
    domainCheckCache.set(uid, { allowed, expiresAt: Date.now() + DOMAIN_CHECK_TTL_MS });
    return allowed;
  } catch (err) {
    console.error('[isUidFromAllowedDomain] Não foi possível verificar a conta:', err);
    return false;
  }
}
