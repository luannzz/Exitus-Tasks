import React, { useMemo, useState } from 'react';
import { DEFAULT_TASK_STATUSES, Task, TaskStatus } from '../../types/index.ts';
import { useWorkspace } from '../../contexts/WorkspaceContext.tsx';
import { PriorityBadge } from '../ui/Badge.tsx';
import { ProgressBar } from '../ui/ProgressBar.tsx';
import { Avatar } from '../ui/Avatar.tsx';
import { Calendar, CheckSquare, Plus, AlertCircle } from 'lucide-react';

interface KanbanBoardProps {
  tasks: Task[];
  onSelectTask: (task: Task) => void;
  onUpdateTaskStatus: (taskId: string, newStatus: TaskStatus) => void;
  onQuickAddTask?: (status: TaskStatus) => void;
}

// Estilo visual dos status padrão do sistema; status personalizados usam DEFAULT_COLUMN_STYLE.
const COLUMN_STYLES: Record<string, { headerColor: string; dotColor: string }> = {
  Backlog: { headerColor: 'text-slate-600', dotColor: 'bg-slate-400' },
  'A fazer': { headerColor: 'text-blue-700', dotColor: 'bg-blue-500' },
  'Em andamento': { headerColor: 'text-amber-700', dotColor: 'bg-amber-500' },
  'Em revisão': { headerColor: 'text-purple-700', dotColor: 'bg-purple-500' },
  Concluído: { headerColor: 'text-emerald-700', dotColor: 'bg-emerald-500' },
};
const DEFAULT_COLUMN_STYLE = { headerColor: 'text-indigo-700', dotColor: 'bg-indigo-500' };

