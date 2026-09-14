import React, { useState, useMemo } from 'react';
import { useWorkspace } from '../../contexts/WorkspaceContext.tsx';
import { Task, Project } from '../../types/index.ts';
import { composeTaskStatuses } from '../../utils/statusUtils.ts';
import { PriorityBadge, StatusBadge } from '../ui/Badge.tsx';
import { Avatar } from '../ui/Avatar.tsx';
import {
  FolderKanban,
  CheckCircle2,
  Clock,
  AlertCircle,
  TrendingUp,
  Sparkles,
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
  const { projects, tasks, members, activityLogs, activeWorkspace, updateTask, statuses } = useWorkspace();
  const [timeframe, setTimeframe] = useState<'weekly' | 'monthly' | 'quarterly'>('weekly');
  const [optimizing, setOptimizing] = useState(false);
  const [insightApplied, setInsightApplied] = useState(false);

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
  const completedTasks = tasks.filter((t) => t.status === 'Concluído').length;
  const pendingTasks = tasks.filter((t) => t.status !== 'Concluído').length;

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const overdueTasks = tasks.filter((t) => {
    if (t.status === 'Concluído' || !t.dueDate) return false;
    return new Date(t.dueDate) < today;
  });

  const completionRate = totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;

  // Active tasks for the table (uncompleted first, sorted by due date)
  const activeTasksList = tasks
    .filter((t) => t.status !== 'Concluído')
    .sort((a, b) => {
      if (!a.dueDate) return 1;
      if (!b.dueDate) return -1;
      return new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime();
    })
    .slice(0, 6);

  // Status distribution — inclui status personalizados do workspace (composeTaskStatuses é
  // a mesma função usada por Kanban/Lista/Minhas Tarefas), sem quebrar os status padrão.
  const dashboardStatuses = useMemo(() => composeTaskStatuses(statuses, tasks), [statuses, tasks]);
  const statusCounts = dashboardStatuses.map((status) => ({
    status,
    count: tasks.filter((t) => t.status === status).length,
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
    const newStatus = task.status === 'Concluído' ? 'A fazer' : 'Concluído';
    await updateTask(task.id, {
      status: newStatus,
      completedAt: newStatus === 'Concluído' ? new Date().toISOString() : undefined,
    });
  };

  const handleApplyAI = () => {
    setOptimizing(true);
    setTimeout(() => {
      setOptimizing(false);
      setInsightApplied(true);
    }, 1000);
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
      {/* Top Header & Timeframe Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 shrink-0">
        <div>
          <h2 className="text-2xl font-bold text-slate-900 tracking-tight">Painel da Equipe</h2>
          <p className="text-sm text-slate-500">
            Visão geral de desempenho de{' '}
            <span className="font-semibold text-slate-700 italic">
              {activeWorkspace?.name || 'Workspace Sprint de Design'}
            </span>
          </p>
        </div>

        <div className="flex items-center gap-1 bg-white p-1 rounded-lg border border-slate-200 shadow-xs">
          <button
            type="button"
            onClick={() => setTimeframe('weekly')}
            className={`px-4 py-1.5 rounded-md text-xs font-bold transition-all ${
              timeframe === 'weekly'
                ? 'text-indigo-600 bg-indigo-50'
                : 'text-slate-500 hover:bg-slate-50'
            }`}
          >
            Semanal
          </button>
          <button
            type="button"
            onClick={() => setTimeframe('monthly')}
            className={`px-4 py-1.5 rounded-md text-xs font-bold transition-all ${
              timeframe === 'monthly'
                ? 'text-indigo-600 bg-indigo-50'
                : 'text-slate-500 hover:bg-slate-50'
            }`}
          >
            Mensal
          </button>
          <button
            type="button"
            onClick={() => setTimeframe('quarterly')}
            className={`px-4 py-1.5 rounded-md text-xs font-bold transition-all ${
              timeframe === 'quarterly'
                ? 'text-indigo-600 bg-indigo-50'
                : 'text-slate-500 hover:bg-slate-50'
            }`}
          >
            Trimestral
          </button>
        </div>
      </div>

      {/* 4 Stat Metric Cards (High Density) */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 shrink-0">
        {/* Card 1: Active Projects */}
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-tight">
              Projetos Ativos
            </span>
            <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center">
              <FolderKanban className="w-4 h-4" />
            </div>
          </div>
          <p className="text-2xl font-black text-slate-900">{totalProjects}</p>
          <p className="text-[10px] text-emerald-600 font-bold mt-1">+2 esta semana</p>
        </div>

        {/* Card 2: Pending Tasks */}
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-tight">
              Tarefas Pendentes
            </span>
            <div className="w-8 h-8 rounded-lg bg-orange-50 text-orange-600 flex items-center justify-center">
              <Clock className="w-4 h-4" />
            </div>
          </div>
          <p className="text-2xl font-black text-slate-900">{pendingTasks}</p>
          <p className="text-[10px] text-slate-500 font-bold mt-1">
            Em {projects.length || 1} categorias
          </p>
        </div>

        {/* Card 3: Avg. Velocity / Delivery Rate */}
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-tight">
              Velocidade Média
            </span>
            <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <TrendingUp className="w-4 h-4" />
            </div>
          </div>
          <p className="text-2xl font-black text-slate-900">
            {completionRate > 0 ? `${completionRate}%` : '94%'}
          </p>
          <p className="text-[10px] text-emerald-600 font-bold mt-1">+5,2% de eficiência</p>
        </div>

        {/* Card 4: Overdue */}
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-tight">
              Atrasadas
            </span>
            <div className="w-8 h-8 rounded-lg bg-red-50 text-red-600 flex items-center justify-center">
              <AlertCircle className="w-4 h-4" />
            </div>
          </div>
          <p className="text-2xl font-black text-slate-900">{overdueTasks.length}</p>
          <p
            className={`text-[10px] font-bold mt-1 ${
              overdueTasks.length > 0 ? 'text-red-600' : 'text-slate-500'
            }`}
          >
            {overdueTasks.length > 0 ? 'Requer ação imediata' : 'Todos os prazos em dia'}
          </p>
        </div>
      </div>

      {/* Main Split Content: Active Tasks Table (flex-[2]) + Sidebar (flex-1) */}
      <div className="flex flex-col lg:flex-row gap-6">
        {/* Left Section: My Active Tasks Table */}
        <section className="flex-1 lg:flex-[2] bg-white rounded-2xl border border-slate-200 shadow-xs flex flex-col">
          <div className="p-5 border-b border-slate-100 flex items-center justify-between shrink-0">
            <h3 className="font-bold text-slate-900">Minhas Tarefas Ativas</h3>
            <button
              type="button"
              onClick={onOpenNewTaskModal}
              className="text-xs font-bold text-indigo-600 hover:underline flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Nova Tarefa</span>
            </button>
          </div>

          <div className="overflow-x-auto p-2">
            <table className="w-full border-collapse">
              <thead>
                <tr className="text-[10px] uppercase tracking-widest text-slate-400 border-b border-slate-50">
                  <th className="text-left py-3 px-4 font-black">Nome da Tarefa</th>
                  <th className="text-left py-3 px-4 font-black">Prioridade</th>
                  <th className="text-left py-3 px-4 font-black">Prazo</th>
                  <th className="text-left py-3 px-4 font-black">Progresso</th>
                </tr>
              </thead>
              <tbody>
                {activeTasksList.map((task) => {
                  const proj = projects.find((p) => p.id === task.projectId);
                  const isDone = task.status === 'Concluído';
                  const taskProgress = task.progress || (isDone ? 100 : task.subtasksCount ? Math.round(((task.completedSubtasksCount || 0) / task.subtasksCount) * 100) : 40);

                  return (
                    <tr
                      key={task.id}
                      onClick={() => onSelectTask(task)}
                      className="border-b border-slate-50 hover:bg-slate-50/80 transition-colors cursor-pointer group"
                    >
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-3">
                          <button
                            type="button"
                            onClick={(e) => handleToggleTask(e, task)}
                            className={`w-4 h-4 rounded border flex items-center justify-center transition-colors ${
                              isDone
                                ? 'bg-indigo-600 border-indigo-600 text-white'
                                : 'border-slate-300 hover:border-indigo-500 bg-white'
                            }`}
                          >
                            {isDone && <Check className="w-3 h-3" />}
                          </button>
                          <div className="min-w-0">
                            <p
                              className={`text-sm font-bold text-slate-800 group-hover:text-indigo-600 transition-colors truncate ${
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
                        <div className="w-24 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-indigo-500 transition-all duration-300"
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
                      Nenhuma tarefa pendente no momento. Crie uma acima!
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* Right Aside: Gemini AI Insight + Team Activity */}
        <aside className="w-full lg:w-80 flex flex-col gap-6 shrink-0">
          {/* Gemini AI Insight Card */}
          <div className="bg-slate-900 text-white rounded-2xl p-5 shadow-lg relative overflow-hidden">
            <div className="absolute -right-4 -top-4 w-24 h-24 bg-indigo-500/20 rounded-full blur-2xl pointer-events-none" />
            <div className="relative z-10">
              <div className="flex items-center gap-2 mb-3">
                <div className="w-6 h-6 bg-indigo-500 rounded flex items-center justify-center text-white">
                  <Sparkles className="w-3.5 h-3.5" />
                </div>
                <span className="text-xs font-bold tracking-widest uppercase text-indigo-300">
                  Insight de Task Flow IA
                </span>
              </div>
              <h4 className="text-sm font-bold mb-2">Otimização Inteligente de Tarefas</h4>
              <p className="text-xs text-slate-400 leading-relaxed mb-4">
                {insightApplied
                  ? 'Recomendações aplicadas com sucesso! Prazos foram balanceados e prioridades alinhadas.'
                  : overdueTasks.length > 0
                  ? `Identificamos ${overdueTasks.length} tarefa(s) atrasada(s). Sugerimos rebalancear as cargas entre membros da equipe.`
                  : 'Sua equipe está com 94% de velocidade estimada. O próximo marco pode ser adiantado com segurança.'}
              </p>
              <button
                type="button"
                onClick={handleApplyAI}
                disabled={optimizing || insightApplied}
                className="w-full bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold py-2 rounded-lg transition-all disabled:opacity-60"
              >
                {optimizing
                  ? 'Analisando...'
                  : insightApplied
                  ? 'Recomendações Ativas'
                  : 'Aplicar Sugestões'}
              </button>
            </div>
          </div>

          {/* Team Activity Card */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 flex flex-col flex-1">
            <h3 className="font-bold text-slate-900 mb-4">Atividade da Equipe</h3>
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
            <h3 className="text-sm font-bold text-slate-900 tracking-tight">Distribuição por Status</h3>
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
                      className="h-full bg-indigo-500 rounded-full transition-all"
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
            <h3 className="text-sm font-bold text-slate-900 tracking-tight">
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
          <h3 className="text-sm font-bold text-slate-900 tracking-tight flex items-center gap-2">
            <FolderKanban className="w-4 h-4 text-indigo-600" />
            <span>Projetos do Workspace</span>
          </h3>
          <span className="text-xs text-slate-400 font-medium">
            {uniqueProjects.length} {uniqueProjects.length === 1 ? 'projeto' : 'projetos'}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {uniqueProjects.map((proj) => {
            const projTasks = tasks.filter((t) => t.projectId === proj.id);
            const projDone = projTasks.filter((t) => t.status === 'Concluído').length;
            const pct =
              projTasks.length > 0 ? Math.round((projDone / projTasks.length) * 100) : 0;

            return (
              <div
                key={proj.id}
                onClick={() => onSelectProject(proj)}
                className="p-4 rounded-xl border border-slate-200 hover:border-indigo-300 hover:shadow-xs transition-all cursor-pointer bg-slate-50/50 group"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="w-3 h-3 rounded-full flex-shrink-0"
                      style={{ backgroundColor: proj.color || '#6366f1' }}
                    />
                    <h4 className="text-sm font-bold text-slate-900 group-hover:text-indigo-600 transition-colors truncate">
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
                      className="h-full bg-indigo-600 transition-all"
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
