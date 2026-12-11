/**
 * Sprints (P-006) — regras de decisão, sem acesso a banco.
 *
 * Usado pelo servidor (rotas do Express, via server/sprints) e pelo modo local
 * do app (sem Firebase). Cada operação recebe o que já foi lido (sprint,
 * tarefas, quem está agindo) e devolve o que gravar ou o motivo da recusa.
 *
 * Decisões:
 *  S1  A sprint é só planejamento: as demandas são tarefas reais dos projetos
 *      com `task.sprintId` = id da sprint. Nada da tarefa é copiado para a sprint.
 *  S2  Uma tarefa está em no máximo uma sprint. Adicionar uma tarefa que já
 *      está em outra sprint é recusado: para isso existe "transferir".
 *  S3  Ver sprints: qualquer membro do workspace. Criar: Member, Admin, Owner.
 *      Organizar (editar, demandas, encerrar, reabrir, excluir): o criador da
 *      sprint, Admins e o Proprietário (e nunca Viewer).
 *  S4  Remover da sprint só limpa o vínculo; excluir a sprint só limpa os
 *      vínculos das tarefas dela. Tarefa nenhuma é apagada ou copiada.
 *  S5  Transferir move o vínculo de uma sprint para outra (a tarefa é a mesma).
 *      Só tarefas não concluídas são transferidas; o destino não pode estar encerrado.
 *  S6  Uma demanda de projeto que ainda não estava na sprint inclui esse
 *      projeto entre os projetos envolvidos.
 *  S7  Fase: encerrada (closedAt) > planejada (antes do início) > em andamento.
 *      Não há dias fixos: as datas são do criador.
 */
import type { Sprint, SprintPhase, Task, WorkspaceRole } from '../types/index.ts';
import { isCalendarDateBefore, parseCalendarDate } from './dateUtils.ts';

export interface SprintActor {
  uid: string;
  name: string;
  role: WorkspaceRole | null;
}

export type SprintErrorCode = 'forbidden' | 'invalid' | 'conflict' | 'not_found';
export interface SprintDenied {
  ok: false;
  code: SprintErrorCode;
  message: string;
}
export const SPRINT_ERROR_STATUS: Record<SprintErrorCode, number> = {
  forbidden: 403,
  invalid: 400,
  conflict: 409,
  not_found: 404,
};

const deny = (message: string, code: SprintErrorCode = 'forbidden'): SprintDenied => ({ ok: false, code, message });

// Registro no histórico da tarefa.
export interface SprintLogDraft {
  taskId: string;
  action: string;
  details: string;
}

