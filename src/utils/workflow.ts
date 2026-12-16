/**
 * Fluxo de etapas (P-002) — regras de decisão, sem acesso a banco.
 *
 * Usado pelo servidor (rotas do Express e MCP, via server/workflow) e pelo
 * modo local do app (sem Firebase). Cada ação recebe a tarefa, a configuração
 * do fluxo do projeto e quem está agindo, e devolve o que gravar (tarefa,
 * registro no histórico e notificações) ou o motivo da recusa.
 *
 * Decisões de negócio (validadas com o usuário em 2026-12-10):
 *  D1  O primeiro membro da lista do papel é o titular e recebe a tarefa. Em
 *      papéis com mais de uma pessoa, dá para escolher outra só naquela tarefa,
 *      clicando na etapa atual ou numa das próximas. Escolhem: criador, responsável atual,
 *      pessoas do papel da etapa, gerente, Admin e Owner. (2026-12-15)
 *  D2  Quem já trabalhou na tarefa pode pedir ajuste; gerente, Admin e Owner também.
 *  D3  Concluem etapa: responsável atual, gerente do projeto, Admin e Owner.
 *      O histórico registra quem agiu e em que condição.
 *  D4  Depois do ajuste feito, a tarefa segue o fluxo normalmente a partir da
 *      etapa ajustada (vai para a próxima etapa, não volta para quem pediu).
 *      (Revisado em 2026-12-11; antes voltava direto para quem pediu conferir.
 *      approve/rejectAdjustment ficam só para tarefas antigas em
 *      'awaiting_review'.)
 *  D5  O Kanban continua com os status. Cada etapa pode indicar uma coluna
 *      (opcional): ao entrar na etapa, o card vai para ela. Mover o card à mão
 *      não muda a etapa. (Revisado em 2026-12-15; antes eram independentes.)
 *  D6  Reabrir volta para a última etapa e limpa os dados de conclusão.
 *  D7  Cada projeto configura o próprio fluxo.
 *  D8  Toda transição é validada no servidor.
 *  Aprovar/reprovar ajuste: quem pediu, gerente, Admin ou Owner.
 */
import type {
  ProjectWorkflow,
  StatusItem,
  Task,
  TaskWorkflow,
  WorkflowAdjustment,
  WorkflowStage,
  WorkspaceRole,
} from '../types/index.ts';
import { completionPatch } from './completion.ts';
import { statusKey } from './statusUtils.ts';

export type WorkflowActionName =
  | 'start'
  | 'setStage'
  | 'completeStage'
  | 'requestAdjustment'
  | 'completeAdjustment'
  | 'approveAdjustment'
  | 'rejectAdjustment'
  | 'changeStatus'
  | 'reassign'
  | 'setStageAssignee'
  | 'forceComplete'
  | 'switchWorkflow';

export const WORKFLOW_ACTIONS: readonly WorkflowActionName[] = [
  'start',
  'setStage',
  'completeStage',
  'requestAdjustment',
  'completeAdjustment',
  'approveAdjustment',
  'rejectAdjustment',
  'changeStatus',
  'reassign',
  'setStageAssignee',
  'forceComplete',
  'switchWorkflow',
];

export interface WorkflowActionPayload {
  // start / switchWorkflow: fluxo escolhido (null em switchWorkflow = tirar do fluxo).
  workflowId?: string | null;
  stageId?: string;
  targetStageId?: string;
  note?: string;
  status?: string;
  assigneeId?: string | null;
}

export interface WorkflowActor {
  uid: string;
  name: string;
  role: WorkspaceRole | null;
  // É o gerente (leadId) do projeto da tarefa?
  isLead: boolean;
}

export interface WorkflowContext {
  // Nome atual do status de conclusão (isDone) do projeto.
  doneStatus: string | null;
  // Nome atual do status inicial (isDefault) do projeto.
  initialStatus: string | null;
  // Colunas atuais do projeto, para achar a coluna de cada etapa (D5).
  statuses?: Pick<StatusItem, 'id' | 'name' | 'isDone'>[];
  now: string;
  // Nome de exibição de um membro (para responsável, histórico e notificações).
  nameOf: (uid: string) => string | undefined;
}

export type ActorCapacity = 'assignee' | 'requester' | 'participant' | 'manager' | 'admin' | 'owner' | 'creator' | 'member';

export interface WorkflowNotification {
  userId: string;
  title: string;
  message: string;
}

export interface WorkflowLogEntry {
  action: string;
  details: string;
  meta: Record<string, unknown>;
}

export type WorkflowDecision =
  | { ok: true; taskPatch: Partial<Task>; log: WorkflowLogEntry; notifications: WorkflowNotification[] }
  | { ok: false; code: 'forbidden' | 'invalid' | 'conflict'; message: string };

// ---------------------------------------------------------------------------
// Consultas
// ---------------------------------------------------------------------------

export function canWrite(role: WorkspaceRole | null | undefined): boolean {
  return role === 'Owner' || role === 'Admin' || role === 'Member';
}

/** Owner, Admin ou gerente (leadId) do projeto — nunca um Viewer. */
export function canManageProjectWorkflow(actor: Pick<WorkflowActor, 'role' | 'isLead'>): boolean {
  if (actor.role === 'Owner' || actor.role === 'Admin') return true;
  return actor.isLead && canWrite(actor.role);
}

function managerCapacity(actor: WorkflowActor): ActorCapacity {
  if (actor.role === 'Owner') return 'owner';
  if (actor.role === 'Admin') return 'admin';
  return 'manager';
}

