import React, { useMemo, useState } from 'react';
import { Task } from '../../types/index.ts';
import { useWorkspace } from '../../contexts/WorkspaceContext.tsx';
import { useProjectStatuses } from '../../hooks/useTaskStatuses.ts';
import { isCalendarDateBefore, formatCalendarDate } from '../../utils/dateUtils.ts';
import { resolveMemberName } from '../../utils/memberName.ts';
import { Avatar } from '../ui/Avatar.tsx';
import { PriorityBadge, StatusBadge } from '../ui/Badge.tsx';
import { ProgressBar } from '../ui/ProgressBar.tsx';
import { WorkflowStageBadge } from './WorkflowStageBadge.tsx';
import { AlertCircle, Calendar, CheckSquare, Columns3, List, UserX } from 'lucide-react';

interface AssigneeViewProps {
  // Projeto selecionado e suas tarefas (todas; as concluídas são descartadas aqui).
  projectId: string;
  tasks: Task[];
  onSelectTask: (task: Task) => void;
}

// Chave do grupo/filtro de tarefas sem responsável.
const UNASSIGNED = '__none__';

// Modo de exibição (lembrado no navegador): lista agrupada ou Kanban com uma coluna por pessoa.
type AssigneeLayout = 'list' | 'kanban';
const LAYOUT_KEY = 'prisma_assignee_view_layout';
const readLayout = (): AssigneeLayout => {
  try {
    return localStorage.getItem(LAYOUT_KEY) === 'kanban' ? 'kanban' : 'list';
  } catch {
    return 'list';
  }
};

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
 * Dois modos: Lista (grupos empilhados) e Kanban (uma coluna por pessoa),
 * só de leitura — clicar no card abre a tarefa.
 */
export const AssigneeView: React.FC<AssigneeViewProps> = ({ projectId, tasks, onSelectTask }) => {
  const { members } = useWorkspace();
  const { isDone, colorOf } = useProjectStatuses(projectId);
  const [filterAssignee, setFilterAssignee] = useState('ALL');
  const [layout, setLayoutState] = useState<AssigneeLayout>(readLayout);
  const setLayout = (next: AssigneeLayout) => {
    setLayoutState(next);
    try {
      localStorage.setItem(LAYOUT_KEY, next);
    } catch {
      /* sem localStorage: só não lembra a escolha */
    }
  };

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

        <div className="flex items-center gap-2">
          <div role="group" aria-label="Modo de exibição" className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
            {([
              { id: 'list', label: 'Lista', icon: List },
              { id: 'kanban', label: 'Kanban', icon: Columns3 },
            ] as const).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                aria-pressed={layout === id}
                onClick={() => setLayout(id)}
                className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md text-xs font-bold transition-colors ${
                  layout === id ? 'bg-brand-600 text-white' : 'text-slate-600 hover:bg-brand-50 hover:text-brand-700'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {label}
              </button>
            ))}
          </div>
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
      </div>

      {visibleGroups.length === 0 && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm py-16 text-center text-slate-400 text-xs">
          Nenhuma tarefa em aberto neste projeto.
        </div>
      )}

      {layout === 'kanban' && visibleGroups.length > 0 && (
        <div className="flex gap-4 overflow-x-auto pb-6 pt-1 w-full">
          {visibleGroups.map((group) => (
            <section
              key={group.key}
              aria-label={`Tarefas de ${group.name}`}
              className="flex-shrink-0 w-[85vw] max-w-80 sm:w-80 rounded-xl flex flex-col bg-slate-100/70 border border-slate-200/70"
            >
              <header className="p-3.5 pb-2 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  {group.key === UNASSIGNED ? (
                    <span className="w-7 h-7 rounded-full bg-slate-200 text-slate-500 grid place-items-center shrink-0">
                      <UserX className="w-3.5 h-3.5" />
                    </span>
                  ) : (
                    <Avatar name={group.name} photoURL={group.photoURL} size="sm" />
                  )}
                  <h2 title={group.name} className="text-sm font-bold text-slate-800 truncate">
                    {group.name}
                  </h2>
                </div>
                <span className="text-[11px] font-semibold text-slate-400 bg-white/80 px-1.5 py-0.5 rounded-md border border-slate-200/60 shrink-0 tabular-nums">
                  {group.tasks.length}
                </span>
              </header>

              <div className="p-2 space-y-2.5 flex-1 overflow-y-auto max-h-[calc(100vh-280px)]">
                {group.tasks.map((task) => {
                  const overdue = !!task.dueDate && isCalendarDateBefore(task.dueDate);
                  return (
                    <div
                      key={task.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => onSelectTask(task)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onSelectTask(task);
                        }
                      }}
                      className="group bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs hover:shadow-lg hover:-translate-y-0.5 hover:border-brand-400 transition-all cursor-pointer"
                    >
                      <h3 className="text-sm font-semibold text-slate-900 group-hover:text-brand-600 transition-colors leading-snug line-clamp-2">
                        {task.title}
                      </h3>
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        <StatusBadge status={task.status} color={colorOf(task.status)} size="sm" />
                        <WorkflowStageBadge task={task} />
                      </div>

                      {/* Mesmo critério do Kanban do projeto: tarefa no fluxo não usa subtarefas */}
                      {!task.workflow && task.subtasksCount > 0 && (
                        <div className="mt-2.5 pt-2 border-t border-slate-100">
                          <div className="flex items-center justify-between text-[11px] text-slate-500 mb-1">
                            <span className="flex items-center gap-1">
                              <CheckSquare className="w-3 h-3 text-slate-400" />
                              {task.completedSubtasksCount}/{task.subtasksCount}
                            </span>
                            <span className="font-semibold text-slate-600">{task.progress}%</span>
                          </div>
                          <ProgressBar progress={task.progress} size="xs" color="brand" />
                        </div>
                      )}

                      <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2">
                        <PriorityBadge priority={task.priority} size="sm" />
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
                            {formatCalendarDate(task.dueDate)}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}

      {layout === 'list' && (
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
      )}
    </div>
  );
};
