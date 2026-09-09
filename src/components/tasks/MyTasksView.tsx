import React, { useMemo, useState } from 'react';
import { Task, TaskStatus, PriorityLevel, DEFAULT_TASK_STATUSES } from '../../types/index.ts';
import { useWorkspace } from '../../contexts/WorkspaceContext.tsx';
import { useAuth } from '../../contexts/AuthContext.tsx';
import { PriorityBadge, StatusBadge } from '../ui/Badge.tsx';
import { ProgressBar } from '../ui/ProgressBar.tsx';
import { CheckSquare, Calendar, AlertCircle, Plus, Search } from 'lucide-react';

interface MyTasksViewProps {
  onSelectTask: (task: Task) => void;
  onOpenNewTaskModal: () => void;
}

export const MyTasksView: React.FC<MyTasksViewProps> = ({
  onSelectTask,
  onOpenNewTaskModal,
}) => {
  const { tasks, projects, statuses, updateTaskStatus } = useWorkspace();
  const { user } = useAuth();
  const [search, setSearch] = useState('');
  const [activeTab, setActiveTab] = useState<'all' | 'pending' | 'completed'>('pending');
  const [filterStatus, setFilterStatus] = useState<string>('ALL');

  // Combina status padrão do sistema com os personalizados do workspace atual, sem duplicados
  const availableStatuses = useMemo(() => {
    const combined = [...DEFAULT_TASK_STATUSES];
    statuses.forEach((s) => {
      const exists = combined.some((c) => c.toLowerCase() === s.name.trim().toLowerCase());
      if (!exists) combined.push(s.name);
    });
    return combined;
  }, [statuses]);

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
      list = list.filter((t) => t.status !== 'Concluído');
    } else if (activeTab === 'completed') {
      list = list.filter((t) => t.status === 'Concluído');
    }

    if (filterStatus !== 'ALL') {
      list = list.filter((t) => t.status === filterStatus);
    }

    return list;
  }, [tasks, user, search, activeTab, filterStatus]);

  const getProjectName = (projId: string) => {
    return projects.find((p) => p.id === projId)?.name || 'Geral';
  };

  const getProjectColor = (projId: string) => {
    return projects.find((p) => p.id === projId)?.color || '#6366f1';
  };

  const isOverdue = (dateString?: string, status?: TaskStatus) => {
    if (!dateString || status === 'Concluído') return false;
    const due = new Date(dateString);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return due < today;
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Minhas Tarefas</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Suas responsabilidades individuais, prazos prioritários e entregas.
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenNewTaskModal}
          className="inline-flex items-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-semibold shadow-xs transition-colors"
        >
          <Plus className="w-4 h-4" />
          <span>Nova Tarefa</span>
        </button>
      </div>

      {/* Control bar: Tabs & Search */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-3.5 rounded-xl border border-slate-200/80 shadow-2xs">
        <div className="flex items-center gap-1.5 border border-slate-200 p-1 rounded-lg bg-slate-50">
          <button
            type="button"
            onClick={() => setActiveTab('pending')}
            className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors ${
              activeTab === 'pending'
                ? 'bg-white text-indigo-700 shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Pendentes
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('completed')}
            className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors ${
              activeTab === 'completed'
                ? 'bg-white text-indigo-700 shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Concluídas
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('all')}
            className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors ${
              activeTab === 'all'
                ? 'bg-white text-indigo-700 shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Todas
          </button>
        </div>

        <div className="flex items-center gap-2">
          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            className="text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg py-1.5 px-2.5 text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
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
              className="w-full pl-9 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            />
          </div>
        </div>
      </div>

      {/* Task list */}
      <div className="bg-white rounded-xl border border-slate-200/80 shadow-2xs divide-y divide-slate-100 overflow-hidden">
        {myTasks.length === 0 ? (
          <div className="py-16 text-center text-slate-400 text-xs">
            Nenhuma tarefa atribuída a você no filtro selecionado.
          </div>
        ) : (
          myTasks.map((task) => {
            const overdue = isOverdue(task.dueDate, task.status);
            const isDone = task.status === 'Concluído';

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
                      updateTaskStatus(task.id, isDone ? 'A fazer' : 'Concluído');
                    }}
                    className="flex-shrink-0"
                  >
                    <CheckSquare
                      className={`w-5 h-5 ${
                        isDone ? 'text-emerald-600 fill-emerald-100' : 'text-slate-300 group-hover:text-indigo-600'
                      } transition-colors`}
                    />
                  </button>

                  <div className="min-w-0">
                    <p
                      className={`text-sm font-semibold truncate ${
                        isDone ? 'line-through text-slate-400' : 'text-slate-900 group-hover:text-indigo-600'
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
                      <StatusBadge status={task.status} size="sm" />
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
                      {new Date(task.dueDate).toLocaleDateString('pt-BR')}
                    </span>
                  )}

                  <div className="w-20 hidden sm:block">
                    <ProgressBar progress={task.progress} size="xs" color="indigo" />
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
