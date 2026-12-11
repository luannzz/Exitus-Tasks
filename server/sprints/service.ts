/**
 * Sprints (P-006) no servidor: toda gravação de sprint e de vínculo
 * tarefa ↔ sprint passa por aqui, com o Firebase Admin, validada pelas regras
 * de src/utils/sprints.ts. As regras do Firestore impedem o app de gravar
 * /sprints e o campo `sprintId` das tarefas diretamente.
 *
 * Vínculos são gravados em transação: a tarefa é relida dentro dela, então
 * duas pessoas agindo ao mesmo tempo nunca deixam a tarefa em duas sprints.
 */
import type { ActivityLog, Sprint, Task } from '../../src/types';
import {
  SPRINT_ERROR_STATUS,
  canCreateSprint,
  checkSprintLifecycle,
  newSprintId,
  planLinkTasks,
  planTransferTasks,
  planUnlinkTask,
  validateSprintInput,
  type SprintActor,
  type SprintDenied,
  type SprintInput,
  type SprintLinkPlan,
} from '../../src/utils/sprints';
import { statusKey } from '../../src/utils/statusUtils';
import { getWorkspaceRole } from '../workspaceAuthz';
import { getStatusByRole } from '../dataAccess';

export class SprintError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly details?: string[]
  ) {
    super(message);
  }
}

type Firestore = FirebaseFirestore.Firestore;
type Tx = FirebaseFirestore.Transaction;

const BATCH_LIMIT = 400;
// Limite por operação: mantém a transação bem abaixo do máximo do Firestore.
const MAX_TASKS_PER_OP = 200;

export interface ActorRef {
  uid: string;
  displayName?: string;
}

function fail(denied: SprintDenied): never {
  throw new SprintError(SPRINT_ERROR_STATUS[denied.code], denied.message);
}

// Firestore Admin recusa `undefined`: remove essas chaves (null é mantido).
function clean<T extends Record<string, any>>(obj: T): T {
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(obj)) if (v !== undefined) out[k] = v;
  return out as T;
}

function asSprint(id: string, data: any): Sprint {
  return {
    ...data,
    id,
    participantIds: Array.isArray(data?.participantIds) ? data.participantIds : [],
    projectIds: Array.isArray(data?.projectIds) ? data.projectIds : [],
  } as Sprint;
}

const sprintRef = (fs: Firestore, id: string) => fs.collection('sprints').doc(id);
const taskRef = (fs: Firestore, id: string) => fs.collection('tasks').doc(id);

async function readSprint(fs: Firestore, id: string, tx?: Tx): Promise<Sprint> {
  if (!id) throw new SprintError(400, 'Sprint não informada.');
  const ref = sprintRef(fs, id);
  const snap = tx ? await tx.get(ref) : await ref.get();
  if (!snap.exists) throw new SprintError(404, 'Sprint não encontrada.');
  return asSprint(snap.id, snap.data());
}

async function readTasks(fs: Firestore, ids: string[], tx: Tx): Promise<Task[]> {
  const out: Task[] = [];
  for (const id of ids) {
    const snap = await tx.get(taskRef(fs, id));
    if (!snap.exists) throw new SprintError(404, 'Uma das tarefas não existe mais. Atualize a página.');
    out.push({ id: snap.id, ...snap.data() } as Task);
  }
  return out;
}

function taskIdList(value: unknown): string[] {
  const ids = Array.isArray(value) ? [...new Set(value.filter((v): v is string => typeof v === 'string' && !!v))] : [];
  if (ids.length > MAX_TASKS_PER_OP) {
    throw new SprintError(400, `Selecione no máximo ${MAX_TASKS_PER_OP} tarefas por vez.`);
  }
  return ids;
}

/** Papel e nome de quem age, sempre pelo workspace real da sprint. */
async function loadActor(fs: Firestore, workspaceId: string, ref: ActorRef): Promise<SprintActor> {
  const role = await getWorkspaceRole(fs, workspaceId, ref.uid);
  if (!role) throw new SprintError(403, 'Você não tem acesso a este workspace.');
  const member = await fs.collection('workspaceMembers').doc(`${workspaceId}_${ref.uid}`).get();
  const name = (member.exists && (member.data()?.displayName || member.data()?.email)) || ref.displayName || 'Usuário';
  return { uid: ref.uid, name, role };
}

