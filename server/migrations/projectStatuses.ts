import type { Project, StatusItem, Task } from '../../src/types';
import { getPendingProjectStatusWrites, isProjectStatusListInitialized } from '../../src/utils/statusUtils';

/**
 * Migração (opcional e manual) para status por projeto: grava, para cada
 * projeto ainda não inicializado, a cópia da lista que ele já exibe hoje
 * (herdada da lista legada do workspace + status em uso nas tarefas do
 * projeto). Mesma operação que o app faz sozinho na primeira alteração de
 * status de um projeto — rodá-la apenas antecipa isso para todos de uma vez.
 *
 * Somente ADICIONA documentos em /statuses: não altera tarefas, não altera nem
 * exclui a lista legada do workspace e não mexe em projetos já inicializados.
 */
export interface ProjectStatusMigrationPlan {
  projectId: string;
  projectName: string;
  workspaceId: string;
  alreadyInitialized: boolean;
  writes: StatusItem[];
}

export function planProjectStatusMigration(
  projects: Project[],
  statusDocs: StatusItem[],
  tasks: Task[]
): ProjectStatusMigrationPlan[] {
  return projects.map((project) => {
    const wsDocs = statusDocs.filter((s) => s.workspaceId === project.workspaceId);
    const wsTasks = tasks.filter((t) => t.workspaceId === project.workspaceId);
    const alreadyInitialized = isProjectStatusListInitialized(wsDocs, project.id);
    return {
      projectId: project.id,
      projectName: project.name,
      workspaceId: project.workspaceId,
      alreadyInitialized,
      writes: alreadyInitialized ? [] : getPendingProjectStatusWrites(wsDocs, wsTasks, project.workspaceId, project.id),
    };
  });
}

export async function runProjectStatusMigration(
  firestore: FirebaseFirestore.Firestore,
  options: { apply: boolean; workspaceId?: string; log?: (line: string) => void }
): Promise<ProjectStatusMigrationPlan[]> {
  const log = options.log ?? console.log;
  const byWorkspace = (col: string) =>
    options.workspaceId
      ? firestore.collection(col).where('workspaceId', '==', options.workspaceId).get()
      : firestore.collection(col).get();

  const [projectSnap, statusSnap, taskSnap] = await Promise.all([
    byWorkspace('projects'),
    byWorkspace('statuses'),
    byWorkspace('tasks'),
  ]);
  const projects = projectSnap.docs.map((d) => ({ id: d.id, ...d.data() }) as Project);
  const statusDocs = statusSnap.docs.map((d) => ({ id: d.id, ...d.data() }) as StatusItem);
  const tasks = taskSnap.docs.map((d) => ({ id: d.id, ...d.data() }) as Task);

  const plan = planProjectStatusMigration(projects, statusDocs, tasks);
  for (const item of plan) {
    if (item.alreadyInitialized) {
      log(`= ${item.projectName} (${item.projectId}): já possui status próprios — ignorado`);
      continue;
    }
    log(`+ ${item.projectName} (${item.projectId}): ${item.writes.map((w) => w.name).join(', ')}`);
    if (!options.apply || item.writes.length === 0) continue;
    // Um lote por projeto: cada projeto migra por inteiro ou não migra.
    const batch = firestore.batch();
    item.writes.forEach((st) => batch.set(firestore.collection('statuses').doc(st.id), st, { merge: true }));
    await batch.commit();
  }
  log(
    options.apply
      ? 'Migração aplicada.'
      : 'Simulação (nada foi gravado). Rode com --apply para gravar.'
  );
  return plan;
}
