import type { PriorityLevel, Project, StatusItem, Subtask, Task } from '../../src/types';
import { isDoneStatus, resolveProjectStatuses } from '../../src/utils/statusUtils';
import {
  getProjectsByWorkspace,
  getStatusesByWorkspace,
  getTaskById,
} from '../dataAccess';
import { getWorkspaceRole } from '../workspaceAuthz';

/**
 * Geração do resumo diário de UM usuário a partir dos dados reais do Firestore.
 * Não conhece template nem provedor de e-mail — devolve apenas a estrutura
 * `DailyDigest`, consumida por template.ts (HTML/texto) e scheduler.ts (envio).
 *
 * Isolamento entre usuários: só entram itens cujo `assigneeId` é o próprio
 * usuário E cujo workspace ainda tem o usuário como membro. A filtragem por
 * `assigneeId` é repetida dentro de buildDailyDigest (função pura) para que
 * nenhuma consulta mais ampla no futuro consiga vazar itens de outra pessoa.
 */

// Fuso usado para decidir "hoje" e o horário de envio. As datas de vencimento
// são datas de calendário ("YYYY-MM-DD", ver src/utils/dateUtils.ts) e o
// servidor (Render) roda em UTC, então "hoje" precisa ser calculado neste fuso.
export const DIGEST_TIMEZONE = 'America/Sao_Paulo';

// Janela da seção "Próximos itens" (dias após hoje).
export const UPCOMING_WINDOW_DAYS = 7;

// Status de subtarefa é fixo no modelo atual ('Pendente' | 'Concluído') — ver
// dataAccess.syncSubtaskStats e dbService.toggleSubtask.
const SUBTASK_DONE_STATUS: Subtask['status'] = 'Concluído';

const PRIORITY_RANK: Record<PriorityLevel, number> = { Urgente: 0, Alta: 1, Média: 2, Baixa: 3 };

export interface DigestItem {
  kind: 'task' | 'subtask';
  id: string;
  // Tarefa a abrir no Prisma (a própria tarefa ou a tarefa-pai da subtarefa).
  taskId: string;
  workspaceId: string;
  title: string;
  parentTaskTitle?: string;
  projectName: string;
  projectColor?: string;
  status: string;
  priority?: PriorityLevel;
  dueDate?: string; // YYYY-MM-DD; ausente quando não há prazo definido
  daysOverdue: number; // 0 quando não está atrasado
  progress?: number;
  subtasksCount?: number;
  completedSubtasksCount?: number;
}

export interface DailyDigest {
  userId: string;
  date: string; // YYYY-MM-DD no DIGEST_TIMEZONE
  overdue: DigestItem[];
  dueToday: DigestItem[];
  upcoming: DigestItem[];
  // Demais itens em aberto (prazo além da janela de próximos ou sem prazo).
  // Complementa as seções acima: nenhum item aparece em duas listas.
  openItems: DigestItem[];
  totals: {
    assignedTasks: number;
    completedTasks: number;
    openTasks: number;
    completionRate: number; // 0..100
    openSubtasks: number;
    completedSubtasks: number;
    openWithoutDueDate: number;
  };
}

export interface BuildDailyDigestInput {
  userId: string;
  today: string; // YYYY-MM-DD
  tasks: Task[];
  subtasks: Subtask[];
  // Tarefas-pai das subtarefas (podem ter outro responsável).
  parentTasks: Task[];
  projects: Project[];
  statusesByWorkspace: Record<string, StatusItem[]>;
}

