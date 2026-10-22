import type { Project, Task, Subtask, StatusItem } from '../src/types';
import { buildInitialProjectStatuses, isProjectStatusListInitialized, statusKey } from '../src/utils/statusUtils';

/**
 * Firestore Admin data access for the MCP tools (read-only queries plus the
 * create_* mutation tools). Deliberately independent from
 * src/firebase/dbService.ts (client SDK, used by the frontend) — this
 * module only ever talks to Firestore via firebase-admin, which runs with
 * full trust and bypasses firestore.rules entirely. Because of that, every
 * write path here re-implements the same field shape and role checks the
 * client SDK + firestore.rules enforce (role checks live in
 * server/workspaceAuthz.ts) instead of relying on Admin SDK access alone.
 */

export async function getProjectsByWorkspace(
  firestore: FirebaseFirestore.Firestore,
  workspaceId: string
): Promise<Project[]> {
  const snap = await firestore.collection('projects').where('workspaceId', '==', workspaceId).get();
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }) as Project);
}

export async function getTasksByWorkspace(
  firestore: FirebaseFirestore.Firestore,
  workspaceId: string,
  projectId?: string
): Promise<Task[]> {
  let q: FirebaseFirestore.Query = firestore.collection('tasks').where('workspaceId', '==', workspaceId);
  if (projectId) {
    q = q.where('projectId', '==', projectId);
  }
  const snap = await q.get();
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }) as Task);
}

export async function getStatusesByWorkspace(
  firestore: FirebaseFirestore.Firestore,
  workspaceId: string
): Promise<StatusItem[]> {
  const snap = await firestore.collection('statuses').where('workspaceId', '==', workspaceId).get();
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }) as StatusItem);
}

/**
 * Documentos de status que valem para um projeto: os do próprio projeto quando
 * ele já foi inicializado (status por projeto); senão, a lista legada do
 * workspace (documentos sem projectId), que o projeto herda até ser
 * personalizado — mesma regra de resolveProjectStatuses no frontend.
 */
export async function getProjectStatusDocs(
  firestore: FirebaseFirestore.Firestore,
  workspaceId: string,
  projectId: string
): Promise<StatusItem[]> {
  const docs = await getStatusesByWorkspace(firestore, workspaceId);
  return isProjectStatusListInitialized(docs, projectId)
    ? docs.filter((s) => s.projectId === projectId)
    : docs.filter((s) => !s.projectId);
}

/**
 * Status do projeto que exerce um papel especial (isDefault = status das
 * novas tarefas; isDone = status de conclusão), lido apenas dos documentos em
 * /statuses — nunca de um nome fixo. Havendo mais de um marcado (ex.: gravação
 * concorrente), vale o de menor `order`, a mesma coluna exibida primeiro no Kanban.
 * Retorna undefined quando nenhum status possui o marcador.
 */
export async function getStatusByRole(
  firestore: FirebaseFirestore.Firestore,
  workspaceId: string,
  projectId: string,
  role: 'isDefault' | 'isDone'
): Promise<StatusItem | undefined> {
  const statuses = await getProjectStatusDocs(firestore, workspaceId, projectId);
  return statuses
    .filter((s) => s[role] === true && typeof s.name === 'string' && s.name.trim().length > 0)
    .sort((a, b) => (a.order ?? Number.POSITIVE_INFINITY) - (b.order ?? Number.POSITIVE_INFINITY))[0];
}

export async function getProjectById(
  firestore: FirebaseFirestore.Firestore,
  projectId: string
): Promise<Project | null> {
  const docSnap = await firestore.collection('projects').doc(projectId).get();
  if (!docSnap.exists) return null;
  return { id: docSnap.id, ...docSnap.data() } as Project;
}

export async function getTaskById(
  firestore: FirebaseFirestore.Firestore,
  taskId: string
): Promise<Task | null> {
  const docSnap = await firestore.collection('tasks').doc(taskId).get();
  if (!docSnap.exists) return null;
  return { id: docSnap.id, ...docSnap.data() } as Task;
}

export async function getSubtasksByTask(
  firestore: FirebaseFirestore.Firestore,
  taskId: string
): Promise<Subtask[]> {
  const snap = await firestore.collection('subtasks').where('taskId', '==', taskId).get();
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }) as Subtask);
}

export async function getSubtaskById(
  firestore: FirebaseFirestore.Firestore,
  subtaskId: string
): Promise<Subtask | null> {
  const docSnap = await firestore.collection('subtasks').doc(subtaskId).get();
  if (!docSnap.exists) return null;
  return { id: docSnap.id, ...docSnap.data() } as Subtask;
}

/**
 * Resolve o displayName de um usuário (users/{userId}) para preencher campos
 * de conveniência como leadName/assigneeName/creatorName — o mesmo dado que,
 * no client SDK, vem da lista de membros já carregada em memória. Retorna
 * undefined (nunca uma string vazia) quando o usuário não existe ou não tem
 * displayName, para que o campo opcional seja simplesmente omitido.
 */
export async function getUserDisplayName(
  firestore: FirebaseFirestore.Firestore,
  userId: string
): Promise<string | undefined> {
  const docSnap = await firestore.collection('users').doc(userId).get();
  if (!docSnap.exists) return undefined;
  const displayName = docSnap.data()?.displayName;
  return typeof displayName === 'string' && displayName.length > 0 ? displayName : undefined;
}

