// Ambiente em que o Prisma está rodando. Definido em tempo de build por
// VITE_APP_ENV (ver vite.config.ts):
//  - production (padrão): Prisma oficial, projeto Firebase tasks-exitus.
//  - homolog: URL de teste com projeto Firebase próprio (dados de teste).
//  - emulator: desenvolvimento/testes locais com o Firebase Emulator Suite.
export type AppEnv = 'production' | 'homolog' | 'emulator';

export function parseAppEnv(value: string | undefined | null): AppEnv {
  const v = (value || '').trim().toLowerCase();
  return v === 'homolog' || v === 'emulator' ? v : 'production';
}

function readViteEnv(key: string): string | undefined {
  try {
    return (import.meta as any).env?.[key];
  } catch {
    return undefined;
  }
}

export const APP_ENV: AppEnv = parseAppEnv(readViteEnv('VITE_APP_ENV'));

// Conecta o SDK do Firebase aos emuladores locais (Auth e Firestore).
export const USE_FIREBASE_EMULATORS: boolean = readViteEnv('VITE_USE_FIREBASE_EMULATORS') === 'true';
export const FIREBASE_EMULATOR_HOST: string = readViteEnv('VITE_FIREBASE_EMULATOR_HOST') || '127.0.0.1';
