/**
 * Detalhes de uma sprint (P-006): planejamento, indicadores e as demandas
 * agrupadas por projeto. Tudo vem das tarefas reais (task.sprintId), então o
 * que muda no projeto aparece aqui na hora.
 */
import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRightLeft,
  CalendarDays,
  CheckCircle2,
  Circle,
  FolderPlus,
  ListPlus,
  Lock,
  MoreHorizontal,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
  Unlink,
} from 'lucide-react';
import type { Sprint, Task } from '../../types/index.ts';
import { useWorkspace } from '../../contexts/WorkspaceContext.tsx';
import { useAuth } from '../../contexts/AuthContext.tsx';
import { useTaskStatuses } from '../../hooks/useTaskStatuses.ts';
import { formatCalendarDate, isCalendarDateBefore } from '../../utils/dateUtils.ts';
import { canManageSprint, formatSprintPeriod, isSprintPastEnd, sprintMetrics, sprintPhase } from '../../utils/sprints.ts';
import { resolveMemberName } from '../../utils/memberName.ts';
import { Avatar } from '../ui/Avatar.tsx';
import { PriorityBadge, StatusBadge } from '../ui/Badge.tsx';
import { ProgressBar } from '../ui/ProgressBar.tsx';
import { ConfirmDialog } from '../ui/ConfirmDialog.tsx';
import { SprintFormModal } from './SprintFormModal.tsx';
import { AddExistingTasksModal, CloseSprintModal, TransferTaskModal } from './SprintDialogs.tsx';
import { MemberStack, SprintPhaseBadge, ghostBtn, primaryBtn, secondaryBtn } from './sprintUi.tsx';

type Filter = 'all' | 'pending' | 'done' | 'overdue';
const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: 'Todas' },
  { id: 'pending', label: 'Pendentes' },
  { id: 'done', label: 'Concluídas' },
  { id: 'overdue', label: 'Atrasadas' },
];

interface Props {
  sprint: Sprint;
  onBack: () => void;
  onSelectTask: (task: Task) => void;
  onNewDemand: (projectId?: string) => void;
}

