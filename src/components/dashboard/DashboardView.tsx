import React, { useMemo, useState } from 'react';
import { useWorkspace } from '../../contexts/WorkspaceContext.tsx';
import { useAuth } from '../../contexts/AuthContext.tsx';
import { Task, Project } from '../../types/index.ts';
import { useTaskStatuses } from '../../hooks/useTaskStatuses.ts';
import { formatCalendarDate, isCalendarDateBefore, parseCalendarDate } from '../../utils/dateUtils.ts';
import { PriorityBadge, StatusBadge } from '../ui/Badge.tsx';
import { Avatar } from '../ui/Avatar.tsx';
import { ProgressBar } from '../ui/ProgressBar.tsx';
import { Conexoes } from '../ui/Conexoes.tsx';
import {
  FolderKanban,
  Check,
  Plus,
  AlertTriangle,
  CalendarClock,
  UserX,
  ChevronDown,
  ChevronRight,
  CalendarDays,
} from 'lucide-react';

interface DashboardViewProps {
  onSelectTask: (task: Task) => void;
  onSelectProject: (project: Project) => void;
  onOpenNewTaskModal: () => void;
}

// Converte um timestamp ISO em texto de tempo relativo (pt-BR), ex.: "Há 12 min"
function formatRelativeTime(dateString: string): string {
  const diffMs = Date.now() - new Date(dateString).getTime();
  const diffMin = Math.floor(diffMs / 60000);

  if (diffMin < 1) return 'Agora mesmo';
  if (diffMin < 60) return `Há ${diffMin} min`;

  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `Há ${diffHours} hora${diffHours > 1 ? 's' : ''}`;

  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 30) return `Há ${diffDays} dia${diffDays > 1 ? 's' : ''}`;

  const diffMonths = Math.floor(diffDays / 30);
  return `Há ${diffMonths} mês${diffMonths > 1 ? 'es' : ''}`;
}

// Prazo como data de calendário local (YYYY-MM-DD), comparado com hoje.
type DueKind = 'overdue' | 'today' | 'upcoming' | 'none';
function dueKind(dueDate: string | undefined, today: Date): DueKind {
  if (!dueDate) return 'none';
  const d = parseCalendarDate(dueDate).getTime();
  if (d < today.getTime()) return 'overdue';
  if (d === today.getTime()) return 'today';
  return 'upcoming';
}

const PRIORITY_BAR: Record<string, string> = {
  Urgente: 'bg-red-500',
  Alta: 'bg-orange-500',
  Média: 'bg-blue-500',
  Baixa: 'bg-slate-400',
};

type TaskFilter = 'all' | 'overdue' | 'today' | 'upcoming';
const TASK_FILTERS: { id: TaskFilter; label: string }[] = [
  { id: 'all', label: 'Todas' },
  { id: 'overdue', label: 'Atrasadas' },
  { id: 'today', label: 'Prazo hoje' },
  { id: 'upcoming', label: 'Próximas' },
];

type AttentionId = 'overdue' | 'today' | 'unassigned';

const sectionCard = 'bg-white rounded-2xl border border-slate-200 shadow-xs';
const sectionTitle = 'text-base sm:text-lg font-bold tracking-[-0.01em] text-slate-900';