const CAPACITY_LABEL: Record<ActorCapacity, string> = {
  assignee: 'responsável',
  requester: 'quem pediu o ajuste',
  participant: 'participante',
  manager: 'gerente do projeto',
  admin: 'Admin',
  owner: 'Proprietário',
  creator: 'criador',
  member: 'membro',
};

export function stageIndex(config: ProjectWorkflow, stageId: string | undefined): number {
  return config.stages.findIndex((s) => s.id === stageId);
}

export function findStage(config: Pick<ProjectWorkflow, 'stages'>, stageId: string | undefined): WorkflowStage | undefined {
  return config.stages.find((s) => s.id === stageId);
}

/** Pessoas cadastradas no papel da etapa, em ordem (a primeira é o titular). */
export function stageMembers(config: Pick<ProjectWorkflow, 'stages' | 'roles'>, stageId: string | undefined): string[] {
  const stage = findStage(config, stageId);
  return (stage && config.roles.find((r) => r.id === stage.roleId)?.memberIds) || [];
}

/**
 * Quem recebe a tarefa na etapa: a pessoa escolhida nesta tarefa (se ainda
 * estiver no papel) ou o titular — null se o papel estiver vazio.
 */
export function stageHolder(
  config: ProjectWorkflow,
  stageId: string | undefined,
  chosen?: TaskWorkflow['stageAssignees']
): string | null {
  const members = stageMembers(config, stageId);
  const pick = stageId ? chosen?.[stageId] : undefined;
  return pick && members.includes(pick) ? pick : members[0] ?? null;
}

/** A pessoa pode escolher quem faz esta etapa (a atual ou uma próxima) nesta tarefa? (D1) */
export function canChooseStageAssignee(
  task: Pick<Task, 'creatorId' | 'assigneeId' | 'workflow'>,
  config: ProjectWorkflow,
  stageId: string,
  actor: Pick<WorkflowActor, 'uid' | 'role' | 'isLead'>
): boolean {
  const wf = task.workflow;
  const members = stageMembers(config, stageId);
  if (!wf || wf.state === 'done' || members.length < 2 || !canWrite(actor.role)) return false;
  if (stageIndex(config, stageId) < stageIndex(config, wf.stageId)) return false;
  // Aguardando conferência (tarefas antigas), a tarefa está com quem pediu o ajuste.
  if (stageId === wf.stageId && wf.state === 'awaiting_review') return false;
  return (
    canManageProjectWorkflow(actor) ||
    task.creatorId === actor.uid ||
    task.assigneeId === actor.uid ||
    members.includes(actor.uid)
  );
}

export function isWorkflowActive(config: ProjectWorkflow | null | undefined): config is ProjectWorkflow {
  return !!config && config.enabled && config.stages.length > 0;
}

/** Progresso da tarefa no fluxo: etapas concluídas ÷ total (100% quando concluída). */
export function workflowProgress(config: ProjectWorkflow, stageId: string, state: TaskWorkflow['state']): number {
  if (state === 'done') return 100;
  const total = config.stages.length;
  const idx = Math.max(0, stageIndex(config, stageId));
  return total > 0 ? Math.round((idx / total) * 100) : 0;
}

export const WORKFLOW_STATE_LABEL: Record<TaskWorkflow['state'], string> = {
  in_progress: 'Em andamento',
  adjustment: 'Em ajuste',
  awaiting_review: 'Aguardando conferência',
  done: 'Concluída',
};

// ---------------------------------------------------------------------------
// Decisão
// ---------------------------------------------------------------------------

function deny(message: string, code: 'forbidden' | 'invalid' | 'conflict' = 'forbidden'): WorkflowDecision {
  return { ok: false, code, message };
}

function addParticipants(list: string[] | undefined, ...uids: (string | null | undefined)[]): string[] {
  const out = [...(list || [])];
  for (const uid of uids) if (uid && !out.includes(uid)) out.push(uid);
  return out;
}

function assigneeFields(uid: string | null, ctx: WorkflowContext): Partial<Task> {
  // null (e não undefined) para que a gravação limpe o responsável anterior.
  return {
    assigneeId: (uid ?? null) as unknown as string | undefined,
    assigneeName: (uid ? ctx.nameOf(uid) ?? null : null) as unknown as string | undefined,
    assigneePhoto: null as unknown as string | undefined,
  };
}

function who(uid: string | null, ctx: WorkflowContext): string {
  return uid ? ctx.nameOf(uid) || 'membro' : 'ninguém (etapa sem pessoas)';
}

// Ações em que a tarefa entra numa etapa. Ficam de fora changeStatus (a pessoa
// já escolheu a coluna), reassign e forceComplete.
const STAGE_ENTRY_ACTIONS: ReadonlySet<WorkflowActionName> = new Set<WorkflowActionName>([
  'start',
  'setStage',
  'switchWorkflow',
  'completeStage',
  'requestAdjustment',
  'completeAdjustment',
  'approveAdjustment',
  'rejectAdjustment',
]);

/**
 * Decide uma ação do fluxo sobre uma tarefa. Não grava nada: devolve o patch
 * da tarefa (inclui `workflow` com revision + 1), o registro do histórico e as
 * notificações. Quem chama confere `expectedRevision` antes.
 *
 * Quando a tarefa entra numa etapa com coluna definida, o card vai junto (D5).
 */
