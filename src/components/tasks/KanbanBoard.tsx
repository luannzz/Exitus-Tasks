import React, { useEffect, useRef, useState } from 'react';
import { StatusItem, Task, TaskStatus } from '../../types/index.ts';
import { useWorkspace } from '../../contexts/WorkspaceContext.tsx';
import { useNotifications } from '../../contexts/NotificationContext.tsx';
import { useProjectStatuses } from '../../hooks/useTaskStatuses.ts';
import { statusKey } from '../../utils/statusUtils.ts';
import { formatCalendarDate, isCalendarDateBefore } from '../../utils/dateUtils.ts';
import { resolveMemberName } from '../../utils/memberName.ts';
import { PriorityBadge } from '../ui/Badge.tsx';
import { WorkflowStageBadge } from './WorkflowStageBadge.tsx';
import { ProgressBar } from '../ui/ProgressBar.tsx';
import { Avatar } from '../ui/Avatar.tsx';
import { DeleteStatusDialog } from './DeleteStatusDialog.tsx';
import {
  Calendar,
  CheckSquare,
  Plus,
  AlertCircle,
  MoreHorizontal,
  GripVertical,
  Pencil,
  Trash2,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Flag,
} from 'lucide-react';

interface KanbanBoardProps {
  // Projeto do quadro: as colunas são os status deste projeto.
  projectId: string;
  tasks: Task[];
  onSelectTask: (task: Task) => void;
  onUpdateTaskStatus: (taskId: string, newStatus: TaskStatus) => void;
  onQuickAddTask?: (status: TaskStatus) => void;
}

// Tipo MIME próprio para diferenciar o arraste de colunas do arraste de cards (text/plain).
const COLUMN_DRAG_TYPE = 'application/x-prisma-status';

const errorMessage = (err: unknown) => (err instanceof Error && err.message ? err.message : 'Não foi possível concluir a ação.');

