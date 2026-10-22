import React, { useMemo } from 'react';
import { useWorkspace } from '../../contexts/WorkspaceContext.tsx';
import { useAuth } from '../../contexts/AuthContext.tsx';
import { Task, Project } from '../../types/index.ts';
import { useTaskStatuses } from '../../hooks/useTaskStatuses.ts';
import { statusKey } from '../../utils/statusUtils.ts';
import { PriorityBadge, StatusBadge } from '../ui/Badge.tsx';
import { Avatar } from '../ui/Avatar.tsx';
import { Conexoes } from '../ui/Conexoes.tsx';
import {
  FolderKanban,
  CheckCircle2,
  Users,
  Check,
  Plus,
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

export const DashboardView: React.FC<DashboardViewProps> = ({
  onSelectTask,
  onSelectProject,
  onOpenNewTaskModal,
}) => {
  const { projects, tasks, members, activityLogs, activeWorkspace, updateTask } = useWorkspace();
  const { user } = useAuth();
  // Conclusão de cada tarefa vem da lista de status do projeto dela; a
  // distribuição agrupa pelo nome, usando a união dos status dos projetos.
  const { names: dashboardStatuses, isTaskDone, forProject } = useTaskStatuses();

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

  const overdueTasks = tasks.filter((t) => {
    if (isTaskDone(t) || !t.dueDate) return false;
    return new Date(t.dueDate) < today;
  });

  // "Minhas Tarefas Ativas": só as tarefas atribuídas ao usuário logado, não concluídas, por prazo
  const activeTasksList = tasks
    .filter((t) => !!user?.uid && t.assigneeId === user.uid && !isTaskDone(t))
    .sort((a, b) => {
      if (!a.dueDate) return 1;
      if (!b.dueDate) return -1;
      return new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime();
    })
    .slice(0, 6);

  // Status distribution — união dos status dos projetos, na ordem das colunas (useTaskStatuses).
  const statusCounts = dashboardStatuses.map((status) => ({
    status,
    count: tasks.filter((t) => statusKey(t.status) === statusKey(status)).length,
  }));

  // Priority distribution
  const priorityCounts = {
    Urgente: tasks.filter((t) => t.priority === 'Urgente').length,
    Alta: tasks.filter((t) => t.priority === 'Alta').length,
    Média: tasks.filter((t) => t.priority === 'Média').length,
    Baixa: tasks.filter((t) => t.priority === 'Baixa').length,
  };

  const handleToggleTask = async (e: React.MouseEvent, task: Task) => {
    e.stopPropagation();
    const wasDone = isTaskDone(task);
    const { initialStatus, doneStatus } = forProject(task.projectId);
    const newStatus = wasDone ? initialStatus : doneStatus;
    if (!newStatus) return;
    await updateTask(task.id, {
      status: newStatus,
      completedAt: !wasDone ? new Date().toISOString() : undefined,
    });
  };

  // Atividades reais recentes do workspace (activityLogs), com avatar/tarefa
  // resolvidos por join com members/tasks já carregados no contexto.
  const teamActivities = useMemo(() => {
    return activityLogs.slice(0, 5).map((log) => {
      const member = members.find((m) => m.userId === log.userId);
      const task = tasks.find((t) => t.id === log.taskId);
      return {
        id: log.id,
        name: log.userName || member?.displayName || 'Usuário',
        photo: member?.photoURL,
        action: log.action,
        taskTitle: task?.title,
        time: formatRelativeTime(log.createdAt),
      };
    });
  }, [activityLogs, members, tasks]);

  return (
    <div className="flex flex-col gap-6">
      {/* Banner de boas-vindas (Exitus DS · variante Azul): saudação, frase,
          ação principal. Sem números dentro — os KPIs ficam logo abaixo. */}
      <section className="relative overflow-hidden rounded-3xl bg-brand-400 px-6 py-7 sm:px-12 sm:py-9 min-h-[200px] sm:min-h-[240px] flex items-center shrink-0">
        <Conexoes
          size={64}
          cols={4}
          rows={4}
          tone1={[[2, 0], [1, 1], [3, 2]]}
          tone2={[[3, 1], [2, 2], [3, 3]]}
          colors={{ 1: '#A9C6FC', 2: '#CDDEFD' }}
          className="absolute -right-10 -top-6 w-[220px] sm:w-[300px] opacity-90"
        />
        <div className="relative max-w-xl">
          <h2 className="flex items-center gap-2 text-[12px] font-bold uppercase tracking-[0.12em] text-brand-900">
            <span className="w-2 h-2 rounded-full bg-white" aria-hidden="true" />
            Painel da Equipe
          </h2>
          <p className="mt-3 text-[30px] sm:text-[38px] leading-[1.08] font-extrabold tracking-[-0.03em] text-white">
            Olá
            {user?.displayName ? (
              <>
                , <span className="text-brand-900">{user.displayName.trim().split(/\s+/)[0]}</span>
              </>
            ) : null}
            !
          </p>
          <p className="mt-2 text-base sm:text-[17px] font-medium leading-snug text-noite-suave">
            Visão geral de desempenho de{' '}
            <span className="font-bold text-brand-900">
              {activeWorkspace?.name || 'Workspace Sprint de Design'}
            </span>
          </p>
          <button
            type="button"
            onClick={onOpenNewTaskModal}
            className="mt-6 inline-flex items-center gap-2 h-[46px] px-[22px] rounded-full bg-white text-brand-600 text-[15px] font-bold shadow-[0_6px_16px_rgba(36,63,138,0.18)] hover:bg-brand-100 hover:-translate-y-px transition-all"
          >
            <Plus className="w-[18px] h-[18px]" />
            Nova tarefa
          </button>
        </div>
      </section>

      {/* KPIs (Exitus DS · ui-kpi): rótulo, número grande e uma conexão no canto */}
      <div className="grid grid-cols-2 md:grid-cols-3 gap-4 shrink-0">
        {[
          {
            label: 'Projetos Ativos',
            value: totalProjects,
            note: '+2 esta semana',
            noteClass: 'text-emerald-600',
          },
          {
            label: 'Tarefas Pendentes',
            value: pendingTasks,
            note: `Em ${projects.length || 1} categorias`,
            noteClass: 'text-slate-500',
          },
          {
            label: 'Atrasadas',
            value: overdueTasks.length,
            note: overdueTasks.length > 0 ? 'Requer ação imediata' : 'Todos os prazos em dia',
            noteClass: overdueTasks.length > 0 ? 'text-rose-600' : 'text-slate-500',
          },
        ].map((kpi, idx) => (
          <div
            key={kpi.label}
            className={`relative overflow-hidden bg-white rounded-2xl border border-slate-200 shadow-sm px-5 py-5 sm:px-6 ${
              idx === 2 ? 'col-span-2 md:col-span-1' : ''
            }`}
          >
            <Conexoes
              size={42}
              cols={3}
              rows={3}
              tone1={[[2, 0], [1, 1]]}
              tone2={[[2, 1]]}
              className="absolute -right-[30px] -top-[30px] w-[84px] sm:-right-[34px] sm:w-[136px]"
            />
            <span className="relative block pr-8 sm:pr-16 text-[12px] sm:text-[13px] font-bold uppercase tracking-[0.08em] text-slate-500">
              {kpi.label}
            </span>
            <p className="relative mt-2 text-[36px] sm:text-[48px] font-extrabold leading-[1.05] tracking-[-0.035em] text-slate-900 tabular-nums">
              {kpi.value}
            </p>
            <p className={`relative mt-1.5 text-[13.5px] font-semibold ${kpi.noteClass}`}>{kpi.note}</p>
          </div>
        ))}
      </div>

      {/* Main Split Content: Active Tasks Table (flex-[2]) + Sidebar (flex-1) */}
      <div className="flex flex-col lg:flex-row gap-6">
        {/* Left Section: My Active Tasks Table */}
        <section className="flex-1 lg:flex-[2] bg-white rounded-2xl border border-slate-200 shadow-xs flex flex-col">
          <div className="p-5 sm:px-6 border-b border-slate-200 flex items-center justify-between shrink-0">
            <h3 className="text-xl font-bold tracking-[-0.01em] text-slate-900">Minhas Tarefas Ativas</h3>
            <button
              type="button"
              onClick={onOpenNewTaskModal}
              className="text-sm font-bold text-brand-600 hover:text-brand-700 px-2 flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Nova Tarefa</span>
            </button>
          </div>

          <div className="overflow-x-auto p-2">
            <table className="w-full border-collapse">
              <thead>
                <tr className="text-[12px] uppercase tracking-[0.08em] text-brand-700 bg-brand-100 whitespace-nowrap">
                  <th className="text-left py-3.5 px-4 font-bold rounded-l-xl">Nome da Tarefa</th>
                  <th className="text-left py-3.5 px-4 font-bold">Prioridade</th>
                  <th className="text-left py-3.5 px-4 font-bold">Prazo</th>
                  <th className="text-left py-3.5 px-4 font-bold rounded-r-xl">Progresso</th>
                </tr>
              </thead>
              <tbody>
                {activeTasksList.map((task) => {
                  const proj = projects.find((p) => p.id === task.projectId);
                  const isDone = isTaskDone(task);
                  const taskProgress = task.progress || (isDone ? 100 : task.subtasksCount ? Math.round(((task.completedSubtasksCount || 0) / task.subtasksCount) * 100) : 40);

                  return (
                    <tr
                      key={task.id}
                      onClick={() => onSelectTask(task)}
                      className="border-b border-slate-200 last:border-b-0 hover:bg-brand-50 transition-colors cursor-pointer group"
                    >
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-3">
                          <button
                            type="button"
                            onClick={(e) => handleToggleTask(e, task)}
                            className={`w-4 h-4 rounded border flex items-center justify-center transition-colors ${
                              isDone
                                ? 'bg-brand-600 border-brand-600 text-white'
                                : 'border-slate-300 hover:border-brand-500 bg-white'
                            }`}
                          >
                            {isDone && <Check className="w-3 h-3" />}
                          </button>
                          <div className="min-w-0">
                            <p
                              className={`text-sm font-bold text-slate-800 group-hover:text-brand-600 transition-colors truncate ${
                                isDone ? 'line-through text-slate-400' : ''
                              }`}
                            >
                              {task.title}
                            </p>
                            <p className="text-[10px] text-slate-500 truncate">
                              {proj?.name || 'Projeto Geral'}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <PriorityBadge priority={task.priority} size="sm" />
                      </td>
                      <td className="py-3 px-4 text-xs font-semibold text-slate-600 whitespace-nowrap">
                        {task.dueDate
                          ? new Date(task.dueDate).toLocaleDateString('pt-BR', {
                              month: 'short',
                              day: 'numeric',
                              year: 'numeric',
                            })
                          : 'Sem prazo'}
                      </td>
                      <td className="py-3 px-4">
                        <div className="w-24 h-2 bg-brand-100 rounded-full overflow-hidden">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-brand-400 to-brand-600 transition-all duration-300"
                            style={{ width: `${taskProgress}%` }}
                          />
                        </div>
                      </td>
                    </tr>
                  );
                })}

                {activeTasksList.length === 0 && (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-xs text-slate-400">
                      Nenhuma tarefa ativa atribuída a você no momento.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* Right Aside: Team Activity */}
        <aside className="w-full lg:w-80 flex flex-col gap-6 shrink-0">
          {/* Team Activity Card */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 flex flex-col flex-1">
            <h3 className="text-xl font-bold tracking-[-0.01em] text-slate-900 mb-4">Atividade da Equipe</h3>
            <div className="space-y-4">
              {teamActivities.length === 0 ? (
                <p className="text-xs text-slate-400">Nenhuma atividade recente.</p>
              ) : (
                teamActivities.map((act) => (
                  <div key={act.id} className="flex items-start gap-3">
                    <Avatar name={act.name} photoURL={act.photo} size="sm" />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs text-slate-800 leading-tight">
                        <span className="font-bold">{act.name}</span> {act.action.toLowerCase()}
                        {act.taskTitle && (
                          <>
                            {' '}
                            em <span className="font-semibold">"{act.taskTitle}"</span>
                          </>
                        )}
                      </p>
                      <span className="text-[10px] text-slate-400 mt-1 block">{act.time}</span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </aside>
      </div>

      {/* Distribution Cards & Workspace Projects Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Distribution by Status */}
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-lg sm:text-xl font-bold text-slate-900 tracking-[-0.01em]">Distribuição por Status</h3>
            <span className="text-xs text-slate-400 font-medium">{totalTasks} tarefas no total</span>
          </div>

          <div className="space-y-2.5">
            {statusCounts.map(({ status, count }) => {
              const pct = totalTasks > 0 ? Math.round((count / totalTasks) * 100) : 0;
              return (
                <div key={status} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-700">{status}</span>
                    <span className="text-slate-500 font-medium">
                      {count} ({pct}%)
                    </span>
                  </div>
                  <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-brand-500 rounded-full transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Distribution by Priority */}
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-lg sm:text-xl font-bold text-slate-900 tracking-[-0.01em]">
              Distribuição por Prioridade
            </h3>
            <span className="text-xs text-slate-400 font-medium">{totalTasks} tarefas no total</span>
          </div>

          <div className="space-y-2.5">
            {Object.entries(priorityCounts).map(([prio, count]) => {
              const pct = totalTasks > 0 ? Math.round((count / totalTasks) * 100) : 0;
              const barColors: Record<string, string> = {
                Urgente: 'bg-red-500',
                Alta: 'bg-orange-500',
                Média: 'bg-blue-500',
                Baixa: 'bg-slate-400',
              };

              return (
                <div key={prio} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-700 flex items-center gap-1.5">
                      <span className={`w-2 h-2 rounded-full ${barColors[prio] || 'bg-slate-400'}`} />
                      {prio}
                    </span>
                    <span className="text-slate-500 font-medium">
                      {count} ({pct}%)
                    </span>
                  </div>
                  <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${
                        barColors[prio] || 'bg-slate-400'
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Projects Grid */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-lg sm:text-xl font-bold text-slate-900 tracking-[-0.01em] flex items-center gap-2">
            <FolderKanban className="w-4 h-4 text-brand-600" />
            <span>Projetos do Workspace</span>
          </h3>
          <span className="text-xs text-slate-400 font-medium">
            {uniqueProjects.length} {uniqueProjects.length === 1 ? 'projeto' : 'projetos'}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {uniqueProjects.map((proj) => {
            const projTasks = tasks.filter((t) => t.projectId === proj.id);
            const projDone = projTasks.filter((t) => isTaskDone(t)).length;
            const pct =
              projTasks.length > 0 ? Math.round((projDone / projTasks.length) * 100) : 0;

            return (
              <div
                key={proj.id}
                onClick={() => onSelectProject(proj)}
                className="p-4 rounded-xl border border-slate-200 hover:border-brand-300 hover:shadow-xs transition-all cursor-pointer bg-slate-50/50 group"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="w-3 h-3 rounded-full flex-shrink-0"
                      style={{ backgroundColor: proj.color || '#6366f1' }}
                    />
                    <h4 className="text-sm font-bold text-slate-900 group-hover:text-brand-600 transition-colors truncate">
                      {proj.name}
                    </h4>
                  </div>
                  <StatusBadge status={proj.status} size="sm" />
                </div>

                <p className="text-xs text-slate-500 mt-2 line-clamp-2 leading-relaxed">
                  {proj.description || 'Nenhuma descrição fornecida.'}
                </p>

                <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between">
                  <span className="text-[11px] text-slate-400 font-semibold">
                    {projDone}/{projTasks.length} tarefas
                  </span>
                  <div className="w-24 h-1.5 bg-slate-200 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-brand-600 transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