export const SprintDetailView: React.FC<Props> = ({ sprint, onBack, onSelectTask, onNewDemand }) => {
  const { tasks, projects, members, userRole, unlinkTaskFromSprint, deleteSprint, reopenSprint } = useWorkspace();
  const { user } = useAuth();
  const { isTaskDone, taskColor } = useTaskStatuses();

  const [filter, setFilter] = useState<Filter>('all');
  const [menuOpen, setMenuOpen] = useState(false);
  const [rowMenu, setRowMenu] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [closing, setClosing] = useState(false);
  const [transferTask, setTransferTask] = useState<Task | null>(null);
  const [unlinkTarget, setUnlinkTarget] = useState<Task | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);

  const canManage = !!user && canManageSprint(sprint, { uid: user.uid, role: userRole });
  const phase = sprintPhase(sprint);
  const closed = phase === 'closed';

  const sprintTasks = useMemo(() => tasks.filter((t) => t.sprintId === sprint.id), [tasks, sprint.id]);
  const metrics = sprintMetrics(sprintTasks, isTaskDone);
  const isOverdue = (t: Task) => !isTaskDone(t) && !!t.dueDate && isCalendarDateBefore(t.dueDate);

  const visible = sprintTasks.filter((t) =>
    filter === 'all' ? true : filter === 'done' ? isTaskDone(t) : filter === 'pending' ? !isTaskDone(t) : isOverdue(t)
  );

  // Grupos por projeto: os envolvidos (na ordem escolhida) e qualquer outro que tenha demanda.
  const groups = useMemo(() => {
    const ids = [...sprint.projectIds, ...sprintTasks.map((t) => t.projectId).filter((id) => !sprint.projectIds.includes(id))];
    return [...new Set(ids)].map((pid) => ({
      project: projects.find((p) => p.id === pid),
      projectId: pid,
      all: sprintTasks.filter((t) => t.projectId === pid),
    }));
  }, [sprint.projectIds, sprintTasks, projects]);

  const sortTasks = (list: Task[]) =>
    [...list].sort(
      (a, b) =>
        Number(isTaskDone(a)) - Number(isTaskDone(b)) ||
        (a.dueDate || '9999').localeCompare(b.dueDate || '9999') ||
        a.title.localeCompare(b.title, 'pt-BR')
    );

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch {
      /* contexto avisou */
    } finally {
      setBusy(false);
    }
  };

  const creator = members.find((m) => m.userId === sprint.creatorId);
  const stats = [
    { label: 'Demandas', value: metrics.total, tone: 'text-slate-900' },
    { label: 'Concluídas', value: metrics.done, tone: 'text-emerald-600' },
    { label: 'Pendentes', value: metrics.pending, tone: 'text-slate-900' },
    { label: 'Atrasadas', value: metrics.overdue, tone: metrics.overdue > 0 ? 'text-rose-600' : 'text-slate-400' },
  ];

  return (
    <div className="space-y-5">
      <button type="button" onClick={onBack} className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-500 hover:text-brand-700">
        <ArrowLeft className="w-3.5 h-3.5" /> Sprints
      </button>

      {/* Cabeçalho: planejamento + indicadores */}
      <section className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 sm:p-6">
        <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-extrabold tracking-[-0.02em] text-slate-900">{sprint.name}</h1>
              <SprintPhaseBadge sprint={sprint} />
            </div>
            {sprint.description && <p className="mt-1.5 text-sm text-slate-600 max-w-2xl leading-relaxed">{sprint.description}</p>}
            <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-500">
              <span className="inline-flex items-center gap-1.5">
                <CalendarDays className="w-3.5 h-3.5" /> {formatSprintPeriod(sprint)}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Avatar name={creator?.displayName || sprint.creatorName} photoURL={creator?.photoURL} size="xs" />
                Criada por <strong className="text-slate-700">{creator?.displayName || sprint.creatorName}</strong>
              </span>
              <span className="inline-flex items-center gap-2">
                Participantes <MemberStack ids={sprint.participantIds} members={members} max={6} />
              </span>
              {closed && sprint.closedAt && (
                <span className="inline-flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5" /> Encerrada em {formatCalendarDate(sprint.closedAt)}
                  {sprint.closedByName ? ` por ${sprint.closedByName}` : ''}
                </span>
              )}
            </div>
          </div>

          {canManage && (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {!closed && (
                <>
                  <button type="button" onClick={() => onNewDemand()} className={primaryBtn}>
                    <Plus className="w-3.5 h-3.5" /> Nova demanda
                  </button>
                  <button type="button" onClick={() => setAdding(true)} className={secondaryBtn}>
                    <ListPlus className="w-3.5 h-3.5" /> Adicionar existente
                  </button>
                </>
              )}
              <div className="relative">
                <button
                  type="button"
                  aria-label="Mais ações da sprint"
                  aria-expanded={menuOpen}
                  onClick={() => setMenuOpen((v) => !v)}
                  className="w-9 h-9 rounded-full border border-slate-200 bg-white grid place-items-center text-slate-500 hover:bg-slate-50"
                >
                  <MoreHorizontal className="w-4 h-4" />
                </button>
                {menuOpen && (
                  <>
                    <div className="fixed inset-0 z-10" onClick={() => setMenuOpen(false)} />
                    <div role="menu" className="absolute right-0 mt-1 z-20 w-52 bg-white border border-slate-200 rounded-xl shadow-lg py-1">
                      <MenuItem icon={Pencil} label="Editar sprint" onClick={() => { setMenuOpen(false); setEditing(true); }} />
                      {closed ? (
                        <MenuItem icon={RotateCcw} label="Reabrir sprint" onClick={() => { setMenuOpen(false); run(() => reopenSprint(sprint.id)); }} />
                      ) : (
                        <MenuItem icon={Lock} label="Encerrar sprint" onClick={() => { setMenuOpen(false); setClosing(true); }} />
                      )}
                      <div className="my-1 border-t border-slate-100" />
                      <MenuItem icon={Trash2} label="Excluir sprint" danger onClick={() => { setMenuOpen(false); setConfirmDelete(true); }} />
                    </div>
                  </>
                )}
              </div>
            </div>
          )}
        </div>

        <div className="mt-5 pt-5 border-t border-slate-100 grid grid-cols-2 sm:grid-cols-5 gap-4">
          <div className="col-span-2 sm:col-span-1">
            <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-slate-500">Progresso</p>
            <p className="mt-1 text-2xl font-extrabold text-slate-900 tabular-nums">{metrics.progress}%</p>
            <div className="mt-1.5">
              <ProgressBar progress={metrics.progress} size="sm" />
            </div>
          </div>
          {stats.map((s) => (
            <div key={s.label}>
              <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-slate-500">{s.label}</p>
              <p className={`mt-1 text-2xl font-extrabold tabular-nums ${s.tone}`}>{s.value}</p>
            </div>
          ))}
        </div>
      </section>

      {canManage && isSprintPastEnd(sprint) && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3">
          <p className="text-sm text-amber-900">
            O período terminou em <strong>{formatCalendarDate(sprint.endDate)}</strong>. Confira as entregas e encerre a sprint para transferir as pendências.
          </p>
          <button type="button" onClick={() => setClosing(true)} className={secondaryBtn}>
            <Lock className="w-3.5 h-3.5" /> Encerrar sprint
          </button>
        </div>
      )}

      {/* Filtros */}
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filtrar demandas">
        {FILTERS.map((f) => {
          const count =
            f.id === 'all' ? metrics.total : f.id === 'done' ? metrics.done : f.id === 'pending' ? metrics.pending : metrics.overdue;
          const active = filter === f.id;
          return (
            <button
              key={f.id}
              type="button"
              aria-pressed={active}
              onClick={() => setFilter(f.id)}
              className={`inline-flex items-center gap-1.5 h-8 px-3.5 rounded-full text-xs font-bold transition-colors ${
                active ? 'bg-brand-600 text-white' : 'bg-white border border-slate-200 text-slate-600 hover:bg-brand-50 hover:text-brand-700'
              }`}
            >
              {f.label}
              <span className={`tabular-nums ${active ? 'text-white/80' : 'text-slate-400'}`}>{count}</span>
            </button>
          );
        })}
      </div>

      {/* Demandas por projeto */}
      <div className="space-y-4">
        {groups.map(({ project, projectId, all }) => {
          const rows = sortTasks(visible.filter((t) => t.projectId === projectId));
          const done = all.filter(isTaskDone).length;
          const pct = all.length ? Math.round((done / all.length) * 100) : 0;
          if (filter !== 'all' && rows.length === 0) return null;
          return (
            <section key={projectId} className="bg-white rounded-2xl border border-slate-200 shadow-xs">
              <header className="px-4 sm:px-5 py-3 border-b border-slate-100 flex flex-wrap items-center gap-x-4 gap-y-2">
                <div className="flex items-center gap-2.5 min-w-[10rem] flex-1">
                  <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: project?.color || '#94A3B8' }} />
                  <h2 className="text-sm font-bold text-slate-900 truncate">{project?.name || 'Projeto removido'}</h2>
                </div>
                <div className="flex items-center gap-3 text-xs text-slate-500">
                  <span className="tabular-nums">
                    {done}/{all.length} concluídas
                  </span>
                  <div className="w-24">
                    <ProgressBar progress={pct} size="xs" />
                  </div>
                  {canManage && !closed && (
                    <button
                      type="button"
                      onClick={() => onNewDemand(projectId)}
                      className="inline-flex items-center gap-1 text-xs font-bold text-brand-600 hover:text-brand-700"
                      aria-label={`Nova demanda em ${project?.name || 'projeto'}`}
                    >
                      <Plus className="w-3.5 h-3.5" /> Demanda
                    </button>
                  )}
                </div>
              </header>

              {rows.length === 0 ? (
                <p className="px-5 py-5 text-xs text-slate-400">Nenhuma demanda deste projeto ainda.</p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {rows.map((task) => {
                    const done = isTaskDone(task);
                    const overdue = isOverdue(task);
                    const assignee = resolveMemberName(members, task.assigneeId, task.assigneeName);
                    return (
                      <li key={task.id} className="relative group flex items-center hover:bg-brand-50/60 transition-colors last:rounded-b-2xl">
                        <div
                          role="button"
                          tabIndex={0}
                          onClick={() => onSelectTask(task)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              onSelectTask(task);
                            }
                          }}
                          className="flex-1 min-w-0 flex flex-wrap sm:flex-nowrap items-center gap-x-4 gap-y-2 pl-4 sm:pl-5 pr-2 py-3 cursor-pointer"
                        >
                          <span className="shrink-0" aria-label={done ? 'Concluída' : 'Pendente'}>
                            {done ? <CheckCircle2 className="w-[18px] h-[18px] text-emerald-500" /> : <Circle className="w-[18px] h-[18px] text-slate-300" />}
                          </span>
                          <div className="min-w-0 flex-1 basis-[60%] sm:basis-auto">
                            <p className={`text-sm font-semibold truncate group-hover:text-brand-600 ${done ? 'text-slate-500' : 'text-slate-900'}`}>
                              {task.title}
                            </p>
                            <div className="mt-1 flex flex-wrap items-center gap-1.5">
                              <StatusBadge status={task.status} color={taskColor(task)} size="sm" />
                              <PriorityBadge priority={task.priority} size="sm" />
                            </div>
                          </div>
                          <span className="flex items-center gap-1.5 w-40 min-w-0 text-xs text-slate-600 ml-[34px] sm:ml-0">
                            {assignee ? (
                              <>
                                <Avatar name={assignee} photoURL={task.assigneePhoto} size="xs" />
                                <span className="truncate">{assignee}</span>
                              </>
                            ) : (
                              <span className="text-slate-400">Sem responsável</span>
                            )}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 w-24 text-xs font-semibold whitespace-nowrap ${
                              overdue ? 'text-rose-600' : 'text-slate-500'
                            }`}
                          >
                            {overdue && <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />}
                            {task.dueDate ? formatCalendarDate(task.dueDate) : 'Sem prazo'}
                            {overdue && <span className="sr-only">(atrasada)</span>}
                          </span>
                        </div>
                          {/* Fora da área clicável da linha: um botão não fica dentro de outro */}
                          {canManage ? (
                            <button
                              type="button"
                              aria-label={`Ações de ${task.title}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                setRowMenu(rowMenu === task.id ? null : task.id);
                              }}
                              className="mr-3 sm:mr-4 w-8 h-8 rounded-full grid place-items-center text-slate-400 hover:bg-white hover:text-slate-700 shrink-0"
                            >
                              <MoreHorizontal className="w-4 h-4" />
                            </button>
                          ) : (
                            <span className="mr-4 w-8 shrink-0 hidden sm:block" />
                          )}
                        {rowMenu === task.id && (
                          <>
                            <div className="fixed inset-0 z-10" onClick={() => setRowMenu(null)} />
                            <div role="menu" className="absolute right-3 sm:right-4 top-full -mt-2 z-20 w-56 bg-white border border-slate-200 rounded-xl shadow-lg py-1">
                              {!done && (
                                <MenuItem
                                  icon={ArrowRightLeft}
                                  label="Mover para outra sprint"
                                  onClick={() => {
                                    setRowMenu(null);
                                    setTransferTask(task);
                                  }}
                                />
                              )}
                              <MenuItem
                                icon={Unlink}
                                label="Remover da sprint"
                                onClick={() => {
                                  setRowMenu(null);
                                  setUnlinkTarget(task);
                                }}
                              />
                            </div>
                          </>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          );
        })}

        {groups.length === 0 && (
          <div className="bg-white rounded-2xl border border-dashed border-slate-300 py-12 text-center">
            <FolderPlus className="w-6 h-6 text-slate-300 mx-auto" />
            <p className="mt-2 text-sm text-slate-500">Nenhum projeto nesta sprint.</p>
            {canManage && (
              <button type="button" onClick={() => setEditing(true)} className={`${ghostBtn} mt-2 text-brand-600`}>
                Escolher projetos
              </button>
            )}
          </div>
        )}
      </div>

      <SprintFormModal isOpen={editing} onClose={() => setEditing(false)} sprint={sprint} />
      <AddExistingTasksModal isOpen={adding} onClose={() => setAdding(false)} sprint={sprint} />
      <CloseSprintModal isOpen={closing} onClose={() => setClosing(false)} sprint={sprint} sprintTasks={sprintTasks} />
      <TransferTaskModal isOpen={!!transferTask} onClose={() => setTransferTask(null)} sprint={sprint} task={transferTask} />
      <ConfirmDialog
        isOpen={!!unlinkTarget}
        onClose={() => setUnlinkTarget(null)}
        onConfirm={() =>
          run(async () => {
            if (unlinkTarget) await unlinkTaskFromSprint(sprint.id, unlinkTarget.id);
            setUnlinkTarget(null);
          })
        }
        title="Remover da sprint?"
        message={`"${unlinkTarget?.title}" sai desta sprint, mas continua no projeto com responsável, prazo, prioridade e histórico.`}
        confirmText="Remover da sprint"
        isLoading={busy}
      />
      <ConfirmDialog
        isOpen={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        onConfirm={() =>
          run(async () => {
            await deleteSprint(sprint.id);
            setConfirmDelete(false);
            onBack();
          })
        }
        title="Excluir sprint?"
        message={`A sprint "${sprint.name}" será excluída. As ${metrics.total} tarefa(s) dela continuam nos projetos, só sem vínculo com a sprint.`}
        confirmText="Excluir sprint"
        isDanger
        isLoading={busy}
      />
    </div>
  );
};

const MenuItem: React.FC<{ icon: React.ElementType; label: string; onClick: () => void; danger?: boolean }> = ({
  icon: Icon,
  label,
  onClick,
  danger,
}) => (
  <button
    type="button"
    role="menuitem"
    onClick={(e) => {
      e.stopPropagation();
      onClick();
    }}
    className={`w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-left whitespace-nowrap transition-colors ${
      danger ? 'text-rose-600 hover:bg-rose-50' : 'text-slate-700 hover:bg-slate-50'
    }`}
  >
    <Icon className={`w-3.5 h-3.5 shrink-0 ${danger ? '' : 'text-slate-400'}`} />
    {label}
  </button>
);