export function decideWorkflowAction(
  task: Task,
  config: ProjectWorkflow | null,
  action: WorkflowActionName,
  payload: WorkflowActionPayload,
  actor: WorkflowActor,
  ctx: WorkflowContext
): WorkflowDecision {
  const decision = decideStageAction(task, config, action, payload, actor, ctx);
  if (decision.ok === false || !config || !STAGE_ENTRY_ACTIONS.has(action)) return decision;
  const entered = decision.taskPatch.workflow;
  if (!entered || entered.state === 'done') return decision;

  const statusId = findStage(config, entered.stageId)?.statusId;
  const column = statusId ? ctx.statuses?.find((s) => s.id === statusId) : undefined;
  // A coluna de conclusão é só do fim do fluxo, mesmo que o marcador tenha
  // mudado de coluna depois de a etapa ser configurada.
  if (!column || column.isDone || statusKey(column.name) === statusKey(task.status)) return decision;

  const wasDone = !!ctx.doneStatus && statusKey(task.status) === statusKey(ctx.doneStatus);
  return {
    ...decision,
    taskPatch: { ...decision.taskPatch, status: column.name, ...completionPatch(wasDone, false, null, ctx.now) },
    log: {
      ...decision.log,
      details: `${decision.log.details} Card movido de "${task.status}" para "${column.name}".`,
      meta: { ...decision.log.meta, fromStatus: task.status, toStatus: column.name },
    },
  };
}

