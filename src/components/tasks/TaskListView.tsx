import React, { useState, useMemo, useEffect } from 'react';
import { Task, TaskStatus, PriorityLevel, Project } from '../../types/index.ts';
import { useWorkspace } from '../../contexts/WorkspaceContext.tsx';
import { useTaskStatuses } from '../../hooks/useTaskStatuses.ts';
import { statusKey } from '../../utils/statusUtils.ts';
import { formatCalendarDate, isCalendarDateBefore } from '../../utils/dateUtils.ts';
import { resolveMemberName } from '../../utils/memberName.ts';
import { PriorityBadge, StatusBadge } from '../ui/Badge.tsx';
import { WorkflowStageBadge } from './WorkflowStageBadge.tsx';
import { ProgressBar } from '../ui/ProgressBar.tsx';
import { Avatar } from '../ui/Avatar.tsx';
import {
  Search,
  Filter,
  ArrowUpDown,
  Calendar,
  AlertCircle,
  X,
  CheckCircle,
  Clock,
  MoreVertical,
} from 'lucide-react';

interface TaskListViewProps {
  // Projeto da lista (status do projeto); sem ele, usa a união dos status do workspace.
  projectId?: string;
  tasks: Task[];
  onSelectTask: (task: Task) => void;
  onUpdateTaskStatus: (taskId: string, newStatus: TaskStatus) => void;
  onUpdateTaskPriority: (taskId: string, newPriority: PriorityLevel) => void;
}

