/**
 * Fluxo de etapas (P-002) no servidor: executa as ações e salva a
 * configuração com o Firebase Admin, validando tudo aqui (decisão 8). Usado
 * pelas rotas do Express (server/workflow/routes.ts) e pelas tools do MCP.
 * As regras do Firestore impedem o app de gravar esses campos diretamente.
 */
import type { ActivityLog, AppNotification, ProjectWorkflow, Task, WorkflowRole, WorkflowStage } from '../../src/types';
import {
  WORKFLOW_ACTIONS,
  canManageProjectWorkflow,
  decideWorkflowAction,
  isWorkflowActive,
  openTasksByStage,
  planHolderTransfers,
  validateWorkflowConfig,
  type WorkflowActionName,
  type WorkflowActionPayload,
  type WorkflowNotification,
} from '../../src/utils/workflow';
import { canWriteToWorkspace, getWorkspaceRole } from '../workspaceAuthz';
import { getProjectById, getStatusByRole, getTasksByWorkspace } from '../dataAccess';

export class WorkflowError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly details?: string[]
  ) {
    super(message);
  }
}

const CODE_STATUS = { forbidden: 403, invalid: 400, conflict: 409 } as const;
const BATCH_LIMIT = 400;

type Firestore = FirebaseFirestore.Firestore;

// Firestore Admin recusa `undefined`: remove essas chaves (null é mantido).
function clean<T extends Record<string, any>>(obj: T): T {
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined) continue;
    out[k] = v && typeof v === 'object' && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype ? clean(v) : v;
  }
  return out as T;
}

export async function getProjectWorkflow(firestore: Firestore, projectId: string): Promise<ProjectWorkflow | null> {
  const snap = await firestore.collection('projectWorkflows').doc(projectId).get();
  return snap.exists ? (snap.data() as ProjectWorkflow) : null;
}

/** Nome de exibição e papel de cada membro do workspace. */
async function loadMembers(firestore: Firestore, workspaceId: string) {
  const snap = await firestore.collection('workspaceMembers').where('workspaceId', '==', workspaceId).get();
  const members = new Map<string, { name: string; role: string }>();
  snap.docs.forEach((d) => {
    const m = d.data() || {};
    if (typeof m.userId === 'string') {
      members.set(m.userId, { name: m.displayName || m.email || 'Membro', role: m.role });
    }
  });
  return members;
}

async function loadActorName(firestore: Firestore, uid: string, members: Map<string, { name: string }>, fallback?: string) {
  if (members.get(uid)?.name) return members.get(uid)!.name;
  const user = await firestore.collection('users').doc(uid).get();
  return (user.exists && user.data()?.displayName) || fallback || 'Usuário';
}

function notificationDocs(
  list: WorkflowNotification[],
  task: Pick<Task, 'id' | 'workspaceId' | 'projectId'>,
  actorUid: string,
  now: string,
  seed: string
): AppNotification[] {
  return list.map((n, i) => ({
    id: `notif_wf_${seed}_${i}`,
    userId: n.userId,
    workspaceId: task.workspaceId,
    title: n.title,
    message: n.message,
    type: 'workflow',
    taskId: task.id,
    projectId: task.projectId,
    read: false,
    createdAt: now,
    createdBy: actorUid,
  }));
}

export interface RunWorkflowActionInput {
  taskId: string;
  action: string;
  payload?: WorkflowActionPayload;
  // Revisão do fluxo que o cliente viu. Diferente da atual => 409.
  expectedRevision?: number;
  actor: { uid: string; displayName?: string };
  now?: string;
}