export const DashboardView: React.FC<DashboardViewProps> = ({
  onSelectTask,
  onSelectProject,
  onOpenNewTaskModal,
}) => {
  const { projects, tasks, members, activityLogs, activeWorkspace, updateTask } = useWorkspace();
  const { user } = useAuth();
  // Conclusão de cada tarefa vem da lista de status do projeto dela.
  const { isTaskDone, forProject } = useTaskStatuses();

  const [taskFilter, setTaskFilter] = useState<TaskFilter>('all');
  const [openAttention, setOpenAttention] = useState<AttentionId | null>(null);

  const uniqueProjects = useMemo(() => {
    const seen = new Set<string>();
    return projects.filter((p) => {
      if (!p?.id || seen.has(p.id)) return false;
      seen.add(p.id);
      return true;
    });
  }, [projects]);

  const totalProjects = uniqueProjects.filter((p) => !p.isArchived).length;
  const totalTasks = tasks.length;
  const pendingTasks = tasks.filter((t) => !isTaskDone(t)).length;

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  // Atrasada = prazo (data de calendário local) antes de hoje. Tarefas com
  // prazo para hoje não contam (antes `new Date(dueDate)` lia a data em UTC e,
  // no fuso do Brasil, as de hoje entravam como atrasadas).
  const overdueTasks = tasks.filter((t) => !isTaskDone(t) && !!t.dueDate && isCalendarDateBefore(t.dueDate, today));

  // Atenção necessária: derivada das tarefas já carregadas no contexto.
  const dueTodayTasks = tasks.filter((t) => !isTaskDone(t) && dueKind(t.dueDate, today) === 'today');
  const unassignedTasks = tasks.filter((t) => !isTaskDone(t) && !t.assigneeId);
  const attentionItems: {
    id: AttentionId;
    label: string;
    icon: React.ElementType;
    tone: string;
    list: Task[];
  }[] = [
    { id: 'overdue', label: 'Tarefas atrasadas', icon: AlertTriangle, tone: 'text-rose-600 bg-rose-50', list: overdueTasks },
    { id: 'today', label: 'Prazo para hoje', icon: CalendarClock, tone: 'text-amber-600 bg-amber-50', list: dueTodayTasks },
    { id: 'unassigned', label: 'Sem responsável', icon: UserX, tone: 'text-slate-600 bg-slate-100', list: unassignedTasks },
  ];
  const openAttentionItem = attentionItems.find((i) => i.id === openAttention);

  // "Minhas Tarefas Ativas": só as tarefas atribuídas ao usuário logado, não concluídas, por prazo
  const myActiveTasks = tasks
    .filter((t) => !!user?.uid && t.assigneeId === user.uid && !isTaskDone(t))
    .sort((a, b) => {
      if (!a.dueDate) return 1;
      if (!b.dueDate) return -1;
      return new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime();
    });
  const filterCounts: Record<TaskFilter, number> = {
    all: myActiveTasks.length,
    overdue: myActiveTasks.filter((t) => dueKind(t.dueDate, today) === 'overdue').length,
    today: myActiveTasks.filter((t) => dueKind(t.dueDate, today) === 'today').length,
    upcoming: myActiveTasks.filter((t) => dueKind(t.dueDate, today) === 'upcoming').length,
  };
  const activeTasksList = myActiveTasks
    .filter((t) => taskFilter === 'all' || dueKind(t.dueDate, today) === taskFilter)
    .slice(0, 6);

  // Priority distribution
  const priorityCounts = {
    Urgente: tasks.filter((t) => t.priority === 'Urgente').length,
    Alta: tasks.filter((t) => t.priority === 'Alta').length,
    Média: tasks.filter((t) => t.priority === 'Média').length,
    Baixa: tasks.filter((t) => t.priority === 'Baixa').length,
  };
  const maxPriorityCount = Math.max(...Object.values(priorityCounts));

  const handleToggleTask = async (e: React.MouseEvent, task: Task) => {
    e.stopPropagation();
    const wasDone = isTaskDone(task);
    const { initialStatus, doneStatus } = forProject(task.projectId);
    const newStatus = wasDone ? initialStatus : doneStatus;
    if (!newStatus) return;
    // Data/autor da conclusão são gravados pelo WorkspaceContext.updateTask.
    await updateTask(task.id, { status: newStatus });
  };

  // Atividades reais recentes do workspace (activityLogs), com avatar/tarefa
  // resolvidos por join com members/tasks já carregados no contexto.
  const teamActivities = useMemo(() => {
    return activityLogs.slice(0, 5).map((log) => {
      const member = members.find((m) => m.userId === log.userId);
      const task = tasks.find((t) => t.id === log.taskId);
      return {
        id: log.id,
        name: member?.displayName || log.userName || 'Usuário',
        photo: member?.photoURL,
        action: log.action,
        taskTitle: task?.title,
        time: formatRelativeTime(log.createdAt),
      };
    });
  }, [activityLogs, members, tasks]);

  const projectName = (id: string) => projects.find((p) => p.id === id)?.name || 'Projeto Geral';

  const renderDue = (task: Task) => {
    if (!task.dueDate) return <span className="text-xs text-slate-400">Sem prazo</span>;
    const kind = dueKind(task.dueDate, today);
    const label =
      kind === 'today' ? 'Hoje' : formatCalendarDate(task.dueDate, { day: '2-digit', month: 'short' });
    const tone =
      kind === 'overdue'
        ? 'text-rose-600'
        : kind === 'today'
          ? 'text-amber-600'
          : 'text-slate-600';
    return (
      <span className={`inline-flex items-center gap-1 text-xs font-semibold whitespace-nowrap ${tone}`}>
        <CalendarDays className="w-3.5 h-3.5 opacity-70" aria-hidden="true" />
        {label}
        {kind === 'overdue' && <span className="sr-only">(atrasada)</span>}
      </span>
    );
  };

  const kpis = [
    {
      label: 'Projetos ativos',
      value: totalProjects,
      note: `${uniqueProjects.length} no total`,
      noteClass: 'text-slate-500',
      accent: 'bg-brand-400',
    },
    {
      label: 'Tarefas pendentes',
      value: pendingTasks,
      note: `de ${totalTasks} tarefas no workspace`,
      noteClass: 'text-slate-500',
      accent: 'bg-brand-600',
    },
    {
      label: 'Atrasadas',
      value: overdueTasks.length,
      note: overdueTasks.length > 0 ? 'Requer ação imediata' : 'Todos os prazos em dia',
      noteClass: overdueTasks.length > 0 ? 'text-rose-600' : 'text-emerald-600',
      accent: overdueTasks.length > 0 ? 'bg-rose-500' : 'bg-emerald-500',
    },
  ];

  return (
    <div className="flex flex-col gap-5">
      {/* 1. Banner de boas-vindas (Exitus DS · variante Azul), mais compacto */}
      <section className="relative overflow-hidden rounded-3xl bg-brand-400 px-6 py-6 sm:px-10 sm:py-7 shrink-0">
        <Conexoes
          size={56}
          cols={4}
          rows={4}
          tone1={[[2, 0], [1, 1], [3, 2]]}
          tone2={[[3, 1], [2, 2], [3, 3]]}
          colors={{ 1: '#A9C6FC', 2: '#CDDEFD' }}
          className="absolute -right-10 -top-8 w-[180px] sm:w-[240px] opacity-90"
        />
        <div className="relative flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="max-w-xl">
            <h2 className="flex items-center gap-2 text-[11px] sm:text-[12px] font-bold uppercase tracking-[0.12em] text-brand-900">
              <span className="w-2 h-2 rounded-full bg-white" aria-hidden="true" />
              Painel da Equipe
            </h2>
            <p className="mt-2 text-[26px] sm:text-[32px] leading-[1.1] font-extrabold tracking-[-0.03em] text-white">
              Olá
              {user?.displayName ? (
                <>
                  , <span className="text-brand-900">{user.displayName.trim().split(/\s+/)[0]}</span>
                </>
              ) : null}
              !
            </p>
            <p className="mt-1 text-[15px] sm:text-base font-medium leading-snug text-noite-suave">
              Visão geral de desempenho de{' '}
              <span className="font-bold text-brand-900">
                {activeWorkspace?.name || 'Workspace Sprint de Design'}
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenNewTaskModal}
            className="relative self-start sm:self-auto inline-flex items-center gap-2 h-11 px-5 rounded-full bg-white text-brand-600 text-[15px] font-bold shadow-[0_6px_16px_rgba(36,63,138,0.18)] hover:bg-brand-100 hover:-translate-y-px transition-all shrink-0"
          >
            <Plus className="w-[18px] h-[18px]" />
            Nova tarefa
          </button>
        </div>
      </section>

      {/* 2. Indicadores principais */}
      <div className="grid grid-cols-2 md:grid-cols-3 gap-3 sm:gap-4 shrink-0">
        {kpis.map((kpi, idx) => (
          <div
            key={kpi.label}
            className={`relative overflow-hidden ${sectionCard} px-5 py-4 ${idx === 2 ? 'col-span-2 md:col-span-1' : ''}`}
          >
            <span className="flex items-center gap-2 text-[11.5px] sm:text-[12px] font-bold uppercase tracking-[0.08em] text-slate-500">
              <span className={`w-1.5 h-1.5 rounded-full ${kpi.accent}`} aria-hidden="true" />
              {kpi.label}
            </span>
            <p className="mt-1.5 text-[34px] sm:text-[40px] font-extrabold leading-none tracking-[-0.035em] text-slate-900 tabular-nums">
              {kpi.value}
            </p>
            <p className={`mt-2 text-[13px] font-semibold ${kpi.noteClass}`}>{kpi.note}</p>
          </div>
        ))}
      </div>

      {/* 3. Atenção necessária */}
      <section className={`${sectionCard} px-4 py-3 sm:px-5`} aria-labelledby="dash-attention">
        <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:gap-4">
          <h3 id="dash-attention" className="text-[12px] font-bold uppercase tracking-[0.08em] text-slate-500 shrink-0">
            Atenção necessária
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 flex-1">
            {attentionItems.map((item) => {
              const Icon = item.icon;
              const count = item.list.length;
              const isOpen = openAttention === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={count === 0}
                  aria-expanded={count > 0 ? isOpen : undefined}
                  onClick={() => setOpenAttention(isOpen ? null : item.id)}
                  className={`flex items-center gap-3 rounded-xl px-3 py-2 text-left transition-colors border ${
                    isOpen ? 'border-brand-300 bg-brand-50' : 'border-transparent hover:bg-slate-50'
                  } disabled:cursor-default disabled:hover:bg-transparent`}
                >
                  <span className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${count > 0 ? item.tone : 'text-slate-400 bg-slate-50'}`}>
                    <Icon className="w-4 h-4" aria-hidden="true" />
                  </span>
                  <span className={`flex-1 text-sm font-semibold ${count > 0 ? 'text-slate-700' : 'text-slate-400'}`}>
                    {item.label}
                  </span>
                  <span className={`text-lg font-extrabold tabular-nums ${count > 0 ? 'text-slate-900' : 'text-slate-300'}`}>
                    {count}
                  </span>
                  {count > 0 &&
                    (isOpen ? (
                      <ChevronDown className="w-4 h-4 text-slate-400" aria-hidden="true" />
                    ) : (
                      <ChevronRight className="w-4 h-4 text-slate-400" aria-hidden="true" />
                    ))}
                </button>
              );
            })}
          </div>
        </div>

        {openAttentionItem && openAttentionItem.list.length > 0 && (
          <ul className="mt-3 pt-3 border-t border-slate-100 grid grid-cols-1 md:grid-cols-2 gap-x-4 gap-y-1 max-h-60 overflow-y-auto">
            {openAttentionItem.list.map((task) => (
              <li key={task.id}>
                <button
                  type="button"
                  onClick={() => onSelectTask(task)}
                  className="w-full flex items-center gap-3 rounded-lg px-2 py-1.5 text-left hover:bg-brand-50 group"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold text-slate-800 group-hover:text-brand-600 truncate">
                      {task.title}
                    </span>
                    <span className="block text-[11px] text-slate-400 truncate">{projectName(task.projectId)}</span>
                  </span>
                  {renderDue(task)}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* 4. Minhas Tarefas Ativas + Atividade da Equipe */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <section className={`${sectionCard} lg:col-span-2 flex flex-col min-w-0`}>
          <div className="px-5 pt-4 pb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className={sectionTitle}>Minhas Tarefas Ativas</h3>
            <button
              type="button"
              onClick={onOpenNewTaskModal}
              className="text-sm font-bold text-brand-600 hover:text-brand-700 px-2 flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Nova Tarefa</span>
            </button>
          </div>

          {/* Filtros rápidos sobre a mesma lista (sem novas consultas) */}
          <div className="px-5 pb-3 flex flex-wrap gap-1.5" role="group" aria-label="Filtrar minhas tarefas por prazo">
            {TASK_FILTERS.map((f) => {
              const active = taskFilter === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setTaskFilter(f.id)}
                  className={`inline-flex items-center gap-1.5 h-7 px-3 rounded-full text-xs font-bold transition-colors ${
                    active ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-brand-100 hover:text-brand-700'
                  }`}
                >
                  {f.label}
                  <span className={`tabular-nums ${active ? 'text-white/80' : 'text-slate-400'}`}>{filterCounts[f.id]}</span>
                </button>
              );
            })}
          </div>

          <div className="overflow-x-auto px-2 pb-2">
            <table className="w-full border-collapse">
              <thead>
                <tr className="text-[11px] uppercase tracking-[0.08em] text-slate-500 border-y border-slate-100 whitespace-nowrap">
                  <th className="text-left py-2 px-3 font-bold">Tarefa</th>
                  <th className="hidden sm:table-cell text-left py-2 px-3 font-bold">Prioridade</th>
                  <th className="hidden sm:table-cell text-left py-2 px-3 font-bold">Prazo</th>
                  <th className="hidden md:table-cell text-left py-2 px-3 font-bold w-44">Progresso</th>
                </tr>
              </thead>
              <tbody>
                {activeTasksList.map((task) => {
                  const isDone = isTaskDone(task);
                  const taskProgress = task.progress || (isDone ? 100 : task.subtasksCount ? Math.round(((task.completedSubtasksCount || 0) / task.subtasksCount) * 100) : 40);

                  return (
                    <tr
                      key={task.id}
                      onClick={() => onSelectTask(task)}
                      className="border-b border-slate-100 last:border-b-0 hover:bg-brand-50 transition-colors cursor-pointer group"
                    >
                      <td className="py-2.5 px-3 max-w-0 w-full">
                        <div className="flex items-center gap-3">
                          <button
                            type="button"
                            onClick={(e) => handleToggleTask(e, task)}
                            aria-label={isDone ? 'Reabrir tarefa' : 'Concluir tarefa'}
                            className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-colors ${
                              isDone
                                ? 'bg-brand-600 border-brand-600 text-white'
                                : 'border-slate-300 hover:border-brand-500 bg-white'
                            }`}
                          >
                            {isDone && <Check className="w-3 h-3" />}
                          </button>
                          <div className="min-w-0">
                            <p
                              className={`text-[14px] font-bold text-slate-900 group-hover:text-brand-600 transition-colors truncate ${
                                isDone ? 'line-through text-slate-400' : ''
                              }`}
                            >
                              {task.title}
                            </p>
                            <p className="text-[11px] text-slate-400 truncate">{projectName(task.projectId)}</p>
                            {/* Celular: prioridade e prazo sob o nome (colunas ocultas) */}
                            <div className="mt-1 flex items-center gap-2 sm:hidden">
                              <PriorityBadge priority={task.priority} size="sm" />
                              {renderDue(task)}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="hidden sm:table-cell py-2.5 px-3">
                        <PriorityBadge priority={task.priority} size="sm" />
                      </td>
                      <td className="hidden sm:table-cell py-2.5 px-3">{renderDue(task)}</td>
                      <td className="hidden md:table-cell py-2.5 px-3">
                        <ProgressBar progress={taskProgress} size="xs" showText />
                      </td>
                    </tr>
                  );
                })}

                {activeTasksList.length === 0 && (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-xs text-slate-400">
                      {taskFilter === 'all'
                        ? 'Nenhuma tarefa ativa atribuída a você no momento.'
                        : 'Nenhuma tarefa sua neste filtro.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        <aside className={`${sectionCard} p-5 flex flex-col min-w-0`}>
          <h3 className={`${sectionTitle} mb-3`}>Atividade da Equipe</h3>
          {teamActivities.length === 0 ? (
            <p className="text-xs text-slate-400">Nenhuma atividade recente.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {teamActivities.map((act) => (
                <li key={act.id} className="flex items-start gap-3 py-2.5 first:pt-0 last:pb-0">
                  <Avatar name={act.name} photoURL={act.photo} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] text-slate-600 leading-snug">
                      <span className="font-bold text-slate-900">{act.name}</span> {act.action.toLowerCase()}
                      {act.taskTitle && (
                        <>
                          {' '}
                          em <span className="font-semibold text-slate-800">"{act.taskTitle}"</span>
                        </>
                      )}
                    </p>
                    <span className="text-[11px] text-slate-400 mt-0.5 block">{act.time}</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </aside>
      </div>

      {/* 5. Distribuição por Prioridade */}
      <section className={`${sectionCard} px-5 py-4`}>
        <div className="flex items-center justify-between mb-3">
          <h3 className={sectionTitle}>Distribuição por Prioridade</h3>
          <span className="text-xs text-slate-400 font-medium">{totalTasks} tarefas no total</span>
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-x-6 gap-y-4">
          {Object.entries(priorityCounts).map(([prio, count]) => {
            const pct = totalTasks > 0 ? Math.round((count / totalTasks) * 100) : 0;
            const isTop = count > 0 && count === maxPriorityCount;
            return (
              <div key={prio} className="min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
                    <span className={`w-2 h-2 rounded-full ${PRIORITY_BAR[prio] || 'bg-slate-400'}`} aria-hidden="true" />
                    {prio}
                  </span>
                  <span className="text-xs text-slate-400 font-medium tabular-nums">{pct}%</span>
                </div>
                <p className={`mt-1 text-2xl font-extrabold tabular-nums leading-none ${isTop ? 'text-slate-900' : 'text-slate-600'}`}>
                  {count}
                </p>
                <div className="mt-2 w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${PRIORITY_BAR[prio] || 'bg-slate-400'}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* 6. Projetos do Workspace */}
      <section className={`${sectionCard} p-5`}>
        <div className="flex items-center justify-between mb-4">
          <h3 className={`${sectionTitle} flex items-center gap-2`}>
            <FolderKanban className="w-4 h-4 text-brand-600" />
            <span>Projetos do Workspace</span>
          </h3>
          <span className="text-xs text-slate-400 font-medium">
            {uniqueProjects.length} {uniqueProjects.length === 1 ? 'projeto' : 'projetos'}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          {uniqueProjects.map((proj) => {
            const projTasks = tasks.filter((t) => t.projectId === proj.id);
            const projDone = projTasks.filter((t) => isTaskDone(t)).length;
            const pct =
              projTasks.length > 0 ? Math.round((projDone / projTasks.length) * 100) : 0;
            const projOverdue = overdueTasks.filter((t) => t.projectId === proj.id).length;
            const leadName =
              members.find((m) => m.userId === proj.leadId)?.displayName || proj.leadName || '';

            return (
              <button
                type="button"
                key={proj.id}
                onClick={() => onSelectProject(proj)}
                className="text-left p-4 rounded-xl border border-slate-200 hover:border-brand-300 hover:shadow-xs transition-all bg-slate-50/50 group flex flex-col"
              >
                <div className="flex items-start justify-between gap-2 w-full">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="w-3 h-3 rounded-full flex-shrink-0"
                      style={{ backgroundColor: proj.color || '#6366f1' }}
                    />
                    <h4 className="text-[15px] font-bold text-slate-900 group-hover:text-brand-600 transition-colors truncate">
                      {proj.name}
                    </h4>
                  </div>
                  <StatusBadge status={proj.status} size="sm" />
                </div>

                <p className="text-xs text-slate-500 mt-1.5 line-clamp-2 leading-relaxed min-h-[2.5em]">
                  {proj.description || 'Nenhuma descrição fornecida.'}
                </p>

                <div className="mt-3 w-full">
                  <div className="flex items-baseline justify-between mb-1.5">
                    <span className="text-[11px] font-semibold text-slate-500">
                      {projDone}/{projTasks.length} tarefas concluídas
                    </span>
                    <span className="text-sm font-extrabold text-slate-900 tabular-nums">{pct}%</span>
                  </div>
                  <ProgressBar progress={pct} size="sm" />
                </div>

                <div className="mt-3 pt-3 border-t border-slate-100 w-full flex items-center justify-between gap-2 text-[11px]">
                  {leadName ? (
                    <span className="flex items-center gap-1.5 min-w-0 text-slate-500">
                      <Avatar name={leadName} size="xs" />
                      <span className="truncate">{leadName}</span>
                    </span>
                  ) : (
                    <span className="text-slate-400">Sem gerente definido</span>
                  )}
                  {projOverdue > 0 ? (
                    <span className="inline-flex items-center gap-1 font-bold text-rose-600 shrink-0">
                      <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                      {projOverdue} atrasada{projOverdue > 1 ? 's' : ''}
                    </span>
                  ) : (
                    <span className="text-slate-400 shrink-0">Sem atrasos</span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
};