async function workspaceContext(fs: Firestore, workspaceId: string) {
  const [members, projects, ws] = await Promise.all([
    fs.collection('workspaceMembers').where('workspaceId', '==', workspaceId).get(),
    fs.collection('projects').where('workspaceId', '==', workspaceId).get(),
    fs.collection('workspaces').doc(workspaceId).get(),
  ]);
  const memberIds = new Set<string>(members.docs.map((d) => d.data()?.userId).filter(Boolean));
  if (ws.exists && ws.data()?.ownerId) memberIds.add(ws.data()!.ownerId);
  return { memberIds, projectIds: new Set(projects.docs.map((d) => d.id)) };
}

/** "Concluída" = status de conclusão (isDone) do projeto da tarefa. */
async function doneCheckerFor(fs: Firestore, workspaceId: string, projectIds: string[]) {
  const done = new Map<string, string | null>();
  await Promise.all(
    [...new Set(projectIds)].map(async (pid) => {
      const st = await getStatusByRole(fs, workspaceId, pid, 'isDone');
      done.set(pid, st?.name ?? null);
    })
  );
  return (task: Task) => {
    const name = done.get(task.projectId);
    return !!name && statusKey(task.status) === statusKey(name);
  };
}

/** Ids das tarefas vinculadas à sprint (consulta fora da transação; relidas dentro dela). */
async function linkedTaskIds(fs: Firestore, sprint: Sprint): Promise<string[]> {
  const snap = await fs
    .collection('tasks')
    .where('workspaceId', '==', sprint.workspaceId)
    .where('sprintId', '==', sprint.id)
    .get();
  return snap.docs.map((d) => d.id);
}

function logDoc(task: Task, actor: SprintActor, action: string, details: string, now: string, seq: number): ActivityLog {
  return {
    id: `${task.id}_sprint_${Date.parse(now) || Date.now()}_${seq}`,
    taskId: task.id,
    workspaceId: task.workspaceId,
    userId: actor.uid,
    userName: actor.name,
    action,
    details,
    createdAt: now,
  };
}

/** Aplica um plano de vínculo dentro da transação. */
function applyLinkPlan(fs: Firestore, tx: Tx, plan: SprintLinkPlan, tasks: Task[], target: Sprint | null, actor: SprintActor, now: string) {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  plan.taskIds.forEach((id) => tx.update(taskRef(fs, id), { sprintId: plan.sprintId }));
  if (target && plan.addProjectIds.length) {
    tx.update(sprintRef(fs, target.id), {
      projectIds: [...target.projectIds, ...plan.addProjectIds],
      updatedAt: now,
    });
  }
  plan.logs.forEach((l, i) => {
    const task = byId.get(l.taskId);
    if (!task) return;
    const log = logDoc(task, actor, l.action, l.details, now, i);
    tx.set(fs.collection('activityLogs').doc(log.id), clean(log as any));
  });
}

// ---------------------------------------------------------------------------
// Operações
// ---------------------------------------------------------------------------

export async function createSprint(
  fs: Firestore,
  input: { workspaceId: string; data: Partial<SprintInput>; actor: ActorRef; now?: string }
): Promise<Sprint> {
  if (!input.workspaceId) throw new SprintError(400, 'Workspace não informado.');
  const actor = await loadActor(fs, input.workspaceId, input.actor);
  if (!canCreateSprint(actor.role)) throw new SprintError(403, 'Seu papel no workspace não permite criar sprints.');
  const valid = validateSprintInput(input.data, await workspaceContext(fs, input.workspaceId));
  if (valid.ok === false) throw new SprintError(400, valid.message, valid.errors);
  const now = input.now ?? new Date().toISOString();
  const sprint: Sprint = {
    id: newSprintId(),
    workspaceId: input.workspaceId,
    ...valid.value,
    creatorId: actor.uid,
    creatorName: actor.name,
    closedAt: null,
    closedById: null,
    closedByName: null,
    createdAt: now,
    updatedAt: now,
  };
  await sprintRef(fs, sprint.id).set(clean(sprint as any));
  return sprint;
}