export const KanbanBoard: React.FC<KanbanBoardProps> = ({
  tasks,
  onSelectTask,
  onUpdateTaskStatus,
  onQuickAddTask,
}) => {
  const { statuses } = useWorkspace();
  const [draggedTaskId, setDraggedTaskId] = useState<string | null>(null);
  const [dragOverColumn, setDragOverColumn] = useState<TaskStatus | null>(null);

  // Combina status padrão do sistema com os personalizados do workspace, sem duplicados
  const COLUMNS = useMemo(() => {
    const combined = [...DEFAULT_TASK_STATUSES];
    statuses.forEach((s) => {
      const exists = combined.some((c) => c.toLowerCase() === s.name.trim().toLowerCase());
      if (!exists) combined.push(s.name);
    });
    return combined.map((name) => ({
      id: name,
      label: name.toUpperCase(),
      ...(COLUMN_STYLES[name] || DEFAULT_COLUMN_STYLE),
    }));
  }, [statuses]);

  const handleDragStart = (e: React.DragEvent, taskId: string) => {
    e.dataTransfer.setData('text/plain', taskId);
    setDraggedTaskId(taskId);
  };

  const handleDragOver = (e: React.DragEvent, columnId: TaskStatus) => {
    e.preventDefault();
    if (dragOverColumn !== columnId) {
      setDragOverColumn(columnId);
    }
  };

  const handleDragLeave = () => {
    setDragOverColumn(null);
  };

  const handleDrop = (e: React.DragEvent, columnId: TaskStatus) => {
    e.preventDefault();
    const taskId = e.dataTransfer.getData('text/plain') || draggedTaskId;
    if (taskId && typeof onUpdateTaskStatus === 'function') {
      onUpdateTaskStatus(taskId, columnId);
    }
    setDraggedTaskId(null);
    setDragOverColumn(null);
  };

  const isOverdue = (dateString?: string, status?: TaskStatus) => {
    if (!dateString || status === 'Concluído') return false;
    const due = new Date(dateString);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return due < today;
  };

  return (
    <div className="flex gap-4 overflow-x-auto pb-6 pt-1 select-none min-h-[600px] w-full">
      {COLUMNS.map((col) => {
        const colTasks = tasks.filter((t) => t.status === col.id);
        const isColumnOver = dragOverColumn === col.id;

        return (
          <div
            key={col.id}
            onDragOver={(e) => handleDragOver(e, col.id)}
            onDragLeave={handleDragLeave}
            onDrop={(e) => handleDrop(e, col.id)}
            className={`flex-shrink-0 w-80 rounded-xl flex flex-col transition-colors ${
              isColumnOver
                ? 'bg-indigo-50/50 border-2 border-dashed border-indigo-400'
                : 'bg-slate-100/70 border border-slate-200/70'
            }`}
          >
            {/* Column Header */}
            <div className="p-3.5 pb-2 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className={`w-2.5 h-2.5 rounded-full ${col.dotColor}`} />
                <h3 className={`text-xs font-bold tracking-wider uppercase ${col.headerColor}`}>
                  {col.label}
                </h3>
                <span className="text-[11px] font-semibold text-slate-400 bg-white/80 px-1.5 py-0.5 rounded-md border border-slate-200/60 shadow-2xs">
                  {colTasks.length}
                </span>
              </div>
              {onQuickAddTask && (
                <button
                  type="button"
                  onClick={() => onQuickAddTask(col.id)}
                  title={`Adicionar tarefa em ${col.label}`}
                  className="text-slate-400 hover:text-indigo-600 hover:bg-white/80 p-1 rounded-md transition-colors"
                >
                  <Plus className="w-4 h-4" />
                </button>
              )}
            </div>

            {/* Task Cards List */}
            <div className="p-2 space-y-2.5 flex-1 overflow-y-auto max-h-[calc(100vh-280px)]">
              {colTasks.map((task) => {
                const overdue = isOverdue(task.dueDate, task.status);

                return (
                  <div
                    key={task.id}
                    draggable
                    onDragStart={(e) => handleDragStart(e, task.id)}
                    onClick={() => onSelectTask(task)}
                    className="group bg-white p-3.5 rounded-xl border border-slate-200/80 shadow-2xs hover:shadow-md hover:border-indigo-300 transition-all cursor-pointer active:cursor-grabbing relative"
                  >
                    {/* Tags */}
                    {task.tags && task.tags.length > 0 && (
                      <div className="flex flex-wrap gap-1 mb-2">
                        {task.tags.slice(0, 3).map((tg, idx) => (
                          <span
                            key={idx}
                            className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-slate-100 text-slate-600 border border-slate-200/50"
                          >
                            {tg}
                          </span>
                        ))}
                        {task.tags.length > 3 && (
                          <span className="text-[10px] text-slate-400 self-center">
                            +{task.tags.length - 3}
                          </span>
                        )}
                      </div>
                    )}

                    {/* Title */}
                    <h4 className="text-sm font-semibold text-slate-900 group-hover:text-indigo-600 transition-colors leading-snug line-clamp-2">
                      {task.title}
                    </h4>

                    {/* Subtask Progress (if any) */}
                    {task.subtasksCount > 0 && (
                      <div className="mt-2.5 pt-2 border-t border-slate-100">
                        <div className="flex items-center justify-between text-[11px] text-slate-500 mb-1">
                          <span className="flex items-center gap-1">
                            <CheckSquare className="w-3 h-3 text-slate-400" />
                            <span>
                              {task.completedSubtasksCount}/{task.subtasksCount}
                            </span>
                          </span>
                          <span className="font-semibold text-slate-600">{task.progress}%</span>
                        </div>
                        <ProgressBar progress={task.progress} size="xs" color="indigo" />
                      </div>
                    )}

                    {/* Card Footer: Priority, Due Date, Assignee */}
                    <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2">
                      <PriorityBadge priority={task.priority} size="sm" />

                      <div className="flex items-center gap-2">
                        {task.dueDate && (
                          <span
                            className={`flex items-center gap-1 text-[11px] font-medium ${
                              overdue
                                ? 'text-rose-600 bg-rose-50 px-1.5 py-0.5 rounded border border-rose-200'
                                : 'text-slate-500'
                            }`}
                          >
                            {overdue ? (
                              <AlertCircle className="w-3 h-3 text-rose-500" />
                            ) : (
                              <Calendar className="w-3 h-3 text-slate-400" />
                            )}
                            <span>{new Date(task.dueDate).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}</span>
                          </span>
                        )}

                        <Avatar
                          name={task.assigneeName || 'Não atribuído'}
                          photoURL={task.assigneePhoto}
                          size="sm"
                        />
                      </div>
                    </div>
                  </div>
                );
              })}

              {colTasks.length === 0 && (
                <div className="h-24 flex items-center justify-center border-2 border-dashed border-slate-200 rounded-lg text-slate-400 text-xs">
                  Nenhuma tarefa
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
};
