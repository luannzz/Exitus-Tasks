import React, { useMemo, useState } from 'react';
import { Task } from '../../types/index.ts';
import { useWorkspace } from '../../contexts/WorkspaceContext.tsx';
import { useProjectStatuses } from '../../hooks/useTaskStatuses.ts';
import { isCalendarDateBefore, formatCalendarDate } from '../../utils/dateUtils.ts';
import { resolveMemberName } from '../../utils/memberName.ts';
import { Avatar } from '../ui/Avatar.tsx';
import { PriorityBadge, StatusBadge } from '../ui/Badge.tsx';
import { AlertCircle, Calendar, UserX } from 'lucide-react';

interface AssigneeViewProps {
  // Projeto selecionado e suas tarefas (todas; as concluídas são descartadas aqui).
  projectId: string;
  tasks: Task[];
  onSelectTask: (task: Task) => void;
}

// Chave do grupo/filtro de tarefas sem responsável.
const UNASSIGNED = '__none__';

interface Group {
  key: string;
  name: string;
  photoURL?: string;
  tasks: Task[];
}

/**
 * Visualização "Por responsável" de um projeto (P-005), ao lado de Kanban,
 * Lista e Calendário. Mostra as tarefas não concluídas do projeto agrupadas
 * pela pessoa responsável (assigneeId), com um grupo "Sem responsável".
 * "Não concluída" = fora do status de conclusão (isDone) do projeto.
 * Usa apenas o mecanismo de atribuição existente (um responsável por tarefa).
 */
export const AssigneeView: React.FC<AssigneeViewProps> = ({ projectId, tasks, onSelectTask }) => {
  const { members } = useWorkspace();
  const { isDone, colorOf } = useProjectStatuses(projectId);
  const [filterAssignee, setFilterAssignee] = useState('ALL');

  const activeTasks = useMemo(() => tasks.filter((t) => !isDone(t.status)), [tasks, isDone]);

  const groups = useMemo(() => {
    const map = new Map<string, Group>();

    activeTasks.forEach((task) => {
      const key = task.assigneeId || UNASSIGNED;
      let group = map.get(key);
      if (!group) {
        group =
          key === UNASSIGNED
            ? { key, name: 'Sem responsável', tasks: [] }
            : {
                key,
                name: resolveMemberName(members, task.assigneeId, task.assigneeName) || 'Ex-membro',
                photoURL: task.assigneePhoto,
                tasks: [],
              };
        map.set(key, group);
      }
      group.tasks.push(task);
    });

    // Dentro do grupo: atrasadas/prazo mais próximo primeiro; sem prazo ao fim.
    const dueTime = (t: Task) => (t.dueDate ? new Date(t.dueDate).getTime() : Number.POSITIVE_INFINITY);
    const list = Array.from(map.values());
    list.forEach((g) => g.tasks.sort((a, b) => dueTime(a) - dueTime(b)));
    return list.sort((a, b) => {
      if (a.key === UNASSIGNED) return 1;
      if (b.key === UNASSIGNED) return -1;
      return a.name.localeCompare(b.name, 'pt-BR');
    });
  }, [members, activeTasks]);

  // Filtro selecionado deixou de existir (ex.: tarefa reatribuída): volta para todas.
  const filterExists = filterAssignee === 'ALL' || groups.some((g) => g.key === filterAssignee);
  const effectiveFilter = filterExists ? filterAssignee : 'ALL';

  const visibleGroups =
    effectiveFilter === 'ALL' ? groups : groups.filter((g) => g.key === effectiveFilter);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-600">
          Tarefas não concluídas deste projeto, agrupadas por pessoa responsável.
        </p>

        <select
          value={effectiveFilter}
          onChange={(e) => setFilterAssignee(e.target.value)}
          aria-label="Filtrar por pessoa"
          className="text-xs font-medium bg-white border border-slate-200 rounded-lg py-2 px-2.5 text-slate-700 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
        >
          <option value="ALL">Todas as pessoas ({activeTasks.length})</option>
          {groups
            .filter((g) => g.key !== UNASSIGNED)
            .map((g) => (
              <option key={g.key} value={g.key}>
                {g.name} ({g.tasks.length})
              </option>
            ))}
          {groups.some((g) => g.key === UNASSIGNED) && (
            <option value={UNASSIGNED}>
              Sem responsável ({groups.find((g) => g.key === UNASSIGNED)?.tasks.length ?? 0})
            </option>
          )}
        </select>
      </div>

      {visibleGroups.length === 0 && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm py-16 text-center text-slate-400 text-xs">
          Nenhuma tarefa em aberto neste projeto.
        </div>
      )}

      <div className="space-y-5">
        {visibleGroups.map((group) => (
          <section
            key={group.key}
            className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden"
          >
            <header className="px-4 py-3 border-b border-slate-100 bg-slate-50/70 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                {group.key === UNASSIGNED ? (
                  <span className="w-8 h-8 rounded-full bg-slate-200 text-slate-500 grid place-items-center shrink-0">
                    <UserX className="w-4 h-4" />
                  </span>
                ) : (
                  <Avatar name={group.name} photoURL={group.photoURL} size="md" />
                )}
                <h2 className="text-sm font-bold text-slate-900 truncate">{group.name}</h2>
              </div>
              <span className="min-w-[22px] text-center text-[11px] font-extrabold px-2 py-0.5 rounded-full bg-brand-100 text-brand-700 tabular-nums">
                {group.tasks.length} {group.tasks.length === 1 ? 'tarefa' : 'tarefas'}
              </span>
            </header>

            <div className="divide-y divide-slate-100">
                {group.tasks.map((task) => {
                  const overdue = !!task.dueDate && isCalendarDateBefore(task.dueDate);
                  return (
                    <div
                      key={task.id}
                      onClick={() => onSelectTask(task)}
                      className="px-4 py-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 hover:bg-slate-50/80 transition-colors cursor-pointer group"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-slate-900 group-hover:text-brand-600 truncate">
                          {task.title}
                        </p>
                        <div className="flex flex-wrap items-center gap-2 mt-1">
                          <PriorityBadge priority={task.priority} size="sm" />
                          <StatusBadge status={task.status} color={colorOf(task.status)} size="sm" />
                        </div>
                      </div>

                      {task.dueDate && (
                        <span
                          className={`text-xs font-semibold flex items-center gap-1 shrink-0 ${
                            overdue ? 'text-rose-600 bg-rose-50 px-2 py-1 rounded-md' : 'text-slate-500'
                          }`}
                        >
                          {overdue && <AlertCircle className="w-3.5 h-3.5 text-rose-500" />}
                          <Calendar className="w-3.5 h-3.5 text-slate-400" />
                          {formatCalendarDate(task.dueDate, { day: '2-digit', month: '2-digit', year: 'numeric' })}
                        </span>
                      )}
                    </div>
                  );
                })}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
};