export async function updateSprint(
  fs: Firestore,
  input: { sprintId: string; data: Partial<SprintInput>; actor: ActorRef; now?: string }
): Promise<Sprint> {
  const current = await readSprint(fs, input.sprintId);
  const actor = await loadActor(fs, current.workspaceId, input.actor);
  const denied = checkSprintLifecycle(current, actor, 'update');
  if (denied) fail(denied);
  const valid = validateSprintInput(input.data, await workspaceContext(fs, current.workspaceId));
  if (valid.ok === false) throw new SprintError(400, valid.message, valid.errors);
  const now = input.now ?? new Date().toISOString();
  const ids = await linkedTaskIds(fs, current);

  return fs.runTransaction(async (tx) => {
    const sprint = await readSprint(fs, current.id, tx);
    // Tarefas excluídas no meio do caminho simplesmente não contam.
    const tasks: Task[] = [];
    for (const id of ids) {
      const snap = await tx.get(taskRef(fs, id));
      if (snap.exists) tasks.push({ id: snap.id, ...snap.data() } as Task);
    }
    // Um projeto com demandas na sprint não pode sair dos projetos envolvidos.
    const blocked = tasks.filter((t) => t.sprintId === sprint.id && !valid.value.projectIds.includes(t.projectId));
    if (blocked.length) {
      throw new SprintError(
        409,
        'Há demandas de um projeto que você tirou da sprint. Remova ou transfira essas demandas antes.'
      );
    }
    const updated: Sprint = { ...sprint, ...valid.value, updatedAt: now };
    tx.update(sprintRef(fs, sprint.id), clean({ ...valid.value, updatedAt: now } as any));
    return updated;
  });
}

/** Exclui a sprint e limpa o vínculo das tarefas dela (as tarefas ficam). */
export async function deleteSprint(fs: Firestore, input: { sprintId: string; actor: ActorRef; now?: string }): Promise<{ unlinked: number }> {
  const sprint = await readSprint(fs, input.sprintId);
  const actor = await loadActor(fs, sprint.workspaceId, input.actor);
  const denied = checkSprintLifecycle(sprint, actor, 'delete');
  if (denied) fail(denied);
  const now = input.now ?? new Date().toISOString();
  const snap = await fs
    .collection('tasks')
    .where('workspaceId', '==', sprint.workspaceId)
    .where('sprintId', '==', sprint.id)
    .get();
  const writes: ((b: FirebaseFirestore.WriteBatch) => void)[] = [];
  snap.docs.forEach((d, i) => {
    const task = { id: d.id, ...d.data() } as Task;
    writes.push((b) => b.update(d.ref, { sprintId: null }));
    const log = logDoc(task, actor, 'Removeu da sprint', `A sprint "${sprint.name}" foi excluída por ${actor.name}. A tarefa continua no projeto.`, now, i);
    writes.push((b) => b.set(fs.collection('activityLogs').doc(log.id), clean(log as any)));
  });
  // A sprint sai por último: se algo falhar no meio, ela continua listada
  // e a exclusão pode ser repetida.
  for (let i = 0; i < writes.length; i += BATCH_LIMIT) {
    const batch = fs.batch();
    writes.slice(i, i + BATCH_LIMIT).forEach((w) => w(batch));
    await batch.commit();
  }
  await sprintRef(fs, sprint.id).delete();
  return { unlinked: snap.size };
}

export async function linkTasks(
  fs: Firestore,
  input: { sprintId: string; taskIds: unknown; actor: ActorRef; now?: string }
): Promise<{ linked: string[] }> {
  const ids = taskIdList(input.taskIds);
  const base = await readSprint(fs, input.sprintId);
  const actor = await loadActor(fs, base.workspaceId, input.actor);
  const now = input.now ?? new Date().toISOString();
  const today = now.slice(0, 10);
  return fs.runTransaction(async (tx) => {
    const sprint = await readSprint(fs, base.id, tx);
    const tasks = await readTasks(fs, ids, tx);
    // Nome de outra sprint, para a mensagem de conflito.
    const others = new Map<string, string>();
    for (const t of tasks) {
      if (t.sprintId && t.sprintId !== sprint.id && !others.has(t.sprintId)) {
        const s = await tx.get(sprintRef(fs, t.sprintId));
        if (s.exists) others.set(t.sprintId, s.data()?.name);
      }
    }
    const plan = planLinkTasks(sprint, tasks, actor, { today, sprintNameOf: (id) => others.get(id) });
    if (plan.ok === false) fail(plan);
    applyLinkPlan(fs, tx, plan, tasks, sprint, actor, now);
    return { linked: plan.taskIds };
  });
}