export async function createProjectDoc(
  firestore: FirebaseFirestore.Firestore,
  data: Omit<Project, 'id' | 'createdAt'>
): Promise<Project> {
  const id = 'proj_' + Date.now();
  const newProject: Project = {
    ...data,
    id,
    createdAt: new Date().toISOString(),
  };
  // Projeto e seus status iniciais no mesmo lote (status por projeto).
  const batch = firestore.batch();
  batch.set(firestore.collection('projects').doc(id), newProject);
  buildInitialProjectStatuses(newProject.workspaceId, id).forEach((st) =>
    batch.set(firestore.collection('statuses').doc(st.id), st)
  );
  await batch.commit();
  return newProject;
}

export async function createTaskDoc(
  firestore: FirebaseFirestore.Firestore,
  data: Omit<Task, 'id' | 'createdAt' | 'subtasksCount' | 'completedSubtasksCount' | 'progress'>
): Promise<Task> {
  const id = 'task_' + Date.now();
  const newTask: Task = {
    ...data,
    id,
    createdAt: new Date().toISOString(),
    subtasksCount: 0,
    completedSubtasksCount: 0,
    progress: 0,
  };
  await firestore.collection('tasks').doc(id).set(newTask);
  return newTask;
}

export async function createSubtaskDoc(
  firestore: FirebaseFirestore.Firestore,
  data: Omit<Subtask, 'id' | 'createdAt'>
): Promise<Subtask> {
  const id = 'sub_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6);
  const newSubtask: Subtask = {
    ...data,
    id,
    createdAt: new Date().toISOString(),
  };
  await firestore.collection('subtasks').doc(id).set(newSubtask);
  await syncSubtaskStats(firestore, data.taskId);
  return newSubtask;
}

export async function updateTaskDoc(
  firestore: FirebaseFirestore.Firestore,
  taskId: string,
  updates: Partial<Task>
): Promise<void> {
  await firestore.collection('tasks').doc(taskId).update(updates);
}

/**
 * Atualiza uma subtarefa e, quando a atualização inclui uma mudança de
 * status, ressincroniza os contadores/progresso da tarefa-pai — mesmo
 * comportamento de dbService.toggleSubtask, necessário porque essa escrita
 * não passa pelo client SDK.
 */
export async function updateSubtaskDoc(
  firestore: FirebaseFirestore.Firestore,
  subtaskId: string,
  taskId: string,
  updates: Partial<Subtask>
): Promise<void> {
  await firestore.collection('subtasks').doc(subtaskId).update(updates);
  if (updates.status !== undefined) {
    await syncSubtaskStats(firestore, taskId);
  }
}

/**
 * Recalcula e persiste subtasksCount/completedSubtasksCount/progress da
 * tarefa-pai, espelhando dbService._syncSubtaskStats — necessário porque a
 * criação de subtarefas por aqui não passa pelo client SDK.
 */
export async function syncSubtaskStats(firestore: FirebaseFirestore.Firestore, taskId: string): Promise<void> {
  const subtasks = await getSubtasksByTask(firestore, taskId);
  const total = subtasks.length;
  const completed = subtasks.filter((s) => s.status === 'Concluído').length;

  const taskRef = firestore.collection('tasks').doc(taskId);
  const taskSnap = await taskRef.get();
  const task = taskSnap.exists ? (taskSnap.data() as Task) : undefined;

  // Sem subtarefas, o progresso reflete se a tarefa está no status de conclusão
  // do projeto (marcador isDone) — o nome do status não é regra de negócio.
  // ('Concluído' acima é o status de SUBTAREFA, que é fixo: 'Pendente' | 'Concluído'.)
  let taskIsDone = false;
  if (total === 0 && task?.workspaceId) {
    const doneStatus = await getStatusByRole(firestore, task.workspaceId, task.projectId, 'isDone');
    taskIsDone = !!doneStatus && statusKey(doneStatus.name) === statusKey(task.status);
  }
  const progress = total > 0 ? Math.round((completed / total) * 100) : taskIsDone ? 100 : 0;

  await taskRef.update({
    subtasksCount: total,
    completedSubtasksCount: completed,
    progress,
  });
}

export async function searchWorkspaceContent(
  firestore: FirebaseFirestore.Firestore,
  workspaceId: string,
  searchQuery: string
): Promise<{ projects: Project[]; tasks: Task[] }> {
  const normalized = searchQuery.trim().toLowerCase();
  if (!normalized) {
    return { projects: [], tasks: [] };
  }

  const [projects, tasks] = await Promise.all([
    getProjectsByWorkspace(firestore, workspaceId),
    getTasksByWorkspace(firestore, workspaceId),
  ]);

  const matchedProjects = projects.filter(
    (p) => p.name?.toLowerCase().includes(normalized) || p.description?.toLowerCase().includes(normalized)
  );
  const matchedTasks = tasks.filter(
    (t) => t.title?.toLowerCase().includes(normalized) || t.description?.toLowerCase().includes(normalized)
  );

  return { projects: matchedProjects, tasks: matchedTasks };
}