/** Data de calendário (YYYY-MM-DD) de `now` no fuso informado. */
export function toCalendarDateKey(now: Date, timeZone: string = DIGEST_TIMEZONE): string {
  // en-CA formata como YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/** Hora (0-23) de `now` no fuso informado. */
export function getHourInTimeZone(now: Date, timeZone: string = DIGEST_TIMEZONE): number {
  const hour = new Intl.DateTimeFormat('en-US', { timeZone, hour: '2-digit', hourCycle: 'h23' }).format(now);
  return Number(hour) % 24;
}

/**
 * Indica se `now` cai num dia útil (segunda a sexta) no fuso informado. O
 * servidor roda em UTC: domingo 22h em São Paulo já é segunda-feira em UTC.
 */
export function isBusinessDay(now: Date, timeZone: string = DIGEST_TIMEZONE): boolean {
  const weekday = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short' }).format(now);
  return weekday !== 'Sat' && weekday !== 'Sun';
}

function addDays(dateKey: string, days: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

function daysBetween(fromKey: string, toKey: string): number {
  const [fy, fm, fd] = fromKey.split('-').map(Number);
  const [ty, tm, td] = toKey.split('-').map(Number);
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86_400_000);
}

/** Normaliza dueDate para YYYY-MM-DD; undefined quando ausente/inválido. */
export function normalizeDueDate(value: string | undefined | null): string | undefined {
  if (!value || typeof value !== 'string') return undefined;
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(value.trim());
  return match ? match[1] : undefined;
}

function compareItems(a: DigestItem, b: DigestItem): number {
  // Itens sem prazo vão para o fim.
  const byDue = a.dueDate && b.dueDate ? a.dueDate.localeCompare(b.dueDate) : a.dueDate ? -1 : b.dueDate ? 1 : 0;
  return (
    byDue ||
    (PRIORITY_RANK[a.priority ?? 'Baixa'] ?? 9) - (PRIORITY_RANK[b.priority ?? 'Baixa'] ?? 9) ||
    a.title.localeCompare(b.title, 'pt-BR')
  );
}

/**
 * Monta o resumo a partir de dados já carregados. Função pura (testável sem
 * Firestore). Conclusão de tarefa vem SEMPRE do marcador `isDone` dos status
 * do projeto da tarefa (resolveProjectStatuses + isDoneStatus), nunca de nomes fixos.
 */
export function buildDailyDigest(input: BuildDailyDigestInput): DailyDigest {
  const { userId, today } = input;
  const upcomingLimit = addDays(today, UPCOMING_WINDOW_DAYS);

  const projectsById = new Map(input.projects.map((p) => [p.id, p]));
  const parentById = new Map([...input.parentTasks, ...input.tasks].map((t) => [t.id, t]));

  // Status são por projeto: cada tarefa é avaliada na lista do próprio projeto.
  const statusListCache = new Map<string, StatusItem[]>();
  const statusesFor = (workspaceId: string, projectId: string): StatusItem[] => {
    const key = `${workspaceId}/${projectId}`;
    let list = statusListCache.get(key);
    if (!list) {
      const wsTasks = [...parentById.values()].filter((t) => t.workspaceId === workspaceId);
      list = resolveProjectStatuses(input.statusesByWorkspace[workspaceId] ?? [], wsTasks, workspaceId, projectId);
      statusListCache.set(key, list);
    }
    return list;
  };
  const taskIsDone = (t: Task) => isDoneStatus(statusesFor(t.workspaceId, t.projectId), t.status);

  const project = (projectId: string, workspaceId: string) => {
    const p = projectsById.get(projectId);
    return p && p.workspaceId === workspaceId ? p : undefined;
  };

  // Defesa em profundidade: nunca considerar itens de outro responsável.
  const myTasks = input.tasks.filter((t) => t.assigneeId === userId);
  const mySubtasks = input.subtasks.filter((s) => s.assigneeId === userId);

  const overdue: DigestItem[] = [];
  const dueToday: DigestItem[] = [];
  const upcoming: DigestItem[] = [];
  const openItems: DigestItem[] = [];
  let completedTasks = 0;
  let openWithoutDueDate = 0;
  let openSubtasks = 0;
  let completedSubtasks = 0;

  const classify = (item: DigestItem) => {
    if (!item.dueDate) {
      openWithoutDueDate += 1;
      openItems.push(item);
    } else if (item.dueDate < today) overdue.push(item);
    else if (item.dueDate === today) dueToday.push(item);
    else if (item.dueDate <= upcomingLimit) upcoming.push(item);
    else openItems.push(item);
  };

  for (const task of myTasks) {
    if (taskIsDone(task)) {
      completedTasks += 1;
      continue;
    }
    const p = project(task.projectId, task.workspaceId);
    const projectName = p?.name ?? 'Sem projeto';
    const subtasksCount = task.subtasksCount ?? 0;
    const completedSubtasksCount = task.completedSubtasksCount ?? 0;
    const progress = typeof task.progress === 'number' ? task.progress : 0;
    const dueDate = normalizeDueDate(task.dueDate);
    classify({
      kind: 'task',
      id: task.id,
      taskId: task.id,
      workspaceId: task.workspaceId,
      title: task.title,
      projectName,
      projectColor: p?.color,
      status: task.status,
      priority: task.priority,
      dueDate,
      daysOverdue: dueDate && dueDate < today ? daysBetween(dueDate, today) : 0,
      progress,
      subtasksCount,
      completedSubtasksCount,
    });
  }

  for (const sub of mySubtasks) {
    const parent = parentById.get(sub.taskId);
    // Subtarefa órfã, de outro workspace ou cuja tarefa-pai já foi concluída não entra.
    if (!parent || parent.workspaceId !== sub.workspaceId || taskIsDone(parent)) continue;
    if (sub.status === SUBTASK_DONE_STATUS) {
      completedSubtasks += 1;
      continue;
    }
    openSubtasks += 1;
    const dueDate = normalizeDueDate(sub.dueDate);
    const p = project(parent.projectId, parent.workspaceId);
    classify({
      kind: 'subtask',
      id: sub.id,
      taskId: parent.id,
      workspaceId: parent.workspaceId,
      title: sub.title,
      parentTaskTitle: parent.title,
      projectName: p?.name ?? 'Sem projeto',
      projectColor: p?.color,
      status: sub.status,
      priority: sub.priority ?? parent.priority,
      dueDate,
      daysOverdue: dueDate && dueDate < today ? daysBetween(dueDate, today) : 0,
    });
  }

  overdue.sort(compareItems);
  dueToday.sort(compareItems);
  upcoming.sort(compareItems);
  openItems.sort(compareItems);

  const assignedTasks = myTasks.length;
  return {
    userId,
    date: today,
    overdue,
    dueToday,
    upcoming,
    openItems,
    totals: {
      assignedTasks,
      completedTasks,
      openTasks: assignedTasks - completedTasks,
      completionRate: assignedTasks > 0 ? Math.round((completedTasks / assignedTasks) * 100) : 0,
      openSubtasks,
      completedSubtasks,
      openWithoutDueDate,
    },
  };
}

/** Indica se há algo pendente para o usuário (resumo vazio não é enviado). */
export function hasPendingWork(digest: DailyDigest): boolean {
  return digest.totals.openTasks > 0 || digest.totals.openSubtasks > 0;
}

/**
 * Carrega do Firestore apenas os dados do usuário informado e monta o resumo.
 * Itens de workspaces dos quais o usuário não é (mais) membro são descartados.
 */
export async function generateDailyDigestForUser(
  firestore: FirebaseFirestore.Firestore,
  userId: string,
  now: Date = new Date()
): Promise<DailyDigest> {
  const [taskSnap, subtaskSnap] = await Promise.all([
    firestore.collection('tasks').where('assigneeId', '==', userId).get(),
    firestore.collection('subtasks').where('assigneeId', '==', userId).get(),
  ]);
  const allTasks = taskSnap.docs.map((d) => ({ id: d.id, ...d.data() }) as Task);
  const allSubtasks = subtaskSnap.docs.map((d) => ({ id: d.id, ...d.data() }) as Subtask);

  const workspaceIds = [...new Set([...allTasks, ...allSubtasks].map((i) => i.workspaceId).filter(Boolean))];
  const roles = await Promise.all(workspaceIds.map((ws) => getWorkspaceRole(firestore, ws, userId)));
  const memberWorkspaces = new Set(workspaceIds.filter((_, i) => roles[i] !== null));

  const tasks = allTasks.filter((t) => memberWorkspaces.has(t.workspaceId));
  const subtasks = allSubtasks.filter((s) => memberWorkspaces.has(s.workspaceId));

  const knownTaskIds = new Set(tasks.map((t) => t.id));
  const missingParentIds = [...new Set(subtasks.map((s) => s.taskId))].filter((id) => !knownTaskIds.has(id));
  const parentTasks = (await Promise.all(missingParentIds.map((id) => getTaskById(firestore, id)))).filter(
    (t): t is Task => !!t && memberWorkspaces.has(t.workspaceId)
  );

  const wsList = [...memberWorkspaces];
  const [projectLists, statusLists] = await Promise.all([
    Promise.all(wsList.map((ws) => getProjectsByWorkspace(firestore, ws))),
    Promise.all(wsList.map((ws) => getStatusesByWorkspace(firestore, ws))),
  ]);

  return buildDailyDigest({
    userId,
    today: toCalendarDateKey(now),
    tasks,
    subtasks,
    parentTasks,
    projects: projectLists.flat(),
    statusesByWorkspace: Object.fromEntries(wsList.map((ws, i) => [ws, statusLists[i]])),
  });
}
