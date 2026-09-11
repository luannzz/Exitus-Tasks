import express from 'express';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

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

export async function verifyAuthToken(req: express.Request): Promise<AuthenticatedUser | null> {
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