function decideStageAction(
  task: Task,
  config: ProjectWorkflow | null,
  action: WorkflowActionName,
  payload: WorkflowActionPayload,
  actor: WorkflowActor,
  ctx: WorkflowContext
): WorkflowDecision {
  if (!canWrite(actor.role)) {
    return deny('Seu papel no workspace não permite alterar tarefas.');
  }
  // Tirar a tarefa do fluxo (gerente): não depende de um fluxo ativo.
  if (action === 'switchWorkflow' && !payload.workflowId) {
    if (!canManageProjectWorkflow(actor)) {
      return deny('Só o gerente do projeto, Admins e o Proprietário trocam o fluxo da tarefa.');
    }
    if (!task.workflow) return deny('A tarefa já está sem fluxo.', 'conflict');
    return {
      ok: true,
      taskPatch: { workflow: null },
      log: {
        action: 'Fluxo: tarefa saiu do fluxo',
        details: `${actor.name} tirou a tarefa do fluxo de etapas.`,
        meta: { action, revision: (task.workflow.revision ?? 0) + 1, actorId: actor.uid, fromWorkflowId: task.workflow.workflowId },
      },
      notifications: [],
    };
  }
  if (!isWorkflowActive(config)) {
    return deny('Este projeto não tem um fluxo de etapas ativo.', 'invalid');
  }

  const isManager = canManageProjectWorkflow(actor);
  const wf = task.workflow ?? null;
  const revision = (wf?.revision ?? 0) + 1;
  const isAssignee = !!task.assigneeId && task.assigneeId === actor.uid;
  const baseMeta = { action, revision, actorId: actor.uid, configVersion: config.version };

  const nextWorkflow = (patch: Partial<TaskWorkflow>): TaskWorkflow => ({
    workflowId: config.id,
    stageId: wf?.stageId ?? config.stages[0].id,
    state: wf?.state ?? 'in_progress',
    participantIds: wf?.participantIds ?? [],
    adjustment: wf?.adjustment ?? null,
    stageAssignees: wf?.stageAssignees ?? {},
    stageEnteredAt: wf?.stageEnteredAt ?? ctx.now,
    ...patch,
    revision,
    configVersion: config.version,
  });

  const onBehalf = (capacity: ActorCapacity) =>
    capacity !== 'assignee' && capacity !== 'requester' && task.assigneeId && task.assigneeId !== actor.uid
      ? ` em nome de ${who(task.assigneeId, ctx)}`
      : '';

  // Move a tarefa para o início de uma etapa (em andamento, com o titular).
  const enterStage = (stage: WorkflowStage, participants: string[], chosen = wf?.stageAssignees ?? {}) => {
    const holder = stageHolder(config, stage.id, chosen);
    return {
      holder,
      patch: {
        ...assigneeFields(holder, ctx),
        progress: workflowProgress(config, stage.id, 'in_progress'),
        workflow: nextWorkflow({
          stageId: stage.id,
          state: 'in_progress',
          adjustment: null,
          stageAssignees: chosen,
          stageEnteredAt: ctx.now,
          participantIds: addParticipants(participants, holder),
        }),
      } as Partial<Task>,
    };
  };

  const isDone = (status: string | undefined) => !!ctx.doneStatus && statusKey(status) === statusKey(ctx.doneStatus);

  const stageVerb = (verb: string) =>
    verb === 'ajuste aprovado' ? 'aprovada após ajuste' : verb === 'ajuste feito' ? 'ajustada' : 'concluída';

  // Avança a partir de uma etapa: vai para a próxima ou conclui a tarefa.
  const advanceFrom = (fromStageId: string, participants: string[], capacity: ActorCapacity, verb: string): WorkflowDecision => {
    const idx = stageIndex(config, fromStageId);
    const from = config.stages[idx];
    const next = config.stages[idx + 1];
    const actorLabel = `${actor.name} (${CAPACITY_LABEL[capacity]})`;
    if (next) {
      const { holder, patch } = enterStage(next, participants);
      const notifications: WorkflowNotification[] =
        holder && holder !== actor.uid
          ? [{ userId: holder, title: 'Nova etapa para você', message: `"${task.title}" chegou na etapa "${next.name}".` }]
          : [];
      return {
        ok: true,
        taskPatch: patch,
        log: {
          action: `Fluxo: ${verb}`,
          details: `Etapa "${from?.name}" ${stageVerb(verb)} por ${actorLabel}${onBehalf(capacity)} — encaminhada para "${next.name}" (${who(holder, ctx)}).`,
          meta: { ...baseMeta, capacity, fromStageId, toStageId: next.id, onBehalfOfId: task.assigneeId ?? null, toAssigneeId: holder },
        },
        notifications,
      };
    }
    // Última etapa: conclui no status isDone do projeto.
    if (!ctx.doneStatus) {
      return deny('O projeto não tem um status de conclusão definido.', 'invalid');
    }
    const notifications: WorkflowNotification[] =
      task.creatorId && task.creatorId !== actor.uid
        ? [{ userId: task.creatorId, title: 'Tarefa concluída', message: `${actor.name} concluiu "${task.title}" (fim do fluxo).` }]
        : [];
    return {
      ok: true,
      taskPatch: {
        status: ctx.doneStatus,
        progress: 100,
        ...completionPatch(isDone(task.status), true, { uid: actor.uid, displayName: actor.name }, ctx.now),
        workflow: nextWorkflow({ stageId: fromStageId, state: 'done', adjustment: null, participantIds: participants }),
      },
      log: {
        action: 'Fluxo: tarefa concluída',
        details: `Etapa final "${from?.name}" ${stageVerb(verb)} por ${actorLabel}${onBehalf(capacity)}. Tarefa movida para "${ctx.doneStatus}".`,
        meta: { ...baseMeta, capacity, fromStageId, toStageId: null, onBehalfOfId: task.assigneeId ?? null, status: ctx.doneStatus },
      },
      notifications,
    };
  };

  switch (action) {
    // -----------------------------------------------------------------------
    case 'start':
    case 'setStage':
    case 'switchWorkflow': {
      // start: coloca no fluxo uma tarefa que ainda não está nele (o criador
      // da tarefa pode, para que tarefas novas entrem na etapa 1).
      // setStage: o gerente move a tarefa para qualquer etapa.
      // switchWorkflow: o gerente troca o fluxo da tarefa (recomeça na etapa 1 do novo).
      const isCreatorStart = action === 'start' && !wf && task.creatorId === actor.uid;
      if (!isManager && !isCreatorStart) {
        return deny(
          action === 'switchWorkflow'
            ? 'Só o gerente do projeto, Admins e o Proprietário trocam o fluxo da tarefa.'
            : 'Só o gerente do projeto, Admins e o Proprietário podem mover a tarefa entre etapas.'
        );
      }
      if (action === 'start' && wf) {
        return deny('A tarefa já está num fluxo.', 'conflict');
      }
      if (action === 'setStage' && wf && wf.workflowId && wf.workflowId !== config.id) {
        return deny('Etapa de outro fluxo.', 'invalid');
      }
      const switching = action === 'switchWorkflow' || (action === 'start' && !wf);
      if (action === 'switchWorkflow' && wf?.workflowId === config.id) {
        return deny('A tarefa já usa esse fluxo.', 'conflict');
      }
      const stage = payload.stageId && !switching ? findStage(config, payload.stageId) : config.stages[0];
      if (!stage) return deny('Etapa não encontrada no fluxo do projeto.', 'invalid');
      if (isDone(task.status)) {
        return deny('Reabra a tarefa antes de movê-la de etapa.', 'invalid');
      }
      const { holder, patch } = switching
        ? enterStage(stage, [], {})
        : enterStage(stage, wf?.participantIds ?? []);
      const capacity: ActorCapacity = isManager ? managerCapacity(actor) : 'creator';
      return {
        ok: true,
        taskPatch: patch,
        log: {
          action: switching ? (wf ? 'Fluxo: fluxo trocado' : 'Fluxo: tarefa iniciada') : 'Fluxo: etapa alterada',
          details: switching
            ? `Tarefa ${wf ? 'passou para o' : 'entrou no'} fluxo "${config.name}" na etapa "${stage.name}" (${who(holder, ctx)})${wf ? `, por ${actor.name}` : ''}.`
            : `${actor.name} (${CAPACITY_LABEL[capacity]}) moveu a tarefa de "${findStage(config, wf?.stageId)?.name ?? '—'}" para "${stage.name}" (${who(holder, ctx)}).`,
          meta: { ...baseMeta, capacity, workflowId: config.id, fromWorkflowId: wf?.workflowId ?? null, fromStageId: wf?.stageId ?? null, toStageId: stage.id, toAssigneeId: holder },
        },
        notifications:
          holder && holder !== actor.uid
            ? [{ userId: holder, title: 'Nova etapa para você', message: `"${task.title}" está na etapa "${stage.name}".` }]
            : [],
      };
    }

    // -----------------------------------------------------------------------
    case 'completeStage': {
      if (!wf) return deny('A tarefa não está no fluxo.', 'invalid');
      if (wf.state !== 'in_progress') {
        return deny(
          wf.state === 'done'
            ? 'A tarefa já foi concluída.'
            : wf.state === 'adjustment'
              ? 'A tarefa está em ajuste: use "Ajuste feito".'
              : 'A tarefa aguarda a conferência do ajuste.',
          'conflict'
        );
      }
      if (!isAssignee && !isManager) {
        return deny('Só o responsável pela etapa, o gerente do projeto, Admins e o Proprietário podem concluir a etapa.');
      }
      const capacity: ActorCapacity = isAssignee ? 'assignee' : managerCapacity(actor);
      return advanceFrom(wf.stageId, addParticipants(wf.participantIds, actor.uid), capacity, 'etapa concluída');
    }

    // -----------------------------------------------------------------------
    case 'requestAdjustment': {
      if (!wf) return deny('A tarefa não está no fluxo.', 'invalid');
      if (wf.state !== 'in_progress') {
        return deny('Só é possível pedir ajuste numa etapa em andamento.', 'conflict');
      }
      const isParticipant = (wf.participantIds || []).includes(actor.uid);
      if (!isAssignee && !isParticipant && !isManager) {
        return deny('Só quem já trabalhou na tarefa, o gerente do projeto, Admins e o Proprietário podem pedir ajuste.');
      }
      const note = (payload.note || '').trim();
      if (!note) return deny('Descreva o ajuste necessário.', 'invalid');
      const fromIdx = stageIndex(config, wf.stageId);
      const target = findStage(config, payload.targetStageId);
      const targetIdx = stageIndex(config, payload.targetStageId);
      if (!target || targetIdx < 0 || targetIdx >= fromIdx) {
        return deny('Escolha uma etapa anterior à atual para o ajuste.', 'invalid');
      }
      const holder = stageHolder(config, target.id, wf.stageAssignees);
      const capacity: ActorCapacity = isAssignee ? 'assignee' : isManager ? managerCapacity(actor) : 'participant';
      const adjustment: WorkflowAdjustment = {
        round: 1,
        requestedById: actor.uid,
        requestedByName: actor.name,
        fromStageId: wf.stageId,
        targetStageId: target.id,
        note,
        requestedAt: ctx.now,
        requesterCanAdvance: isAssignee || isManager,
      };
      return {
        ok: true,
        taskPatch: {
          ...assigneeFields(holder, ctx),
          workflow: nextWorkflow({
            stageId: target.id,
            state: 'adjustment',
            adjustment,
            stageEnteredAt: ctx.now,
            participantIds: addParticipants(wf.participantIds, actor.uid, holder),
          }),
        },
        log: {
          action: 'Fluxo: ajuste solicitado',
          details: `${actor.name} (${CAPACITY_LABEL[capacity]}) pediu ajuste na etapa "${target.name}" (${who(holder, ctx)}): "${note}".`,
          meta: { ...baseMeta, capacity, fromStageId: wf.stageId, toStageId: target.id, toAssigneeId: holder, round: 1 },
        },
        notifications:
          holder && holder !== actor.uid
            ? [{ userId: holder, title: 'Ajuste solicitado', message: `${actor.name} pediu ajuste em "${task.title}": ${note}` }]
            : [],
      };
    }

    // -----------------------------------------------------------------------
    case 'completeAdjustment': {
      if (!wf || wf.state !== 'adjustment' || !wf.adjustment) {
        return deny('A tarefa não está em ajuste.', 'conflict');
      }
      if (!isAssignee && !isManager) {
        return deny('Só o responsável pelo ajuste, o gerente do projeto, Admins e o Proprietário podem marcá-lo como feito.');
      }
      // D4: ajuste feito = etapa ajustada concluída; o fluxo segue normalmente
      // para a próxima etapa (não volta para quem pediu).
      const adj = wf.adjustment;
      const capacity: ActorCapacity = isAssignee ? 'assignee' : managerCapacity(actor);
      const decision = advanceFrom(wf.stageId, addParticipants(wf.participantIds, actor.uid), capacity, 'ajuste feito');
      if (decision.ok && adj.requestedById !== actor.uid && adj.requestedById !== decision.taskPatch.assigneeId) {
        decision.notifications.push({
          userId: adj.requestedById,
          title: 'Ajuste feito',
          message: `O ajuste que você pediu em "${task.title}" foi feito; a tarefa seguiu o fluxo.`,
        });
      }
      return decision;
    }

    // -----------------------------------------------------------------------
    case 'approveAdjustment':
    case 'rejectAdjustment': {
      if (!wf || wf.state !== 'awaiting_review' || !wf.adjustment) {
        return deny('A tarefa não está aguardando conferência de ajuste.', 'conflict');
      }
      const adj = wf.adjustment;
      const isRequester = adj.requestedById === actor.uid;
      if (!isRequester && !isManager) {
        return deny('Só quem pediu o ajuste, o gerente do projeto, Admins e o Proprietário podem conferi-lo.');
      }
      const capacity: ActorCapacity = isRequester ? 'requester' : managerCapacity(actor);
      const participants = addParticipants(wf.participantIds, actor.uid);

      if (action === 'approveAdjustment') {
        // Quem pediu era o responsável da etapa (ou gerente/Admin/Owner aprovando):
        // o fluxo avança. Participante que não respondia pela etapa: a tarefa
        // volta para o titular da etapa de origem, que decide se ela avança.
        if (adj.requesterCanAdvance || isManager) {
          return advanceFrom(adj.fromStageId, participants, capacity, 'ajuste aprovado');
        }
        const from = findStage(config, adj.fromStageId)!;
        const { holder, patch } = enterStage(from, participants);
        return {
          ok: true,
          taskPatch: patch,
          log: {
            action: 'Fluxo: ajuste aprovado',
            details: `Ajuste aprovado por ${actor.name} (${CAPACITY_LABEL[capacity]}). Tarefa de volta à etapa "${from.name}" com ${who(holder, ctx)}.`,
            meta: { ...baseMeta, capacity, fromStageId: adj.fromStageId, toStageId: from.id, toAssigneeId: holder, round: adj.round },
          },
          notifications:
            holder && holder !== actor.uid
              ? [{ userId: holder, title: 'Tarefa de volta para você', message: `O ajuste em "${task.title}" foi aprovado; a etapa "${from.name}" segue com você.` }]
              : [],
        };
      }

      // Reprovar: nova rodada de ajuste (mesma etapa ou outra anterior).
      const note = (payload.note || '').trim();
      if (!note) return deny('Descreva o que ainda precisa ser ajustado.', 'invalid');
      const targetId = payload.targetStageId || adj.targetStageId;
      const target = findStage(config, targetId);
      const targetIdx = stageIndex(config, targetId);
      if (!target || targetIdx >= stageIndex(config, adj.fromStageId)) {
        return deny('Escolha uma etapa anterior à etapa em que o ajuste foi pedido.', 'invalid');
      }
      const holder = stageHolder(config, target.id, wf.stageAssignees);
      const round = adj.round + 1;
      return {
        ok: true,
        taskPatch: {
          ...assigneeFields(holder, ctx),
          workflow: nextWorkflow({
            stageId: target.id,
            state: 'adjustment',
            stageEnteredAt: ctx.now,
            participantIds: addParticipants(participants, holder),
            adjustment: { ...adj, round, targetStageId: target.id, note, requestedAt: ctx.now },
          }),
        },
        log: {
          action: 'Fluxo: ajuste reprovado',
          details: `${actor.name} (${CAPACITY_LABEL[capacity]}) reprovou o ajuste (rodada ${round}) e devolveu para "${target.name}" (${who(holder, ctx)}): "${note}".`,
          meta: { ...baseMeta, capacity, fromStageId: adj.fromStageId, toStageId: target.id, toAssigneeId: holder, round },
        },
        notifications:
          holder && holder !== actor.uid
            ? [{ userId: holder, title: 'Novo ajuste solicitado', message: `${actor.name} pediu outro ajuste em "${task.title}": ${note}` }]
            : [],
      };
    }

    // -----------------------------------------------------------------------
    case 'changeStatus': {
      // Mudança de coluna no Kanban/Lista de uma tarefa do fluxo (D5/D6).
      const status = (payload.status || '').trim();
      if (!status) return deny('Status não informado.', 'invalid');
      if (statusKey(status) === statusKey(task.status)) return deny('A tarefa já está nesse status.', 'conflict');
      const wasDone = isDone(task.status);
      const willBeDone = isDone(status);

      if (willBeDone) {
        return deny('Tarefas do fluxo são concluídas pela etapa final. Use "Concluir etapa".', 'invalid');
      }
      if (wasDone) {
        // Reabrir (D6): volta para a última etapa, em andamento, com o titular dela.
        const last = config.stages[config.stages.length - 1];
        const { holder, patch } = enterStage(last, wf?.participantIds ?? []);
        return {
          ok: true,
          taskPatch: {
            ...patch,
            status,
            ...completionPatch(true, false, null, ctx.now),
          },
          log: {
            action: 'Fluxo: tarefa reaberta',
            details: `${actor.name} reabriu a tarefa (De "${task.status}" para "${status}"). Voltou para a etapa "${last.name}" com ${who(holder, ctx)}.`,
            meta: { ...baseMeta, capacity: 'member', fromStatus: task.status, toStatus: status, toStageId: last.id, toAssigneeId: holder },
          },
          notifications:
            holder && holder !== actor.uid
              ? [{ userId: holder, title: 'Tarefa reaberta', message: `${actor.name} reabriu "${task.title}"; ela voltou para a etapa "${last.name}".` }]
              : [],
        };
      }
      // Coluna comum → coluna comum: só a coluna muda; a etapa continua.
      return {
        ok: true,
        taskPatch: { status, workflow: nextWorkflow({}) },
        log: {
          action: 'Alterou status',
          details: `De "${task.status}" para "${status}"`,
          meta: { ...baseMeta, capacity: 'member', fromStatus: task.status, toStatus: status },
        },
        notifications: [],
      };
    }

    // -----------------------------------------------------------------------
    case 'reassign': {
      if (!isManager) {
        return deny('Em tarefas do fluxo, só o gerente do projeto, Admins e o Proprietário trocam o responsável.');
      }
      const next = payload.assigneeId || null;
      if (next === (task.assigneeId || null)) return deny('Essa pessoa já é a responsável.', 'conflict');
      if (next && !ctx.nameOf(next)) return deny('Responsável não é membro do workspace.', 'invalid');
      return {
        ok: true,
        taskPatch: { ...assigneeFields(next, ctx), workflow: nextWorkflow({ participantIds: addParticipants(wf?.participantIds, next) }) },
        log: {
          action: 'Alterou responsável',
          details: `De "${task.assigneeName || 'Não atribuído'}" para "${next ? ctx.nameOf(next) : 'Não atribuído'}" (${actor.name}, ${CAPACITY_LABEL[managerCapacity(actor)]}).`,
          meta: { ...baseMeta, capacity: managerCapacity(actor), fromAssigneeId: task.assigneeId ?? null, toAssigneeId: next },
        },
        notifications:
          next && next !== actor.uid
            ? [{ userId: next, title: 'Tarefa atribuída a você', message: `${actor.name} passou "${task.title}" para você.` }]
            : [],
      };
    }

    // -----------------------------------------------------------------------
    case 'setStageAssignee': {
      // Escolhe quem faz a etapa atual ou uma próxima, só nesta tarefa (D1).
      if (!wf) return deny('A tarefa não está no fluxo.', 'invalid');
      if (wf.state === 'done') return deny('A tarefa já foi concluída.', 'conflict');
      const stage = findStage(config, payload.stageId);
      if (!stage) return deny('Etapa não encontrada no fluxo do projeto.', 'invalid');
      if (stageIndex(config, stage.id) < stageIndex(config, wf.stageId)) {
        return deny('Essa etapa já passou: escolha o responsável da etapa atual ou das próximas.', 'invalid');
      }
      const isCurrent = stage.id === wf.stageId;
      if (isCurrent && wf.state === 'awaiting_review') return deny('A etapa não está em andamento.', 'conflict');
      const members = stageMembers(config, stage.id);
      if (members.length < 2) return deny('Essa etapa tem só uma pessoa cadastrada.', 'invalid');
      const next = payload.assigneeId;
      if (!next || !members.includes(next) || !ctx.nameOf(next)) {
        return deny('Escolha uma das pessoas cadastradas nesta etapa.', 'invalid');
      }
      if (!canChooseStageAssignee(task, config, stage.id, actor)) {
        return deny(
          'Só o criador da tarefa, o responsável atual, as pessoas da etapa, o gerente do projeto, Admins e o Proprietário escolhem o responsável da etapa.'
        );
      }
      const previous = isCurrent ? task.assigneeId ?? null : stageHolder(config, stage.id, wf.stageAssignees);
      // Confirmar o titular também é uma escolha: só recusa se já tinha sido feita.
      if (previous === next && wf.stageAssignees?.[stage.id] === next) return deny('Essa pessoa já é a responsável pela etapa.', 'conflict');
      const capacity: ActorCapacity = isAssignee
        ? 'assignee'
        : isManager
          ? managerCapacity(actor)
          : task.creatorId === actor.uid
            ? 'creator'
            : 'member';
      return {
        ok: true,
        taskPatch: {
          ...(isCurrent && previous !== next ? assigneeFields(next, ctx) : {}),
          workflow: nextWorkflow({
            stageAssignees: { ...wf.stageAssignees, [stage.id]: next },
            // Quem vai fazer uma próxima etapa só vira participante quando a tarefa chega nela.
            ...(isCurrent ? { participantIds: addParticipants(wf.participantIds, next) } : {}),
          }),
        },
        log: {
          action: 'Fluxo: responsável da etapa escolhido',
          details: `${actor.name} (${CAPACITY_LABEL[capacity]}) escolheu ${who(next, ctx)} para a etapa "${stage.name}" (antes: ${who(previous, ctx)}).`,
          meta: { ...baseMeta, capacity, stageId: stage.id, fromAssigneeId: previous, toAssigneeId: next },
        },
        notifications:
          isCurrent && previous !== next && next !== actor.uid
            ? [{ userId: next, title: 'Tarefa atribuída a você', message: `${actor.name} passou a etapa "${stage.name}" de "${task.title}" para você.` }]
            : [],
      };
    }

    // -----------------------------------------------------------------------
    case 'forceComplete': {
      if (!isManager) {
        return deny('Só o gerente do projeto, Admins e o Proprietário podem concluir fora do fluxo.');
      }
      if (isDone(task.status)) return deny('A tarefa já está concluída.', 'conflict');
      if (!ctx.doneStatus) return deny('O projeto não tem um status de conclusão definido.', 'invalid');
      return {
        ok: true,
        taskPatch: {
          status: ctx.doneStatus,
          progress: 100,
          ...completionPatch(false, true, { uid: actor.uid, displayName: actor.name }, ctx.now),
          workflow: nextWorkflow({ state: 'done', adjustment: null, participantIds: addParticipants(wf?.participantIds, actor.uid) }),
        },
        log: {
          action: 'Fluxo: concluída fora do fluxo',
          details: `${actor.name} (${CAPACITY_LABEL[managerCapacity(actor)]}) concluiu a tarefa sem passar pelas etapas restantes (estava em "${findStage(config, wf?.stageId)?.name ?? '—'}").`,
          meta: { ...baseMeta, capacity: managerCapacity(actor), fromStageId: wf?.stageId ?? null, status: ctx.doneStatus },
        },
        notifications: [],
      };
    }
  }
  return deny('Ação desconhecida.', 'invalid');
}

