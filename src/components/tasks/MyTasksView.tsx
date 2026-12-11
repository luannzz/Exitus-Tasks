import React, { useEffect, useMemo, useState } from 'react';
import { Task, TaskStatus, PriorityLevel } from '../../types/index.ts';
import { useWorkspace } from '../../contexts/WorkspaceContext.tsx';
import { useAuth } from '../../contexts/AuthContext.tsx';
import { PriorityBadge, StatusBadge } from '../ui/Badge.tsx';
import { ProgressBar } from '../ui/ProgressBar.tsx';
import { useTaskStatuses } from '../../hooks/useTaskStatuses.ts';
import { statusKey } from '../../utils/statusUtils.ts';
import { formatCalendarDate, isCalendarDateBefore } from '../../utils/dateUtils.ts';
import { CheckSquare, Calendar, AlertCircle, Plus, Search } from 'lucide-react';

interface MyTasksViewProps {
  onSelectTask: (task: Task) => void;
  onOpenNewTaskModal: () => void;
}

export const MyTasksView: React.FC<MyTasksViewProps> = ({
  onSelectTask,
  onOpenNewTaskModal,
}) => {
  const { tasks, projects, updateTaskStatus } = useWorkspace();
  const { user } = useAuth();
  const [search, setSearch] = useState('');
  const [activeTab, setActiveTab] = useState<'all' | 'pending' | 'completed'>('pending');
  const [filterStatus, setFilterStatus] = useState<string>('ALL');

  // Filtro: união dos status dos projetos, na ordem das colunas do Kanban.
  // Conclusão, cor e alternância de cada tarefa vêm do projeto da própria tarefa.
  const { names: availableStatuses, isTaskDone, taskColor, forProject } = useTaskStatuses();

  // Se o status filtrado for renomeado/excluído, volta para "Todos"
  useEffect(() => {
    if (filterStatus !== 'ALL' && !availableStatuses.some((s) => statusKey(s) === statusKey(filterStatus))) {
      setFilterStatus('ALL');
    }
  }, [availableStatuses, filterStatus]);

  const myTasks = useMemo(() => {
    // If user has uid, filter by assigneeId === user.uid or if none match, show tasks assigned to demo user or all
    let list = tasks.filter((t) => t.assigneeId === user?.uid);
    if (list.length === 0 && tasks.length > 0) {
      // If user hasn't assigned tasks specifically to themselves yet, show all tasks for convenience
      list = tasks;
    }

    if (search) {
      list = list.filter(
        (t) =>
          t.title.toLowerCase().includes(search.toLowerCase()) ||
          (t.description && t.description.toLowerCase().includes(search.toLowerCase()))
      );
    }

    if (activeTab === 'pending') {
      list = list.filter((t) => !isTaskDone(t));
    } else if (activeTab === 'completed') {
      list = list.filter((t) => isTaskDone(t));
    }

    if (filterStatus !== 'ALL') {
      list = list.filter((t) => statusKey(t.status) === statusKey(filterStatus));
    }

    return list;
  }, [tasks, user, search, activeTab, filterStatus, isTaskDone]);

  const getProjectName = (projId: string) => {
    return projects.find((p) => p.id === projId)?.name || 'Geral';
  };

  const getProjectColor = (projId: string) => {
    return projects.find((p) => p.id === projId)?.color || '#6366f1';
  };

  const isOverdue = (task: Task) => {
    const dateString = task.dueDate;
    if (!dateString || isTaskDone(task)) return false;
    // Data de calendário local: prazo para hoje não é atrasado.
    return isCalendarDateBefore(dateString);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="ex-titulo">Minhas Tarefas</h1>
          <p className="text-sm text-slate-600 mt-1">
            Suas responsabilidades individuais, prazos prioritários e entregas.
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenNewTaskModal}
          className="inline-flex items-center gap-2 px-4 py-2 bg-brand-600 hover:bg-brand-700 text-white rounded-full text-xs font-bold shadow-xs transition-colors"
        >
          <Plus className="w-4 h-4" />
          <span>Nova Tarefa</span>
        </button>
      </div>

      {/* Control bar: Tabs & Search */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-3.5 rounded-2xl border border-slate-200 shadow-sm">
        <div className="flex items-center gap-1 border border-slate-200 p-[5px] rounded-full bg-white max-w-full overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab('pending')}
            className={`px-4 py-2 rounded-full text-sm whitespace-nowrap transition-colors ${
              activeTab === 'pending'
                ? 'bg-brand-400 text-brand-900 font-bold'
                : 'text-slate-600 font-semibold hover:text-slate-900 hover:bg-brand-50'
            }`}
          >
            Pendentes
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('completed')}
            className={`px-4 py-2 rounded-full text-sm whitespace-nowrap transition-colors ${
              activeTab === 'completed'
                ? 'bg-brand-400 text-brand-900 font-bold'
                : 'text-slate-600 font-semibold hover:text-slate-900 hover:bg-brand-50'
            }`}
          >
            Concluídas
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('all')}
            className={`px-4 py-2 rounded-full text-sm whitespace-nowrap transition-colors ${
              activeTab === 'all'
                ? 'bg-brand-400 text-brand-900 font-bold'
                : 'text-slate-600 font-semibold hover:text-slate-900 hover:bg-brand-50'
            }`}
          >
            Todas
          </button>
        </div>

        <div className="flex items-center gap-2">
          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            className="text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg py-1.5 px-2.5 text-slate-700 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
          >
            <option value="ALL">Todos os status</option>
            {availableStatuses.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          <div className="relative min-w-[200px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filtrar minhas tarefas..."
              className="w-full pl-9 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500/20"
            />
          </div>
        </div>
      </div>

      {/* Task list */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm divide-y divide-slate-100 overflow-hidden">
        {myTasks.length === 0 ? (
          <div className="py-16 text-center text-slate-400 text-xs">
            Nenhuma tarefa atribuída a você no filtro selecionado.
          </div>
        ) : (
          myTasks.map((task) => {
            const overdue = isOverdue(task);
            const isDone = isTaskDone(task);
            const { initialStatus, doneStatus } = forProject(task.projectId);
            const toggleTarget = isDone ? initialStatus : doneStatus;

            return (
              <div
                key={task.id}
                onClick={() => onSelectTask(task)}
                className="p-4 flex items-center justify-between gap-4 hover:bg-slate-50/80 transition-colors cursor-pointer group"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (toggleTarget) updateTaskStatus(task.id, toggleTarget);
                    }}
                    disabled={!toggleTarget}
                    title={!toggleTarget ? 'Defina um status de conclusão no Kanban para concluir tarefas por aqui.' : undefined}
                    className="flex-shrink-0 disabled:cursor-not-allowed"
                  >
                    <CheckSquare
                      className={`w-5 h-5 ${
                        isDone ? 'text-emerald-600 fill-emerald-100' : 'text-slate-300 group-hover:text-brand-600'
                      } transition-colors`}
                    />
                  </button>

                  <div className="min-w-0">
                    <p
                      className={`text-sm font-semibold truncate ${
                        isDone ? 'line-through text-slate-400' : 'text-slate-900 group-hover:text-brand-600'
                      }`}
                    >
                      {task.title}
                    </p>
                    <div className="flex items-center gap-2 mt-1">
                      <span className="flex items-center gap-1.5 text-xs text-slate-500 font-medium">
                        <span
                          className="w-2 h-2 rounded-full flex-shrink-0"
                          style={{ backgroundColor: getProjectColor(task.projectId) }}
                        />
                        {getProjectName(task.projectId)}
                      </span>
                      <span className="text-slate-300">•</span>
                      <PriorityBadge priority={task.priority} size="sm" />
                      <StatusBadge status={task.status} color={taskColor(task)} size="sm" />
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-4 flex-shrink-0">
                  {task.dueDate && (
                    <span
                      className={`text-xs font-semibold flex items-center gap-1 ${
                        overdue
                          ? 'text-rose-600 bg-rose-50 px-2 py-1 rounded-md'
                          : 'text-slate-500'
                      }`}
                    >
                      {overdue && <AlertCircle className="w-3.5 h-3.5 text-rose-500" />}
                      <Calendar className="w-3.5 h-3.5 text-slate-400" />
                      {formatCalendarDate(task.dueDate, { day: '2-digit', month: '2-digit', year: 'numeric' })}
                    </span>
                  )}

                  <div className="w-20 hidden sm:block">
                    <ProgressBar progress={task.progress} size="xs" color="brand" />
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
