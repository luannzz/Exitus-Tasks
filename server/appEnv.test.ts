import { describe, expect, test } from 'bun:test';
import { PRODUCTION_FIREBASE_PROJECT_ID, resolveFirebaseTarget } from './appEnv';

const emulatorEnv = {
  APP_ENV: 'emulator',
  VITE_FIREBASE_PROJECT_ID: 'demo-prisma',
  FIRESTORE_EMULATOR_HOST: '127.0.0.1:8080',
  FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099',
};

describe('resolveFirebaseTarget', () => {
  test('produção sem APP_ENV mantém o comportamento atual (padrão tasks-exitus)', () => {
    expect(resolveFirebaseTarget({})).toEqual({
      appEnv: 'production',
      projectId: PRODUCTION_FIREBASE_PROJECT_ID,
      usesEmulators: false,
    });
    expect(resolveFirebaseTarget({ VITE_FIREBASE_PROJECT_ID: 'tasks-exitus' }).projectId).toBe('tasks-exitus');
  });

  test('produção apontada para emuladores é recusada', () => {
    expect(() => resolveFirebaseTarget({ FIRESTORE_EMULATOR_HOST: '127.0.0.1:8080' })).toThrow(/production/);
  });

  test('homologação exige projeto explícito e diferente do de produção', () => {
    expect(() => resolveFirebaseTarget({ APP_ENV: 'homolog' })).toThrow(/explicitamente/);
    expect(() =>
      resolveFirebaseTarget({ APP_ENV: 'homolog', VITE_FIREBASE_PROJECT_ID: PRODUCTION_FIREBASE_PROJECT_ID })
    ).toThrow(/produção/);
    expect(resolveFirebaseTarget({ APP_ENV: 'homolog', VITE_FIREBASE_PROJECT_ID: 'prisma-homolog' })).toEqual({
      appEnv: 'homolog',
      projectId: 'prisma-homolog',
      usesEmulators: false,
    });
  });

  test('homologação com variáveis de emulador é recusada', () => {
    expect(() =>
      resolveFirebaseTarget({
        APP_ENV: 'homolog',
        VITE_FIREBASE_PROJECT_ID: 'prisma-homolog',
        FIRESTORE_EMULATOR_HOST: '127.0.0.1:8080',
      })
    ).toThrow(/emulador/);
  });

  test('emulador válido', () => {
    expect(resolveFirebaseTarget(emulatorEnv)).toEqual({
      appEnv: 'emulator',
      projectId: 'demo-prisma',
      usesEmulators: true,
    });
  });

  test('emulador sem os hosts locais é recusado (evita gravar na nuvem)', () => {
    expect(() => resolveFirebaseTarget({ ...emulatorEnv, FIRESTORE_EMULATOR_HOST: '' })).toThrow(/EMULATOR_HOST/);
    expect(() => resolveFirebaseTarget({ ...emulatorEnv, FIREBASE_AUTH_EMULATOR_HOST: undefined })).toThrow(
      /EMULATOR_HOST/
    );
  });

  test('emulador exige projeto demo-*', () => {
    expect(() => resolveFirebaseTarget({ ...emulatorEnv, VITE_FIREBASE_PROJECT_ID: 'prisma-homolog' })).toThrow(
      /demo-/
    );
    expect(() =>
      resolveFirebaseTarget({ ...emulatorEnv, VITE_FIREBASE_PROJECT_ID: PRODUCTION_FIREBASE_PROJECT_ID })
    ).toThrow(/produção/);
  });
});