// ---------------------------------------------------------------------------
// Configuração
// ---------------------------------------------------------------------------

/**
 * Etapas prontas para gravar: descarta a coluna que não existe mais no projeto
 * ou que é a de conclusão (reservada à última etapa).
 */
export function normalizeStages(stages: WorkflowStage[], statuses: Pick<StatusItem, 'id' | 'isDone'>[]): WorkflowStage[] {
  const valid = new Set(statuses.filter((s) => !s.isDone).map((s) => s.id));
  return (Array.isArray(stages) ? stages : []).map((s) => ({
    id: String(s?.id ?? ''),
    name: String(s?.name ?? '').trim(),
    roleId: String(s?.roleId ?? ''),
    ...(s?.statusId && valid.has(s.statusId) ? { statusId: s.statusId } : {}),
  }));
}

export interface WorkflowConfigInput {
  name: string;
  enabled: boolean;
  stages: WorkflowStage[];
  roles: { id: string; name: string; memberIds: string[] }[];
}

/**
 * Valida uma configuração antes de salvar. `writerIds`: membros do workspace
 * que podem editar tarefas (Owner, Admin, Member). `openTaskStageIds`: etapas
 * com tarefas em andamento no projeto (não podem ser removidas).
 */
export function validateWorkflowConfig(
  input: WorkflowConfigInput,
  opts: { writerIds: Set<string>; openTaskStageIds?: Map<string, number>; hasDoneStatus: boolean }
): string[] {
  const errors: string[] = [];
  const stages = Array.isArray(input.stages) ? input.stages : [];
  const roles = Array.isArray(input.roles) ? input.roles : [];

  if (!input.name?.trim()) errors.push('Dê um nome ao fluxo.');
  if (input.enabled && stages.length === 0) errors.push('O fluxo precisa de pelo menos uma etapa.');
  if (input.enabled && !opts.hasDoneStatus) errors.push('O projeto precisa de um status de conclusão para usar o fluxo.');

  const roleIds = new Set<string>();
  for (const r of roles) {
    if (!r?.id || roleIds.has(r.id)) errors.push('Há papéis com identificador repetido ou vazio.');
    roleIds.add(r?.id);
    if (!r?.name?.trim()) errors.push('Todo papel precisa de um nome.');
    const seen = new Set<string>();
    for (const uid of r?.memberIds || []) {
      if (seen.has(uid)) errors.push(`A etapa "${r.name}" tem a mesma pessoa duas vezes.`);
      seen.add(uid);
      if (!opts.writerIds.has(uid)) {
        errors.push(`A etapa "${r.name}" inclui alguém que não é membro com permissão de edição.`);
      }
    }
  }

  const stageIds = new Set<string>();
  for (const s of stages) {
    if (!s?.id || stageIds.has(s.id)) errors.push('Há etapas com identificador repetido ou vazio.');
    stageIds.add(s?.id);
    if (!s?.name?.trim()) errors.push('Toda etapa precisa de um nome.');
    if (!roleIds.has(s?.roleId)) errors.push(`A etapa "${s?.name || '?'}" precisa de um papel válido.`);
  }

  for (const [stageId, count] of opts.openTaskStageIds ?? []) {
    if (!stageIds.has(stageId) && count > 0) {
      errors.push(`Uma etapa removida ainda tem ${count} tarefa(s) em andamento. Mova-as antes de removê-la.`);
    }
  }

  return [...new Set(errors)];
}

