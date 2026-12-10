/**
 * Popula o EMULADOR ou a HOMOLOGAÇÃO com dados fictícios (server/seed/testData.ts).
 * Nunca roda contra a produção: o alvo vem de resolveFirebaseTarget (APP_ENV
 * precisa ser "emulator" ou "homolog") e este script NÃO carrega o .env.
 *
 *   Emulador (com `npm run emulators` rodando):
 *     npm run seed:emulator              # senha padrão: prisma-teste
 *     npm run seed:emulator -- --reset   # apaga o workspace de teste antes
 *
 *   Homologação (arquivo .env.homolog local, fora do git, com APP_ENV=homolog,
 *   VITE_FIREBASE_PROJECT_ID do projeto de homologação,
 *   FIREBASE_SERVICE_ACCOUNT_KEY desse projeto e SEED_PASSWORD):
 *     npm run seed:homolog [-- --reset]
 *
 * Idempotente: IDs fixos; contas já existentes são mantidas (senha inclusa).
 */
import { cert, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { resolveFirebaseTarget } from '../server/appEnv';
import { buildSeedData, SEED_USERS, SEED_WORKSPACE_ID } from '../server/seed/testData';

const EMULATOR_DEFAULT_PASSWORD = 'prisma-teste';
const WORKSPACE_COLLECTIONS = [
  'tasks',
  'subtasks',
  'comments',
  'statuses',
  'projects',
  'activityLogs',
  'notifications',
  'projectWorkflows',
  'workspaceMembers',
];

function fail(message: string): never {
  console.error(`\n[seed] ${message}\n`);
  process.exit(1);
}

async function main() {
  const reset = process.argv.includes('--reset');

  let target;
  try {
    target = resolveFirebaseTarget();
  } catch (err: any) {
    fail(err?.message || String(err));
  }
  if (target.appEnv === 'production') {
    fail('Recusado: defina APP_ENV=emulator ou APP_ENV=homolog. Este script nunca grava na produção.');
  }

  let password: string;
  if (target.appEnv === 'emulator') {
    initializeApp({ projectId: target.projectId });
    password = process.env.SEED_PASSWORD || EMULATOR_DEFAULT_PASSWORD;
  } else {
    const raw = process.env.FIREBASE_SERVICE_ACCOUNT_KEY?.trim();
    if (!raw) fail('Homologação exige FIREBASE_SERVICE_ACCOUNT_KEY do projeto de homologação.');
    const sa = JSON.parse(raw.startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8'));
    if (sa.project_id !== target.projectId) {
      fail(`A chave de serviço é do projeto "${sa.project_id}", mas o alvo é "${target.projectId}".`);
    }
    initializeApp({ credential: cert(sa), projectId: target.projectId });
    // Homologação é acessível pela internet: nada de senha conhecida no repositório.
    password = process.env.SEED_PASSWORD || '';
    if (password.length < 8) fail('Homologação exige SEED_PASSWORD com pelo menos 8 caracteres.');
  }

  const auth = getAuth();
  const db = getFirestore();
  console.log(`[seed] Alvo: ${target.appEnv} · projeto ${target.projectId}`);

  if (reset) {
    let removed = 0;
    for (const col of WORKSPACE_COLLECTIONS) {
      const snap = await db.collection(col).where('workspaceId', '==', SEED_WORKSPACE_ID).get();
      for (let i = 0; i < snap.docs.length; i += 400) {
        const batch = db.batch();
        snap.docs.slice(i, i + 400).forEach((d) => batch.delete(d.ref));
        await batch.commit();
      }
      removed += snap.size;
    }
    console.log(`[seed] --reset: ${removed} documentos do workspace "${SEED_WORKSPACE_ID}" removidos.`);
  }

  // Contas no Firebase Auth (criadas só se ainda não existirem).
  const uids: Record<string, string> = {};
  for (const u of SEED_USERS) {
    try {
      uids[u.key] = (await auth.getUserByEmail(u.email)).uid;
    } catch {
      const created = await auth.createUser({
        email: u.email,
        password,
        displayName: u.displayName,
        emailVerified: true,
      });
      uids[u.key] = created.uid;
      console.log(`[seed] Conta criada: ${u.email}`);
    }
  }

  const data = buildSeedData(uids);
  const writes: { col: string; id: string; data: object; merge?: boolean }[] = [
    { col: 'workspaces', id: data.workspace.id, data: data.workspace },
    ...data.users.map((u) => ({ col: 'users', id: u.uid, data: u, merge: true })),
    ...data.members.map((d) => ({ col: 'workspaceMembers', id: d.id, data: d })),
    ...data.projects.map((d) => ({ col: 'projects', id: d.id, data: d })),
    ...data.statuses.map((d) => ({ col: 'statuses', id: d.id, data: d })),
    ...data.tasks.map((d) => ({ col: 'tasks', id: d.id, data: d })),
    ...data.subtasks.map((d) => ({ col: 'subtasks', id: d.id, data: d })),
    ...data.comments.map((d) => ({ col: 'comments', id: d.id, data: d })),
    ...data.activityLogs.map((d) => ({ col: 'activityLogs', id: d.id, data: d })),
    ...data.projectWorkflows.map((d) => ({ col: 'projectWorkflows', id: d.projectId, data: d })),
  ];
  for (let i = 0; i < writes.length; i += 400) {
    const batch = db.batch();
    writes.slice(i, i + 400).forEach((w) => batch.set(db.collection(w.col).doc(w.id), w.data, { merge: !!w.merge }));
    await batch.commit();
  }

  console.log(
    `[seed] Workspace "${data.workspace.name}": ${data.projects.length} projetos, ${data.tasks.length} tarefas, ` +
      `${data.subtasks.length} subtarefas, ${data.members.length} membros.`
  );
  console.log('[seed] Logins de teste:');
  SEED_USERS.forEach((u) => console.log(`   ${u.email.padEnd(24)} ${u.role.padEnd(7)} ${u.funcao}`));
  if (target.appEnv === 'emulator') console.log(`   senha: ${password}`);
}

main().catch((err) => fail(err?.stack || String(err)));