// ---------------------------------------------------------------------------
// Fase, permissões e indicadores
// ---------------------------------------------------------------------------

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Hoje como data de calendário local "YYYY-MM-DD". */
export function todayKey(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function sprintPhase(sprint: Pick<Sprint, 'startDate' | 'closedAt'>, today: string = todayKey()): SprintPhase {
  if (sprint.closedAt) return 'closed';
  if (sprint.startDate && today < sprint.startDate) return 'planned';
  return 'active';
}

/** Em andamento e já passou da data de encerramento (falta encerrar). */
export function isSprintPastEnd(sprint: Pick<Sprint, 'endDate' | 'closedAt'>, today: string = todayKey()): boolean {
  return !sprint.closedAt && !!sprint.endDate && today > sprint.endDate;
}

export const SPRINT_PHASE_LABEL: Record<SprintPhase, string> = {
  planned: 'Planejada',
  active: 'Em andamento',
  closed: 'Encerrada',
};

export function canCreateSprint(role: WorkspaceRole | null | undefined): boolean {
  return role === 'Owner' || role === 'Admin' || role === 'Member';
}

export function canManageSprint(sprint: Pick<Sprint, 'creatorId'>, actor: Pick<SprintActor, 'uid' | 'role'>): boolean {
  if (!canCreateSprint(actor.role)) return false;
  return actor.role === 'Owner' || actor.role === 'Admin' || sprint.creatorId === actor.uid;
}

export interface SprintMetrics {
  total: number;
  done: number;
  pending: number;
  overdue: number;
  progress: number; // 0..100
}

/** Indicadores calculados das tarefas reais (S1): nunca guardados na sprint. */
export function sprintMetrics(tasks: Task[], isDone: (task: Task) => boolean, today: Date = new Date()): SprintMetrics {
  const total = tasks.length;
  const done = tasks.filter(isDone).length;
  const overdue = tasks.filter((t) => !isDone(t) && !!t.dueDate && isCalendarDateBefore(t.dueDate, today)).length;
  return {
    total,
    done,
    pending: total - done,
    overdue,
    progress: total > 0 ? Math.round((done / total) * 100) : 0,
  };
}

export function formatSprintPeriod(sprint: Pick<Sprint, 'startDate' | 'endDate'>): string {
  if (!sprint.startDate || !sprint.endDate) return '';
  const sameYear = sprint.startDate.slice(0, 4) === sprint.endDate.slice(0, 4);
  const opts: Intl.DateTimeFormatOptions = sameYear
    ? { day: '2-digit', month: '2-digit' }
    : { day: '2-digit', month: '2-digit', year: 'numeric' };
  const fmt = (d: string) => parseCalendarDate(d).toLocaleDateString('pt-BR', opts);
  return `${fmt(sprint.startDate)} – ${fmt(sprint.endDate)}`;
}

// ---------------------------------------------------------------------------
// Criação e edição
// ---------------------------------------------------------------------------

export interface SprintInput {
  name: string;
  description?: string;
  startDate: string;
  endDate: string;
  participantIds?: string[];
  projectIds?: string[];
}

export type SprintFields = Pick<Sprint, 'name' | 'description' | 'startDate' | 'endDate' | 'participantIds' | 'projectIds'>;

/**
 * Valida e normaliza os campos editáveis. Participantes precisam ser membros
 * do workspace e projetos precisam existir nele (ids de fora são recusados).
 */
export function validateSprintInput(
  input: Partial<SprintInput> | null | undefined,
  ctx: { memberIds: Set<string>; projectIds: Set<string> }
): { ok: true; value: SprintFields } | { ok: false; code: 'invalid'; message: string; errors: string[] } {
  const errors: string[] = [];
  const name = typeof input?.name === 'string' ? input.name.trim() : '';
  const description = typeof input?.description === 'string' ? input.description.trim() : '';
  const startDate = typeof input?.startDate === 'string' ? input.startDate : '';
  const endDate = typeof input?.endDate === 'string' ? input.endDate : '';
  const uniq = (v: unknown) =>
    Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && x.length > 0))] : [];
  const participantIds = uniq(input?.participantIds);
  const projectIds = uniq(input?.projectIds);

  if (!name) errors.push('Informe o nome da sprint.');
  if (name.length > 120) errors.push('O nome da sprint pode ter no máximo 120 caracteres.');
  if (description.length > 2000) errors.push('O objetivo pode ter no máximo 2.000 caracteres.');
  if (!DATE_RE.test(startDate) || !DATE_RE.test(endDate)) errors.push('Informe as datas de início e de encerramento.');
  else if (endDate < startDate) errors.push('O encerramento não pode ser antes do início.');
  if (projectIds.length === 0) errors.push('Selecione pelo menos um projeto.');
  if (participantIds.some((id) => !ctx.memberIds.has(id))) errors.push('Há participantes que não são membros do workspace.');
  if (projectIds.some((id) => !ctx.projectIds.has(id))) errors.push('Há projetos que não existem neste workspace.');

  if (errors.length) return { ok: false, code: 'invalid', message: errors[0], errors };
  return { ok: true, value: { name, description, startDate, endDate, participantIds, projectIds } };
}

// ---------------------------------------------------------------------------
// Vínculos sprint ↔ tarefa
// ---------------------------------------------------------------------------

export interface SprintLinkPlan {
  ok: true;
  // Tarefas cujo sprintId muda para `sprintId` (null = sai da sprint).
  taskIds: string[];
  sprintId: string | null;
  // Projetos a incluir nos projetos envolvidos da sprint de destino (S6).
  addProjectIds: string[];
  logs: SprintLogDraft[];
}

const missingProjects = (sprint: Sprint, tasks: Task[]) =>
  [...new Set(tasks.map((t) => t.projectId))].filter((pid) => !(sprint.projectIds || []).includes(pid));