export const TaskListView: React.FC<TaskListViewProps> = ({
  projectId,
  tasks,
  onSelectTask,
  onUpdateTaskStatus,
  onUpdateTaskPriority,
}) => {
  const { projects, members, tags } = useWorkspace();

  // Status na ordem das colunas do Kanban: do projeto, ou a união de todos os
  // projetos; conclusão e opções de cada linha vêm do projeto da própria tarefa.
  const { names: workspaceStatuses, forProject, isTaskDone } = useTaskStatuses();
  const availableStatuses = projectId ? forProject(projectId).names : workspaceStatuses;

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [filterStatus, setFilterStatus] = useState<string>('ALL');
  const [filterPriority, setFilterPriority] = useState<string>('ALL');
  const [filterAssignee, setFilterAssignee] = useState<string>('ALL');
  const [filterProject, setFilterProject] = useState<string>('ALL');
  const [filterTag, setFilterTag] = useState<string>('ALL');
  const [onlyOverdue, setOnlyOverdue] = useState(false);
  const [onlyCompleted, setOnlyCompleted] = useState(false);

  // Sorting
  const [sortBy, setSortBy] = useState<'dueDate' | 'priority' | 'title' | 'progress'>('dueDate');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');

  const [showFilterBar, setShowFilterBar] = useState(false);

  // Se o status filtrado for renomeado/excluído, volta para "Todos"
  useEffect(() => {
    if (filterStatus !== 'ALL' && !availableStatuses.some((s) => statusKey(s) === statusKey(filterStatus))) {
      setFilterStatus('ALL');
    }
  }, [availableStatuses, filterStatus]);

  const priorityWeights: Record<PriorityLevel, number> = {
    Urgente: 4,
    Alta: 3,
    Média: 2,
    Baixa: 1,
  };

  const filteredTasks = useMemo(() => {
    return tasks.filter((t) => {
      // Search
      if (
        searchQuery &&
        !t.title.toLowerCase().includes(searchQuery.toLowerCase()) &&
        !(t.description && t.description.toLowerCase().includes(searchQuery.toLowerCase()))
      ) {
        return false;
      }
      // Status
      if (filterStatus !== 'ALL' && statusKey(t.status) !== statusKey(filterStatus)) return false;
      // Priority
      if (filterPriority !== 'ALL' && t.priority !== filterPriority) return false;
      // Assignee
      if (filterAssignee !== 'ALL' && t.assigneeId !== filterAssignee) return false;
      // Project
      if (filterProject !== 'ALL' && t.projectId !== filterProject) return false;
      // Tag
      if (filterTag !== 'ALL' && (!t.tags || !t.tags.includes(filterTag))) return false;

      // Overdue
      if (onlyOverdue) {
        if (isTaskDone(t) || !t.dueDate) return false;
        if (!isCalendarDateBefore(t.dueDate)) return false;
      }

      // Completed
      if (onlyCompleted && !isTaskDone(t)) return false;

      return true;
    });
  }, [
    tasks,
    searchQuery,
    filterStatus,
    filterPriority,
    filterAssignee,
    filterProject,
    filterTag,
    onlyOverdue,
    onlyCompleted,
    isTaskDone,
  ]);

  const sortedTasks = useMemo(() => {
    return [...filteredTasks].sort((a, b) => {
      let comparison = 0;
      if (sortBy === 'dueDate') {
        const d1 = a.dueDate ? new Date(a.dueDate).getTime() : Infinity;
        const d2 = b.dueDate ? new Date(b.dueDate).getTime() : Infinity;
        comparison = d1 - d2;
      } else if (sortBy === 'priority') {
        comparison = priorityWeights[b.priority] - priorityWeights[a.priority];
      } else if (sortBy === 'title') {
        comparison = a.title.localeCompare(b.title);
      } else if (sortBy === 'progress') {
        comparison = (b.progress || 0) - (a.progress || 0);
      }
      return sortOrder === 'asc' ? comparison : -comparison;
    });
  }, [filteredTasks, sortBy, sortOrder]);

  const toggleSort = (field: 'dueDate' | 'priority' | 'title' | 'progress') => {
    if (sortBy === field) {
      setSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(field);
      setSortOrder('asc');
    }
  };

  const clearFilters = () => {
    setSearchQuery('');
    setFilterStatus('ALL');
    setFilterPriority('ALL');
    setFilterAssignee('ALL');
    setFilterProject('ALL');
    setFilterTag('ALL');
    setOnlyOverdue(false);
    setOnlyCompleted(false);
  };

  const hasActiveFilters =
    filterStatus !== 'ALL' ||
    filterPriority !== 'ALL' ||
    filterAssignee !== 'ALL' ||
    filterProject !== 'ALL' ||
    filterTag !== 'ALL' ||
    onlyOverdue ||
    onlyCompleted ||
    searchQuery.trim() !== '';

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
    <div className="space-y-4">
      {/* Control bar: Search + Filter toggles */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-3.5 rounded-2xl border border-slate-200 shadow-sm">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Pesquisar tarefas..."
            className="w-full pl-9 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500"
          />
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowFilterBar(!showFilterBar)}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-full border transition-colors ${
              hasActiveFilters || showFilterBar
                ? 'bg-brand-50 border-brand-200 text-brand-700'
                : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
            }`}
          >
            <Filter className="w-3.5 h-3.5" />
            <span>Filtros</span>
            {hasActiveFilters && (
              <span className="w-2 h-2 rounded-full bg-brand-600" />
            )}
          </button>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={clearFilters}
              className="text-xs text-slate-500 hover:text-rose-600 p-1.5 rounded-full hover:bg-slate-100 transition-colors"
              title="Limpar todos os filtros"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Expanded Multi-Filter Bar */}
      {showFilterBar && (
        <div className="bg-slate-50/80 p-4 rounded-xl border border-slate-200 space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
            {/* Status */}
            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                Status
              </label>
              <select
                value={filterStatus}
                onChange={(e) => setFilterStatus(e.target.value)}
                className="w-full text-xs bg-white border border-slate-200 rounded-md p-1.5 text-slate-800"
              >
                <option value="ALL">Todos os status</option>
                {availableStatuses.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            {/* Priority */}
            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                Prioridade
              </label>
              <select
                value={filterPriority}
                onChange={(e) => setFilterPriority(e.target.value)}
                className="w-full text-xs bg-white border border-slate-200 rounded-md p-1.5 text-slate-800"
              >
                <option value="ALL">Todas prioridades</option>
                <option value="Urgente">Urgente</option>
                <option value="Alta">Alta</option>
                <option value="Média">Média</option>
                <option value="Baixa">Baixa</option>
              </select>
            </div>

            {/* Assignee */}
            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                Responsável
              </label>
              <select
                value={filterAssignee}
                onChange={(e) => setFilterAssignee(e.target.value)}
                className="w-full text-xs bg-white border border-slate-200 rounded-md p-1.5 text-slate-800"
              >
                <option value="ALL">Todos os membros</option>
                {members.map((m) => (
                  <option key={m.id} value={m.userId}>
                    {m.displayName}
                  </option>
                ))}
              </select>
            </div>

            {/* Project */}
            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                Projeto
              </label>
              <select
                value={filterProject}
                onChange={(e) => setFilterProject(e.target.value)}
                className="w-full text-xs bg-white border border-slate-200 rounded-md p-1.5 text-slate-800"
              >
                <option value="ALL">Todos os projetos</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Tag */}
            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                Tag
              </label>
              <select
                value={filterTag}
                onChange={(e) => setFilterTag(e.target.value)}
                className="w-full text-xs bg-white border border-slate-200 rounded-md p-1.5 text-slate-800"
              >
                <option value="ALL">Todas as tags</option>
                {tags.map((tg) => (
                  <option key={tg.id} value={tg.name}>
                    {tg.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Quick toggle chips */}
          <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-200/60">
            <button
              type="button"
              onClick={() => setOnlyOverdue(!onlyOverdue)}
              className={`text-xs px-2.5 py-1 rounded-full font-medium transition-colors ${
                onlyOverdue
                  ? 'bg-rose-600 text-white'
                  : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
              }`}
            >
              ⚠️ Somente Atrasadas
            </button>

            <button
              type="button"
              onClick={() => setOnlyCompleted(!onlyCompleted)}
              className={`text-xs px-2.5 py-1 rounded-full font-medium transition-colors ${
                onlyCompleted
                  ? 'bg-emerald-600 text-white'
                  : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
              }`}
            >
              ✓ Somente Concluídas
            </button>
          </div>
        </div>
      )}

      {/* Structured Table / List View */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs text-slate-600 border-collapse">
            <thead>
              <tr className="text-[12px] uppercase tracking-[0.08em] text-brand-700 border-b border-slate-200 font-bold select-none bg-brand-100 whitespace-nowrap">
                <th className="py-3 px-4 w-44 font-black">Projeto</th>
                <th
                  onClick={() => toggleSort('title')}
                  className="py-3 px-4 cursor-pointer hover:text-brand-600 font-black"
                >
                  <div className="flex items-center gap-1">
                    <span>Tarefa</span>
                    <ArrowUpDown className="w-3 h-3" />
                  </div>
                </th>
                <th className="py-3 px-4 w-40 font-black">Responsável</th>
                <th
                  onClick={() => toggleSort('priority')}
                  className="py-3 px-4 w-32 cursor-pointer hover:text-brand-600 font-black"
                >
                  <div className="flex items-center gap-1">
                    <span>Prioridade</span>
                    <ArrowUpDown className="w-3 h-3" />
                  </div>
                </th>
                <th className="py-3 px-4 w-36 font-black">Status</th>
                <th
                  onClick={() => toggleSort('dueDate')}
                  className="py-3 px-4 w-32 cursor-pointer hover:text-brand-600 font-black"
                >
                  <div className="flex items-center gap-1">
                    <span>Prazo</span>
                    <ArrowUpDown className="w-3 h-3" />
                  </div>
                </th>
                <th
                  onClick={() => toggleSort('progress')}
                  className="py-3 px-4 w-32 cursor-pointer hover:text-brand-600 font-black"
                >
                  <div className="flex items-center gap-1">
                    <span>Progresso</span>
                    <ArrowUpDown className="w-3 h-3" />
                  </div>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {sortedTasks.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-400">
                    Nenhuma tarefa encontrada com os filtros selecionados.
                  </td>
                </tr>
              ) : (
                sortedTasks.map((task) => {
                  const overdue = isOverdue(task);

                  return (
                    <tr
                      key={task.id}
                      onClick={() => onSelectTask(task)}
                      className="hover:bg-slate-50/80 transition-colors cursor-pointer group"
                    >
                      {/* Project */}
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2">
                          <span
                            className="w-2.5 h-2.5 rounded-full flex-shrink-0"
                            style={{ backgroundColor: getProjectColor(task.projectId) }}
                          />
                          <span className="font-medium text-slate-700 truncate max-w-[130px]">
                            {getProjectName(task.projectId)}
                          </span>
                        </div>
                      </td>

                      {/* Title & tags */}
                      <td className="py-3 px-4 font-semibold text-slate-900 group-hover:text-brand-600 transition-colors">
                        <div className="space-y-1">
                          <p className="line-clamp-1">{task.title}</p>
                          <WorkflowStageBadge task={task} />
                          {task.tags && task.tags.length > 0 && (
                            <div className="flex flex-wrap gap-1">
                              {task.tags.slice(0, 2).map((tg, i) => (
                                <span
                                  key={i}
                                  className="text-[10px] px-1.5 py-0.2 rounded bg-slate-100 text-slate-500"
                                >
                                  {tg}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      </td>

                      {/* Assignee */}
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2">
                          <Avatar
                            name={resolveMemberName(members, task.assigneeId, task.assigneeName) || 'Não atribuído'}
                            photoURL={task.assigneePhoto}
                            size="sm"
                          />
                          <span className="truncate max-w-[110px] text-slate-700">
                            {resolveMemberName(members, task.assigneeId, task.assigneeName) || 'Não atribuído'}
                          </span>
                        </div>
                      </td>

                      {/* Priority (with inline changer) */}
                      <td className="py-3 px-4" onClick={(e) => e.stopPropagation()}>
                        <select
                          value={task.priority}
                          onChange={(e) =>
                            onUpdateTaskPriority?.(task.id, e.target.value as PriorityLevel)
                          }
                          className="bg-transparent border border-transparent hover:border-slate-200 rounded p-1 text-xs font-semibold focus:outline-none"
                        >
                          <option value="Baixa">🟢 Baixa</option>
                          <option value="Média">🔵 Média</option>
                          <option value="Alta">🟡 Alta</option>
                          <option value="Urgente">🔴 Urgente</option>
                        </select>
                      </td>

                      {/* Status (with inline changer) */}
                      <td className="py-3 px-4" onClick={(e) => e.stopPropagation()}>
                        <select
                          value={task.status}
                          onChange={(e) =>
                            onUpdateTaskStatus?.(task.id, e.target.value as TaskStatus)
                          }
                          className="bg-transparent border border-transparent hover:border-slate-200 rounded p-1 text-xs font-semibold focus:outline-none"
                        >
                          {forProject(task.projectId).names.map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                        </select>
                      </td>

                      {/* Due date */}
                      <td className="py-3 px-4 whitespace-nowrap">
                        {task.dueDate ? (
                          <span
                            className={`inline-flex items-center gap-1 font-medium ${
                              overdue
                                ? 'text-rose-600 bg-rose-50 px-1.5 py-0.5 rounded font-semibold'
                                : 'text-slate-600'
                            }`}
                          >
                            {overdue && <AlertCircle className="w-3 h-3 text-rose-600" />}
                            {formatCalendarDate(task.dueDate, { day: '2-digit', month: '2-digit', year: 'numeric' })}
                          </span>
                        ) : (
                          <span className="text-slate-300">-</span>
                        )}
                      </td>

                      {/* Progress */}
                      <td className="py-3 px-4">
                        <ProgressBar progress={task.progress} showText size="xs" color="brand" />
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
