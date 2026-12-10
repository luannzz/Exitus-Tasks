import { initializeApp, getApps, getApp } from 'firebase/app';
import type { FirebaseApp } from 'firebase/app';
import { connectAuthEmulator, getAuth } from 'firebase/auth';
import type { Auth } from 'firebase/auth';
import { connectFirestoreEmulator, getFirestore } from 'firebase/firestore';
import type { Firestore } from 'firebase/firestore';
import { FIREBASE_EMULATOR_HOST, USE_FIREBASE_EMULATORS } from '../config/appEnv.ts';

export interface FirebaseConfig {
  apiKey?: string;
  authDomain?: string;
  projectId?: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId?: string;
}

const STORAGE_KEY = 'taskflow_custom_firebase_config';

export function getStoredFirebaseConfig(): FirebaseConfig | null {
  const getEnv = (key: string): string | undefined => {
    try {
      if (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env[key]) {
        return import.meta.env[key];
      }
    } catch {
      // ignore
    }
    try {
      if (typeof process !== 'undefined' && process.env && process.env[key]) {
        return process.env[key];
      }
    } catch {
      // ignore
    }
    return undefined;
  };

  // 1. Environment variables from Secrets take precedence
  const envConfig: FirebaseConfig = {
    apiKey: getEnv('VITE_FIREBASE_API_KEY'),
    authDomain: getEnv('VITE_FIREBASE_AUTH_DOMAIN'),
    projectId: getEnv('VITE_FIREBASE_PROJECT_ID'),
    storageBucket: getEnv('VITE_FIREBASE_STORAGE_BUCKET'),
    messagingSenderId: getEnv('VITE_FIREBASE_MESSAGING_SENDER_ID'),
    appId: getEnv('VITE_FIREBASE_APP_ID'),
  };

  if (envConfig.apiKey && envConfig.projectId) {
    return envConfig;
  }

  // 2. Fallback to valid custom config in localStorage
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (parsed?.apiKey && parsed?.projectId) {
        return parsed;
      }
    }
  } catch (e) {
    console.warn('Error reading stored Firebase config', e);
  }

  return null;
}

export function saveCustomFirebaseConfig(config: FirebaseConfig) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
    window.location.reload();
  } catch (e) {
    console.error('Error saving Firebase config', e);
  }
}

export function clearCustomFirebaseConfig() {
  try {
    localStorage.removeItem(STORAGE_KEY);
    window.location.reload();
  } catch (e) {
    console.error('Error clearing Firebase config', e);
  }
}

let app: FirebaseApp | null = null;
let auth: Auth | null = null;
let db: Firestore | null = null;

const activeConfig = getStoredFirebaseConfig();

if (activeConfig && activeConfig.apiKey && activeConfig.projectId) {
  try {
    app = getApps().length > 0 ? getApp() : initializeApp(activeConfig);
    auth = getAuth(app);
    db = getFirestore(app);
    if (USE_FIREBASE_EMULATORS) {
      // Firebase Emulator Suite (npm run emulators): Auth e Firestore locais,
      // com as regras reais de firestore.rules. Nada chega a um projeto na nuvem.
      connectAuthEmulator(auth, `http://${FIREBASE_EMULATOR_HOST}:9099`, { disableWarnings: true });
      connectFirestoreEmulator(db, FIREBASE_EMULATOR_HOST, 8080);
      console.log('Firebase conectado aos EMULADORES locais (projeto:', activeConfig.projectId + ')');
    } else {
      console.log('Firebase initialized with project:', activeConfig.projectId);
    }
  } catch (err) {
    console.warn('Firebase initialization notice (falling back to durable local storage):', err);
  }
}

export { app, auth, db };

export function isFirebaseConfigured(): boolean {
  return Boolean(auth && db);
}

export function getActiveFirebaseConfig(): FirebaseConfig | null {
  return activeConfig;
}

export function getFirebaseProjectId(): string {
  return activeConfig?.projectId || '';
}