/** Executa uma ação do fluxo numa tarefa, numa transação. Lança WorkflowError. */
export async function runWorkflowAction(firestore: Firestore, input: RunWorkflowActionInput): Promise<Task> {
  if (!WORKFLOW_ACTIONS.includes(input.action as WorkflowActionName)) {
    throw new WorkflowError(400, 'Ação do fluxo desconhecida.');
  }
  const action = input.action as WorkflowActionName;
  const taskRef = firestore.collection('tasks').doc(input.taskId);

  const first = await taskRef.get();
  if (!first.exists) throw new WorkflowError(404, 'Tarefa não encontrada.');
  const base = { id: first.id, ...first.data() } as Task;

  // Permissão sempre pelo workspace real da tarefa, nunca por valor do cliente.
  const role = await getWorkspaceRole(firestore, base.workspaceId, input.actor.uid);
  if (!role) throw new WorkflowError(403, 'Você não tem acesso a esta tarefa.');
  if (!canWriteToWorkspace(role)) throw new WorkflowError(403, 'Seu papel no workspace não permite alterar tarefas.');

  const [project, config, doneStatus, initialStatus, members] = await Promise.all([
    getProjectById(firestore, base.projectId),
    getProjectWorkflow(firestore, base.projectId),
    getStatusByRole(firestore, base.workspaceId, base.projectId, 'isDone'),
    getStatusByRole(firestore, base.workspaceId, base.projectId, 'isDefault'),
    loadMembers(firestore, base.workspaceId),
  ]);
  const actorName = await loadActorName(firestore, input.actor.uid, members, input.actor.displayName);
  const now = input.now ?? new Date().toISOString();

  return firestore.runTransaction(async (tx) => {
    const snap = await tx.get(taskRef);
    if (!snap.exists) throw new WorkflowError(404, 'Tarefa não encontrada.');
    const task = { id: snap.id, ...snap.data() } as Task;
    const currentRevision = task.workflow?.revision ?? 0;
    if (input.expectedRevision !== undefined && input.expectedRevision !== currentRevision) {
      throw new WorkflowError(409, 'Esta tarefa já avançou no fluxo. Atualize e tente de novo.');
    }

    const decision = decideWorkflowAction(
      task,
      config,
      action,
      input.payload ?? {},
      { uid: input.actor.uid, name: actorName, role, isLead: !!project && project.leadId === input.actor.uid },
      {
        doneStatus: doneStatus?.name ?? null,
        initialStatus: initialStatus?.name ?? null,
        now,
        nameOf: (uid) => members.get(uid)?.name,
      }
    );
    if (decision.ok === false) throw new WorkflowError(CODE_STATUS[decision.code], decision.message);

    const revision = decision.taskPatch.workflow?.revision ?? currentRevision + 1;
    tx.update(taskRef, clean(decision.taskPatch as Record<string, any>));

    const log: ActivityLog = {
      id: `${task.id}_wf_${revision}`,
      taskId: task.id,
      workspaceId: task.workspaceId,
      userId: input.actor.uid,
      userName: actorName,
      action: decision.log.action,
      details: decision.log.details,
      createdAt: now,
      kind: 'workflow',
      meta: decision.log.meta,
    };
    tx.set(firestore.collection('activityLogs').doc(log.id), clean(log as Record<string, any>));

    for (const n of notificationDocs(decision.notifications, task, input.actor.uid, now, `${task.id}_${revision}`)) {
      tx.set(firestore.collection('notifications').doc(n.id), clean(n as Record<string, any>));
    }

    return { ...task, ...decision.taskPatch } as Task;
  });
}

export interface SaveWorkflowInput {
  projectId: string;
  enabled: boolean;
  stages: WorkflowStage[];
  roles: WorkflowRole[];
  actor: { uid: string; displayName?: string };
  now?: string;
}

/**
 * Salva a configuração do fluxo de um projeto (só gerente, Admin e Owner).
 * Valida, transfere as tarefas quando o titular de um papel muda (D1) e, ao
 * desativar o fluxo, tira as tarefas do projeto do fluxo.
 */