export const KanbanBoard: React.FC<KanbanBoardProps> = ({
  projectId,
  tasks,
  onSelectTask,
  onUpdateTaskStatus,
  onQuickAddTask,
}) => {
  const { userRole, members, tasks: workspaceTasks, renameStatus, deleteStatus, reorderStatuses, setStatusRole } = useWorkspace();
  const { showToast } = useNotifications();
  const { list: columns, isDone } = useProjectStatuses(projectId);
  // Mesmas funções que a regra canWriteInWorkspace do Firestore permite escrever.
  const canManage = userRole === 'Owner' || userRole === 'Admin' || userRole === 'Member';

  const [draggedTaskId, setDraggedTaskId] = useState<string | null>(null);
  const [dragOverColumn, setDragOverColumn] = useState<string | null>(null);

  // Arraste de colunas: id da coluna arrastada e posição de inserção (0..n)
  const [draggedColumnId, setDraggedColumnId] = useState<string | null>(null);
  const [columnDropIndex, setColumnDropIndex] = useState<number | null>(null);

  const [menuColumnId, setMenuColumnId] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [editingColumnId, setEditingColumnId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [savingName, setSavingName] = useState(false);
  // Evita salvar duas vezes (Enter seguido de blur ao desabilitar o campo)
  const savingNameRef = useRef(false);
  const [statusToDelete, setStatusToDelete] = useState<StatusItem | null>(null);

  useEffect(() => {
    if (!menuColumnId) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenuColumnId(null);
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [menuColumnId]);

  const runAction = async (action: () => Promise<void>) => {
    try {
      await action();
    } catch (err) {
      showToast(errorMessage(err), 'error');
      throw err;
    }
  };

  // ---- Cards ----
  const handleDragStart = (e: React.DragEvent, taskId: string) => {
    e.dataTransfer.setData('text/plain', taskId);
    setDraggedTaskId(taskId);
  };

  // ---- Colunas ----
  const handleColumnDragStart = (e: React.DragEvent, columnId: string) => {
    e.stopPropagation();
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData(COLUMN_DRAG_TYPE, columnId);
    setDraggedColumnId(columnId);
    setMenuColumnId(null);
  };

  const resetColumnDrag = () => {
    setDraggedColumnId(null);
    setColumnDropIndex(null);
  };

  const moveColumnTo = async (columnId: string, targetIndex: number) => {
    const ids = columns.map((c) => c.id);
    const from = ids.indexOf(columnId);
    if (from === -1) return;
    ids.splice(from, 1);
    // targetIndex refere-se à lista original; ajusta após remover a própria coluna
    ids.splice(targetIndex > from ? targetIndex - 1 : targetIndex, 0, columnId);
    if (ids.every((id, i) => id === columns[i].id)) return;
    await runAction(() => reorderStatuses(projectId, ids)).catch(() => {});
  };

  const handleDragOver = (e: React.DragEvent, columnId: string, index: number) => {
    e.preventDefault();
    if (draggedColumnId) {
      const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
      const dropIndex = e.clientX < rect.left + rect.width / 2 ? index : index + 1;
      if (columnDropIndex !== dropIndex) setColumnDropIndex(dropIndex);
      return;
    }
    if (dragOverColumn !== columnId) {
      setDragOverColumn(columnId);
    }
  };

  const handleDragLeave = () => {
    setDragOverColumn(null);
  };

  const handleDrop = (e: React.DragEvent, columnId: string) => {
    e.preventDefault();
    if (draggedColumnId) {
      if (columnDropIndex !== null) moveColumnTo(draggedColumnId, columnDropIndex);
      resetColumnDrag();
      return;
    }
    const taskId = e.dataTransfer.getData('text/plain') || draggedTaskId;
    const column = columns.find((c) => c.id === columnId);
    if (taskId && column && typeof onUpdateTaskStatus === 'function') {
      onUpdateTaskStatus(taskId, column.name);
    }
    setDraggedTaskId(null);
    setDragOverColumn(null);
  };

  // ---- Renomear ----
  const startRename = (col: StatusItem) => {
    setMenuColumnId(null);
    setEditingColumnId(col.id);
    setEditingName(col.name);
  };

  const cancelRename = () => {
    setEditingColumnId(null);
    setEditingName('');
  };

  const saveRename = async () => {
    const col = columns.find((c) => c.id === editingColumnId);
    const trimmed = editingName.trim();
    if (!col || savingNameRef.current) return;
    if (!trimmed || trimmed === col.name) {
      cancelRename();
      return;
    }
    savingNameRef.current = true;
    setSavingName(true);
    try {
      await runAction(() => renameStatus(projectId, col.id, trimmed));
      cancelRename();
    } catch {
      // Mantém o campo aberto para correção (ex.: nome duplicado)
    } finally {
      savingNameRef.current = false;
      setSavingName(false);
    }
  };

  const taskCountFor = (status: StatusItem | null) =>
    status
      ? workspaceTasks.filter((t) => t.projectId === projectId && statusKey(t.status) === statusKey(status.name)).length
      : 0;

  const isOverdue = (dateString?: string, status?: TaskStatus) => {
    if (!dateString || isDone(status)) return false;
    // Data de calendário local: prazo para hoje não é atrasado.
    return isCalendarDateBefore(dateString);
  };

  const menuItemClass =
    'w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-fg-muted hover:bg-hover transition-colors disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent text-left';

  return (
    <>
    <div className="flex gap-4 overflow-x-auto pb-6 pt-1 select-none min-h-[600px] w-full">
      {columns.map((col, index) => {
        const colTasks = tasks.filter((t) => statusKey(t.status) === statusKey(col.name));
        const isColumnOver = !draggedColumnId && dragOverColumn === col.id;
        const isDraggingThis = draggedColumnId === col.id;
        const showDropBefore = !!draggedColumnId && columnDropIndex === index;
        const showDropAfter = !!draggedColumnId && index === columns.length - 1 && columnDropIndex === columns.length;
        const isEditing = editingColumnId === col.id;
        const isMenuOpen = menuColumnId === col.id;

        return (
          <div
            key={col.id}
            onDragOver={(e) => handleDragOver(e, col.id, index)}
            onDragLeave={handleDragLeave}
            onDrop={(e) => handleDrop(e, col.id)}
            className={`relative flex-shrink-0 w-[85vw] max-w-80 sm:w-80 rounded-xl flex flex-col transition-all ${
              isColumnOver
                ? 'bg-brand-50/50 border-2 border-dashed border-brand-400'
                : 'bg-surface-sunken/70 border border-line'
            } ${isDraggingThis ? 'opacity-40 scale-[0.98]' : ''}`}
          >
            {/* Indicador de posição durante o arraste de colunas */}
            {showDropBefore && (
              <div className="absolute -left-[10px] top-0 bottom-0 w-1 rounded-full bg-brand-500 shadow-[0_0_0_3px_rgba(99,102,241,0.15)] pointer-events-none" />
            )}
            {showDropAfter && (
              <div className="absolute -right-[10px] top-0 bottom-0 w-1 rounded-full bg-brand-500 shadow-[0_0_0_3px_rgba(99,102,241,0.15)] pointer-events-none" />
            )}

            {/* Column Header */}
            <div
              draggable={canManage && !isEditing}
              onDragStart={(e) => handleColumnDragStart(e, col.id)}
              onDragEnd={resetColumnDrag}
              className={`group/header p-3.5 pb-2 flex items-center justify-between gap-2 ${
                canManage && !isEditing ? 'cursor-grab active:cursor-grabbing' : ''
              }`}
            >
              <div className="flex items-center gap-2 min-w-0 flex-1">
                {canManage && (
                  <GripVertical
                    aria-hidden
                    className="w-3.5 h-3.5 -ml-1.5 shrink-0 text-slate-300 sm:opacity-0 group-hover/header:opacity-100 transition-opacity"
                  />
                )}
                <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: col.color }} />
                {isEditing ? (
                  <input
                    type="text"
                    autoFocus
                    value={editingName}
                    disabled={savingName}
                    onChange={(e) => setEditingName(e.target.value)}
                    onFocus={(e) => e.target.select()}
                    onBlur={saveRename}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        saveRename();
                      } else if (e.key === 'Escape') {
                        cancelRename();
                      }
                    }}
                    aria-label="Nome do status"
                    className="select-text min-w-0 flex-1 text-xs font-bold tracking-wider uppercase text-fg bg-surface border border-brand-300 rounded-md px-1.5 py-0.5 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
                  />
                ) : (
                  <h3
                    onDoubleClick={canManage ? () => startRename(col) : undefined}
                    title={col.name}
                    className="text-xs font-bold tracking-wider uppercase text-fg-muted truncate"
                  >
                    {col.name}
                  </h3>
                )}
                {!isEditing && (
                  <>
                    <span className="text-[11px] font-semibold text-fg-placeholder bg-surface/80 px-1.5 py-0.5 rounded-md border border-line shadow-card shrink-0">
                      {colTasks.length}
                    </span>
                    {col.isDefault && (
                      <span title="Status inicial das novas tarefas" className="shrink-0 text-fg-placeholder">
                        <Flag className="w-3 h-3" />
                      </span>
                    )}
                    {col.isDone && (
                      <span title="Status de conclusão" className="shrink-0 text-success">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      </span>
                    )}
                  </>
                )}
              </div>
              <div className="flex items-center gap-0.5 shrink-0">
                {onQuickAddTask && (
                  <button
                    type="button"
                    onClick={() => onQuickAddTask(col.name)}
                    title={`Adicionar tarefa em ${col.name}`}
                    className="text-fg-placeholder hover:text-brand-600 hover:bg-surface/80 p-1 rounded-full transition-colors"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                )}
                {canManage && (
                  <div className="relative" ref={isMenuOpen ? menuRef : undefined}>
                    <button
                      type="button"
                      onClick={() => setMenuColumnId(isMenuOpen ? null : col.id)}
                      title="Opções do status"
                      aria-haspopup="menu"
                      aria-expanded={isMenuOpen}
                      className={`p-1 rounded-full transition-colors ${
                        isMenuOpen
                          ? 'text-brand-600 bg-surface/80'
                          : 'text-fg-placeholder hover:text-brand-600 hover:bg-surface/80'
                      }`}
                    >
                      <MoreHorizontal className="w-4 h-4" />
                    </button>
                    {isMenuOpen && (
                      <div
                        role="menu"
                        className="absolute right-0 top-full mt-1 w-56 bg-surface rounded-xl shadow-lg border border-line py-1 z-20 cursor-default"
                      >
                        <button type="button" role="menuitem" className={menuItemClass} onClick={() => startRename(col)}>
                          <Pencil className="w-3.5 h-3.5 text-fg-placeholder" />
                          Renomear
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          className={menuItemClass}
                          disabled={index === 0}
                          onClick={() => {
                            setMenuColumnId(null);
                            moveColumnTo(col.id, index - 1);
                          }}
                        >
                          <ArrowLeft className="w-3.5 h-3.5 text-fg-placeholder" />
                          Mover para a esquerda
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          className={menuItemClass}
                          disabled={index === columns.length - 1}
                          onClick={() => {
                            setMenuColumnId(null);
                            moveColumnTo(col.id, index + 2);
                          }}
                        >
                          <ArrowRight className="w-3.5 h-3.5 text-fg-placeholder" />
                          Mover para a direita
                        </button>
                        <div className="my-1 border-t border-divider" />
                        <button
                          type="button"
                          role="menuitem"
                          className={menuItemClass}
                          disabled={!!col.isDefault}
                          onClick={() => {
                            setMenuColumnId(null);
                            runAction(() => setStatusRole(projectId, col.id, 'isDefault')).catch(() => {});
                          }}
                        >
                          <Flag className="w-3.5 h-3.5 text-fg-placeholder" />
                          {col.isDefault ? 'Status inicial atual' : 'Definir como status inicial'}
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          className={menuItemClass}
                          disabled={!!col.isDone}
                          onClick={() => {
                            setMenuColumnId(null);
                            runAction(() => setStatusRole(projectId, col.id, 'isDone')).catch(() => {});
                          }}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5 text-fg-placeholder" />
                          {col.isDone ? 'Status de conclusão atual' : 'Definir como status de conclusão'}
                        </button>
                        <div className="my-1 border-t border-divider" />
                        <button
                          type="button"
                          role="menuitem"
                          className={`${menuItemClass} !text-rose-600 hover:!bg-rose-50`}
                          disabled={columns.length <= 1}
                          title={columns.length <= 1 ? 'É necessário manter ao menos um status.' : undefined}
                          onClick={() => {
                            setMenuColumnId(null);
                            setStatusToDelete(col);
                          }}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Excluir status
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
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
                    className="group bg-surface p-3.5 rounded-xl border border-line shadow-xs hover:shadow-lg hover:-translate-y-0.5 hover:border-brand-400 transition-all cursor-pointer active:cursor-grabbing relative"
                  >
                    {/* Tags */}
                    {task.tags && task.tags.length > 0 && (
                      <div className="flex flex-wrap gap-1 mb-2">
                        {task.tags.slice(0, 3).map((tg, idx) => (
                          <span
                            key={idx}
                            className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-surface-sunken text-fg-muted border border-line"
                          >
                            {tg}
                          </span>
                        ))}
                        {task.tags.length > 3 && (
                          <span className="text-[10px] text-fg-placeholder self-center">
                            +{task.tags.length - 3}
                          </span>
                        )}
                      </div>
                    )}

                    {/* Title */}
                    <h4 className="text-sm font-semibold text-fg group-hover:text-brand-600 transition-colors leading-snug line-clamp-2">
                      {task.title}
                    </h4>
                    <div className="mt-1.5 empty:hidden">
                      <WorkflowStageBadge task={task} />
                    </div>

                    {/* Subtask Progress (if any) */}
                    {/* Tarefa no fluxo de etapas não usa subtarefas (o selo mostra a etapa) */}
                    {!task.workflow && task.subtasksCount > 0 && (
                      <div className="mt-2.5 pt-2 border-t border-divider">
                        <div className="flex items-center justify-between text-[11px] text-fg-subtle mb-1">
                          <span className="flex items-center gap-1">
                            <CheckSquare className="w-3 h-3 text-fg-placeholder" />
                            <span>
                              {task.completedSubtasksCount}/{task.subtasksCount}
                            </span>
                          </span>
                          <span className="font-semibold text-fg-muted">{task.progress}%</span>
                        </div>
                        <ProgressBar progress={task.progress} size="xs" color="brand" />
                      </div>
                    )}

                    {/* Card Footer: Priority, Due Date, Assignee */}
                    <div className="mt-3 pt-2.5 border-t border-divider flex items-center justify-between gap-2">
                      <PriorityBadge priority={task.priority} size="sm" />

                      <div className="flex items-center gap-2">
                        {task.dueDate && (
                          <span
                            className={`flex items-center gap-1 text-[11px] font-medium ${
                              overdue
                                ? 'text-danger bg-danger-soft px-1.5 py-0.5 rounded border border-rose-200'
                                : 'text-fg-subtle'
                            }`}
                          >
                            {overdue ? (
                              <AlertCircle className="w-3 h-3 text-danger" />
                            ) : (
                              <Calendar className="w-3 h-3 text-fg-placeholder" />
                            )}
                            <span>{formatCalendarDate(task.dueDate)}</span>
                          </span>
                        )}

                        <Avatar
                          name={resolveMemberName(members, task.assigneeId, task.assigneeName) || 'Não atribuído'}
                          photoURL={task.assigneePhoto}
                          size="sm"
                        />
                      </div>
                    </div>
                  </div>
                );
              })}

              {colTasks.length === 0 && (
                <div className="h-24 flex items-center justify-center border-2 border-dashed border-line rounded-lg text-fg-placeholder text-xs">
                  Nenhuma tarefa
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>

    <DeleteStatusDialog
      isOpen={!!statusToDelete}
      status={statusToDelete}
      otherStatuses={columns.filter((c) => c.id !== statusToDelete?.id)}
      taskCount={taskCountFor(statusToDelete)}
      onClose={() => setStatusToDelete(null)}
      onConfirm={(options) => runAction(() => deleteStatus(projectId, statusToDelete!.id, options))}
    />
    </>
  );
};