/** Adicionar tarefas (novas ou existentes) à sprint (S2, S3, S6). */
export function planLinkTasks(
  sprint: Sprint,
  tasks: Task[],
  actor: SprintActor,
  opts: { today?: string; sprintNameOf?: (id: string) => string | undefined } = {}
): SprintLinkPlan | SprintDenied {
  if (!canManageSprint(sprint, actor)) {
    return deny('Só quem criou a sprint, Admins e o Proprietário podem organizar as demandas dela.');
  }
  if (sprintPhase(sprint, opts.today) === 'closed') {
    return deny('Esta sprint está encerrada. Reabra-a para adicionar demandas.', 'conflict');
  }
  if (tasks.length === 0) return deny('Selecione ao menos uma tarefa.', 'invalid');
  for (const t of tasks) {
    if (t.workspaceId !== sprint.workspaceId) return deny('A tarefa não pertence a este workspace.', 'invalid');
    if (t.sprintId && t.sprintId !== sprint.id) {
      const other = opts.sprintNameOf?.(t.sprintId);
      return deny(
        `"${t.title}" já está ${other ? `na sprint "${other}"` : 'em outra sprint'}. Use "Mover para outra sprint" a partir dela.`,
        'conflict'
      );
    }
  }
  // Já vinculadas a esta sprint: nada a fazer (operação idempotente).
  const toLink = tasks.filter((t) => t.sprintId !== sprint.id);
  return {
    ok: true,
    taskIds: toLink.map((t) => t.id),
    sprintId: sprint.id,
    addProjectIds: missingProjects(sprint, toLink),
    logs: toLink.map((t) => ({
      taskId: t.id,
      action: 'Adicionou à sprint',
      details: `${actor.name} adicionou a tarefa à sprint "${sprint.name}".`,
    })),
  };
}

/** Remover da sprint: só o vínculo (S4). */
export function planUnlinkTask(sprint: Sprint, task: Task, actor: SprintActor): SprintLinkPlan | SprintDenied {
  if (!canManageSprint(sprint, actor)) {
    return deny('Só quem criou a sprint, Admins e o Proprietário podem remover demandas dela.');
  }
  if (task.sprintId !== sprint.id) return deny('Esta tarefa não está nesta sprint.', 'conflict');
  return {
    ok: true,
    taskIds: [task.id],
    sprintId: null,
    addProjectIds: [],
    logs: [
      {
        taskId: task.id,
        action: 'Removeu da sprint',
        details: `${actor.name} removeu a tarefa da sprint "${sprint.name}". A tarefa continua no projeto.`,
      },
    ],
  };
}

/** Transferir tarefas não concluídas de uma sprint para outra (S5). */
export function planTransferTasks(
  from: Sprint,
  to: Sprint,
  tasks: Task[],
  actor: SprintActor,
  isDone: (task: Task) => boolean,
  opts: { today?: string } = {}
): SprintLinkPlan | SprintDenied {
  if (from.id === to.id) return deny('Escolha uma sprint diferente da atual.', 'invalid');
  if (from.workspaceId !== to.workspaceId) return deny('As sprints são de workspaces diferentes.', 'invalid');
  if (!canManageSprint(from, actor) || !canManageSprint(to, actor)) {
    return deny('Para transferir, você precisa poder organizar as duas sprints (criador, Admin ou Proprietário).');
  }
  if (sprintPhase(to, opts.today) === 'closed') {
    return deny(`A sprint "${to.name}" está encerrada. Escolha uma sprint planejada ou em andamento.`, 'conflict');
  }
  if (tasks.length === 0) return deny('Selecione ao menos uma tarefa.', 'invalid');
  for (const t of tasks) {
    if (t.sprintId !== from.id) return deny(`"${t.title}" não está mais nesta sprint. Atualize a página.`, 'conflict');
    if (isDone(t)) return deny(`"${t.title}" já foi concluída e fica registrada nesta sprint.`, 'invalid');
  }
  return {
    ok: true,
    taskIds: tasks.map((t) => t.id),
    sprintId: to.id,
    addProjectIds: missingProjects(to, tasks),
    logs: tasks.map((t) => ({
      taskId: t.id,
      action: 'Transferiu de sprint',
      details: `${actor.name} transferiu a tarefa da sprint "${from.name}" para "${to.name}".`,
    })),
  };
}

/** Encerrar ou reabrir: só o organizador. */
export function checkSprintLifecycle(
  sprint: Sprint,
  actor: SprintActor,
  action: 'close' | 'reopen' | 'update' | 'delete'
): SprintDenied | null {
  if (!canManageSprint(sprint, actor)) {
    const verb = { close: 'encerrar', reopen: 'reabrir', update: 'editar', delete: 'excluir' }[action];
    return deny(`Só quem criou a sprint, Admins e o Proprietário podem ${verb} esta sprint.`);
  }
  if (action === 'close' && sprint.closedAt) return deny('Esta sprint já está encerrada.', 'conflict');
  if (action === 'reopen' && !sprint.closedAt) return deny('Esta sprint não está encerrada.', 'conflict');
  return null;
}

export const newSprintId = () => `sprint_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