export async function saveProjectWorkflow(
  firestore: Firestore,
  input: SaveWorkflowInput
): Promise<{ config: ProjectWorkflow; transferred: number; removedFromFlow: number }> {
  const project = await getProjectById(firestore, input.projectId);
  if (!project) throw new WorkflowError(404, 'Projeto não encontrado.');

  const role = await getWorkspaceRole(firestore, project.workspaceId, input.actor.uid);
  if (!role) throw new WorkflowError(403, 'Você não tem acesso a este projeto.');
  if (!canManageProjectWorkflow({ role, isLead: project.leadId === input.actor.uid })) {
    throw new WorkflowError(403, 'Só o gerente do projeto, Admins e o Proprietário configuram o fluxo.');
  }

  const [prev, members, doneStatus, tasks] = await Promise.all([
    getProjectWorkflow(firestore, project.id),
    loadMembers(firestore, project.workspaceId),
    getStatusByRole(firestore, project.workspaceId, project.id, 'isDone'),
    getTasksByWorkspace(firestore, project.workspaceId, project.id),
  ]);

  // Owner pode não ter documento de membro (identificado por workspaces.ownerId).
  const writerIds = new Set([...members].filter(([, m]) => canWriteToWorkspace(m.role as any)).map(([uid]) => uid));
  const wsSnap = await firestore.collection('workspaces').doc(project.workspaceId).get();
  const ownerId = wsSnap.exists ? wsSnap.data()?.ownerId : undefined;
  if (typeof ownerId === 'string') writerIds.add(ownerId);

  const stages = (Array.isArray(input.stages) ? input.stages : []).map((s) => ({
    id: String(s?.id ?? ''),
    name: String(s?.name ?? '').trim(),
    roleId: String(s?.roleId ?? ''),
  }));
  const roles = (Array.isArray(input.roles) ? input.roles : []).map((r) => ({
    id: String(r?.id ?? ''),
    name: String(r?.name ?? '').trim(),
    memberIds: (Array.isArray(r?.memberIds) ? r.memberIds : []).map(String),
  }));
  const enabled = Boolean(input.enabled);

  const errors = validateWorkflowConfig(
    { enabled, stages, roles },
    { writerIds, hasDoneStatus: !!doneStatus, openTaskStageIds: enabled ? openTasksByStage(tasks) : undefined }
  );
  if (errors.length > 0) throw new WorkflowError(400, errors[0], errors);

  const now = input.now ?? new Date().toISOString();
  const actorName = await loadActorName(firestore, input.actor.uid, members, input.actor.displayName);
  const config: ProjectWorkflow = {
    projectId: project.id,
    workspaceId: project.workspaceId,
    enabled,
    version: (prev?.version ?? 0) + 1,
    stages,
    roles,
    updatedAt: now,
    updatedById: input.actor.uid,
  };

  type Write = (batch: FirebaseFirestore.WriteBatch) => void;
  const writes: Write[] = [(b) => b.set(firestore.collection('projectWorkflows').doc(project.id), clean(config as any))];

  const logFor = (task: Task, revision: number, action: string, details: string, meta: Record<string, unknown>): Write => {
    const log: ActivityLog = {
      id: `${task.id}_wf_${revision}`,
      taskId: task.id,
      workspaceId: task.workspaceId,
      userId: input.actor.uid,
      userName: actorName,
      action,
      details,
      createdAt: now,
      kind: 'workflow',
      meta,
    };
    return (b) => b.set(firestore.collection('activityLogs').doc(log.id), clean(log as any));
  };

  let transferred = 0;
  let removedFromFlow = 0;
  const byId = new Map(tasks.map((t) => [t.id, t]));

  if (enabled) {
    const transfers = planHolderTransfers(prev, config, tasks);
    const perHolder = new Map<string, number>();
    for (const tr of transfers) {
      const task = byId.get(tr.taskId)!;
      const revision = (task.workflow!.revision ?? 0) + 1;
      const toName = tr.toUid ? members.get(tr.toUid)?.name ?? null : null;
      writes.push((b) =>
        b.update(firestore.collection('tasks').doc(task.id), {
          assigneeId: tr.toUid,
          assigneeName: toName,
          assigneePhoto: null,
          workflow: clean({
            ...task.workflow!,
            revision,
            configVersion: config.version,
            participantIds: tr.toUid
              ? [...new Set([...(task.workflow!.participantIds || []), tr.toUid])]
              : task.workflow!.participantIds || [],
          }),
        })
      );
      const roleName = roles.find((r) => r.id === tr.roleId)?.name ?? '';
      writes.push(
        logFor(
          task,
          revision,
          'Fluxo: titular alterado',
          `Titular do papel "${roleName}" mudou: tarefa passou de ${members.get(tr.fromUid)?.name ?? 'membro'} para ${toName ?? 'ninguém (papel sem membros)'} (${actorName}).`,
          { action: 'holderTransfer', roleId: tr.roleId, fromAssigneeId: tr.fromUid, toAssigneeId: tr.toUid, revision, capacity: role }
        )
      );
      if (tr.toUid && tr.toUid !== input.actor.uid) perHolder.set(tr.toUid, (perHolder.get(tr.toUid) ?? 0) + 1);
      transferred++;
    }
    for (const [uid, count] of perHolder) {
      const n: AppNotification = {
        id: `notif_wf_cfg_${project.id}_${config.version}_${uid}`,
        userId: uid,
        workspaceId: project.workspaceId,
        title: 'Tarefas transferidas para você',
        message: `Você virou titular no fluxo do projeto "${project.name}" e recebeu ${count} tarefa(s).`,
        type: 'workflow',
        projectId: project.id,
        read: false,
        createdAt: now,
        createdBy: input.actor.uid,
      };
      writes.push((b) => b.set(firestore.collection('notifications').doc(n.id), clean(n as any)));
    }
  } else if (prev?.enabled) {
    for (const task of tasks.filter((t) => t.workflow)) {
      const revision = (task.workflow!.revision ?? 0) + 1;
      writes.push((b) => b.update(firestore.collection('tasks').doc(task.id), { workflow: null }));
      writes.push(
        logFor(task, revision, 'Fluxo: desativado', `${actorName} desativou o fluxo de etapas do projeto; a tarefa saiu do fluxo.`, {
          action: 'disable',
          revision,
        })
      );
      removedFromFlow++;
    }
  }

  for (let i = 0; i < writes.length; i += BATCH_LIMIT) {
    const batch = firestore.batch();
    writes.slice(i, i + BATCH_LIMIT).forEach((w) => w(batch));
    await batch.commit();
  }

  return { config, transferred, removedFromFlow };
}

/**
 * Depois de criar uma tarefa num projeto com fluxo ativo, coloca-a na etapa 1
 * (usado pelo MCP create_task; o app chama a rota com a ação "start").
 */
export async function startWorkflowIfActive(
  firestore: Firestore,
  task: Pick<Task, 'id' | 'projectId'>,
  actor: { uid: string; displayName?: string }
): Promise<Task | null> {
  const config = await getProjectWorkflow(firestore, task.projectId);
  if (!isWorkflowActive(config)) return null;
  return runWorkflowAction(firestore, { taskId: task.id, action: 'start', actor });
}