export async function unlinkTask(
  fs: Firestore,
  input: { sprintId: string; taskId: string; actor: ActorRef; now?: string }
): Promise<void> {
  const base = await readSprint(fs, input.sprintId);
  const actor = await loadActor(fs, base.workspaceId, input.actor);
  const now = input.now ?? new Date().toISOString();
  await fs.runTransaction(async (tx) => {
    const sprint = await readSprint(fs, base.id, tx);
    const [task] = await readTasks(fs, [input.taskId], tx);
    const plan = planUnlinkTask(sprint, task, actor);
    if (plan.ok === false) fail(plan);
    applyLinkPlan(fs, tx, plan, [task], null, actor, now);
  });
}

export async function transferTasks(
  fs: Firestore,
  input: { fromSprintId: string; toSprintId: string; taskIds: unknown; actor: ActorRef; now?: string }
): Promise<{ transferred: string[] }> {
  const ids = taskIdList(input.taskIds);
  const from = await readSprint(fs, input.fromSprintId);
  const actor = await loadActor(fs, from.workspaceId, input.actor);
  const now = input.now ?? new Date().toISOString();
  const preview = await Promise.all(ids.map((id) => taskRef(fs, id).get()));
  const isDone = await doneCheckerFor(
    fs,
    from.workspaceId,
    preview.filter((s) => s.exists).map((s) => s.data()?.projectId)
  );
  return fs.runTransaction(async (tx) => {
    const src = await readSprint(fs, from.id, tx);
    const dst = await readSprint(fs, input.toSprintId, tx);
    const tasks = await readTasks(fs, ids, tx);
    const plan = planTransferTasks(src, dst, tasks, actor, isDone, { today: now.slice(0, 10) });
    if (plan.ok === false) fail(plan);
    applyLinkPlan(fs, tx, plan, tasks, dst, actor, now);
    return { transferred: plan.taskIds };
  });
}

/**
 * Encerra a sprint. Com `transferToSprintId`, transfere junto (na mesma
 * transação) as tarefas não concluídas indicadas em `taskIds`.
 */
export async function closeSprint(
  fs: Firestore,
  input: { sprintId: string; actor: ActorRef; transferToSprintId?: string | null; taskIds?: unknown; now?: string }
): Promise<{ sprint: Sprint; transferred: string[] }> {
  const base = await readSprint(fs, input.sprintId);
  const actor = await loadActor(fs, base.workspaceId, input.actor);
  const now = input.now ?? new Date().toISOString();
  const ids = input.transferToSprintId ? taskIdList(input.taskIds) : [];
  let isDone: (t: Task) => boolean = () => false;
  if (ids.length) {
    const preview = await Promise.all(ids.map((id) => taskRef(fs, id).get()));
    isDone = await doneCheckerFor(fs, base.workspaceId, preview.filter((s) => s.exists).map((s) => s.data()?.projectId));
  }
  return fs.runTransaction(async (tx) => {
    const sprint = await readSprint(fs, base.id, tx);
    const denied = checkSprintLifecycle(sprint, actor, 'close');
    if (denied) fail(denied);
    let transferred: string[] = [];
    if (ids.length && input.transferToSprintId) {
      const dst = await readSprint(fs, input.transferToSprintId, tx);
      const tasks = await readTasks(fs, ids, tx);
      const plan = planTransferTasks(sprint, dst, tasks, actor, isDone, { today: now.slice(0, 10) });
      if (plan.ok === false) fail(plan);
      applyLinkPlan(fs, tx, plan, tasks, dst, actor, now);
      transferred = plan.taskIds;
    }
    const patch = { closedAt: now, closedById: actor.uid, closedByName: actor.name, updatedAt: now };
    tx.update(sprintRef(fs, sprint.id), patch);
    return { sprint: { ...sprint, ...patch }, transferred };
  });
}

export async function reopenSprint(fs: Firestore, input: { sprintId: string; actor: ActorRef; now?: string }): Promise<Sprint> {
  const base = await readSprint(fs, input.sprintId);
  const actor = await loadActor(fs, base.workspaceId, input.actor);
  const now = input.now ?? new Date().toISOString();
  return fs.runTransaction(async (tx) => {
    const sprint = await readSprint(fs, base.id, tx);
    const denied = checkSprintLifecycle(sprint, actor, 'reopen');
    if (denied) fail(denied);
    const patch = { closedAt: null, closedById: null, closedByName: null, updatedAt: now };
    tx.update(sprintRef(fs, sprint.id), patch);
    return { ...sprint, ...patch };
  });
}