export interface HolderTransfer {
  taskId: string;
  roleId: string;
  fromUid: string;
  toUid: string | null;
}

/**
 * D1: quando o titular de uma etapa muda, as tarefas abertas (em andamento ou
 * em ajuste) nessa etapa que estavam com o titular anterior passam
 * para o novo. Tarefas aguardando conferência (estão com quem pediu o ajuste)
 * e as reatribuídas manualmente a outra pessoa não mudam.
 *
 * Com responsável escolhido na própria tarefa, a escolha vale enquanto a pessoa
 * estiver no papel; se ela sair, a tarefa passa para o titular.
 */
export function planHolderTransfers(
  prev: Pick<ProjectWorkflow, 'roles' | 'stages'> | null,
  next: Pick<ProjectWorkflow, 'id' | 'roles' | 'stages'>,
  tasks: Pick<Task, 'id' | 'assigneeId' | 'workflow'>[]
): HolderTransfer[] {
  if (!prev) return [];
  const transfers: HolderTransfer[] = [];
  // Compara por etapa (não pelo id do papel): vale também quando um papel que
  // era de várias etapas foi separado.
  for (const stage of next.stages) {
    const prevMembers = stageMembers(prev, stage.id);
    const members = stageMembers(next, stage.id);
    const before = prevMembers[0] ?? null;
    const after = members[0] ?? null;
    for (const t of tasks) {
      const wf = t.workflow;
      if (!wf || wf.workflowId !== next.id || (wf.state !== 'in_progress' && wf.state !== 'adjustment')) continue;
      if (wf.stageId !== stage.id) continue;
      const chosen = wf.stageAssignees?.[stage.id];
      if (chosen && members.includes(chosen)) continue;
      const from = chosen && prevMembers.includes(chosen) ? chosen : before;
      if (!from || from === after || t.assigneeId !== from) continue;
      transfers.push({ taskId: t.id, roleId: stage.roleId, fromUid: from, toUid: after });
    }
  }
  return transfers;
}

