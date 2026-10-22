/**
 * Migração manual para status por projeto (ver server/migrations/projectStatuses.ts).
 *
 *   Simulação (padrão, não grava nada):
 *     npx tsx scripts/migrate-project-statuses.ts [--workspace=<id>]
 *   Aplicar:
 *     npx tsx scripts/migrate-project-statuses.ts --apply [--workspace=<id>]
 *
 * Credenciais: FIREBASE_SERVICE_ACCOUNT_KEY (JSON ou base64) ou Application
 * Default Credentials, como em server.ts. Faça um export do Firestore antes de
 * rodar com --apply.
 */
import 'dotenv/config';
import { applicationDefault, cert, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { runProjectStatusMigration } from '../server/migrations/projectStatuses';

const args = process.argv.slice(2);
const apply = args.includes('--apply');
const workspaceId = args.find((a) => a.startsWith('--workspace='))?.split('=')[1];

const raw = process.env.FIREBASE_SERVICE_ACCOUNT_KEY?.trim();
initializeApp({
  credential: raw ? cert(JSON.parse(raw.startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8'))) : applicationDefault(),
  projectId: process.env.VITE_FIREBASE_PROJECT_ID || process.env.FIREBASE_PROJECT_ID || 'tasks-exitus',
});

runProjectStatusMigration(getFirestore(), { apply, workspaceId }).catch((err) => {
  console.error('Falha na migração:', err);
  process.exit(1);
});
