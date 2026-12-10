import { parseAppEnv, type AppEnv } from '../src/config/appEnv';

// Projeto Firebase do Prisma oficial (produção).
export const PRODUCTION_FIREBASE_PROJECT_ID = 'tasks-exitus';

export interface FirebaseTarget {
  appEnv: AppEnv;
  projectId: string;
  usesEmulators: boolean;
}

/**
 * Resolve o ambiente (APP_ENV) e o projeto Firebase do servidor e recusa
 * combinações perigosas, para que homologação e emulador NUNCA leiam ou
 * gravem no Firebase de produção:
 *  - homolog/emulator exigem projeto definido explicitamente e diferente do de produção;
 *  - emulator exige FIRESTORE_EMULATOR_HOST e FIREBASE_AUTH_EMULATOR_HOST e um
 *    projeto "demo-*" (projetos demo não acessam recursos reais na nuvem);
 *  - production não pode estar apontada para emuladores.
 * Lança Error com a explicação; quem chama decide encerrar o processo.
 */
export function resolveFirebaseTarget(env: NodeJS.ProcessEnv = process.env): FirebaseTarget {
  const appEnv = parseAppEnv(env.APP_ENV);
  const explicitProject = (env.VITE_FIREBASE_PROJECT_ID || env.FIREBASE_PROJECT_ID || '').trim();
  const hasFirestoreEmulator = Boolean(env.FIRESTORE_EMULATOR_HOST?.trim());
  const hasAuthEmulator = Boolean(env.FIREBASE_AUTH_EMULATOR_HOST?.trim());
  const usesEmulators = hasFirestoreEmulator || hasAuthEmulator || env.VITE_USE_FIREBASE_EMULATORS === 'true';

  if (appEnv === 'production') {
    if (usesEmulators) {
      throw new Error(
        'APP_ENV=production com variáveis de emulador definidas (FIRESTORE_EMULATOR_HOST, ' +
          'FIREBASE_AUTH_EMULATOR_HOST ou VITE_USE_FIREBASE_EMULATORS). Remova-as ou use APP_ENV=emulator.'
      );
    }
    return { appEnv, projectId: explicitProject || PRODUCTION_FIREBASE_PROJECT_ID, usesEmulators: false };
  }

  if (!explicitProject) {
    throw new Error(
      `APP_ENV=${appEnv} exige VITE_FIREBASE_PROJECT_ID definido explicitamente ` +
        '(o padrão de produção não é usado fora de produção).'
    );
  }
  if (explicitProject === PRODUCTION_FIREBASE_PROJECT_ID) {
    throw new Error(
      `APP_ENV=${appEnv} não pode usar o projeto Firebase de produção (${PRODUCTION_FIREBASE_PROJECT_ID}).`
    );
  }

  if (appEnv === 'emulator') {
    if (!hasFirestoreEmulator || !hasAuthEmulator) {
      throw new Error(
        'APP_ENV=emulator exige FIRESTORE_EMULATOR_HOST e FIREBASE_AUTH_EMULATOR_HOST ' +
          '(ex.: 127.0.0.1:8080 e 127.0.0.1:9099). Use npm run dev:emulator.'
      );
    }
    if (!explicitProject.startsWith('demo-')) {
      throw new Error(
        `APP_ENV=emulator exige um projeto "demo-*" (recebido: ${explicitProject}); ` +
          'projetos demo nunca acessam recursos reais na nuvem.'
      );
    }
    return { appEnv, projectId: explicitProject, usesEmulators: true };
  }

  // homolog: projeto real na nuvem, separado da produção.
  if (usesEmulators) {
    throw new Error('APP_ENV=homolog com variáveis de emulador definidas. Use APP_ENV=emulator para os emuladores.');
  }
  return { appEnv, projectId: explicitProject, usesEmulators: false };
}