/**
 * Deixa cada etapa com o seu próprio grupo de pessoas (um papel por etapa, com
 * o nome dela), como a tela de configuração mostra. Papel usado por mais de uma
 * etapa é copiado com as mesmas pessoas; papel sem etapa é descartado.
 */
export function peoplePerStage(
  config: Pick<ProjectWorkflow, 'stages' | 'roles'>,
  newId: (prefix: string) => string
): Pick<ProjectWorkflow, 'stages' | 'roles'> {
  const used = new Set<string>();
  const roles: ProjectWorkflow['roles'] = [];
  const stages = config.stages.map((stage, i) => {
    const role = config.roles.find((r) => r.id === stage.roleId);
    const id = role && !used.has(role.id) ? role.id : newId('rol');
    used.add(id);
    roles.push({ id, name: stage.name.trim() || `Etapa ${i + 1}`, memberIds: [...(role?.memberIds ?? [])] });
    return { ...stage, roleId: id };
  });
  return { stages, roles };
}

/** Contagem de tarefas abertas (não concluídas) por etapa de um fluxo. */
export function openTasksByStage(tasks: Pick<Task, 'workflow'>[], workflowId: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const t of tasks) {
    if (!t.workflow || t.workflow.workflowId !== workflowId || t.workflow.state === 'done') continue;
    out.set(t.workflow.stageId, (out.get(t.workflow.stageId) ?? 0) + 1);
  }
  return out;
}

/** Modelo inicial sugerido ao configurar o fluxo de um projeto (editável). */
export function buildWorkflowTemplate(newId: (prefix: string) => string): Pick<ProjectWorkflow, 'stages' | 'roles'> {
  // Um papel por etapa: cada etapa tem as próprias pessoas (ver peoplePerStage).
  const names = ['Pauta/Estratégia', 'Redação', 'Design', 'Revisão', 'Aprovação', 'Aprovação final'];
  const roles = names.map((name) => ({ id: newId('rol'), name, memberIds: [] as string[] }));
  return {
    roles,
    stages: names.map((name, i) => ({ id: newId('stg'), name, roleId: roles[i].id })),
  };
}

