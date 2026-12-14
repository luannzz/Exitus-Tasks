/**
 * Janelas das Sprints (P-006): adicionar tarefas existentes, transferir uma
 * demanda e encerrar a sprint (com transferência das pendências).
 * Nenhuma delas cria ou copia tarefas: só mudam o vínculo `sprintId`.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import type { Sprint, Task } from '../../types/index.ts';
import { useWorkspace } from '../../contexts/WorkspaceContext.tsx';
import { useTaskStatuses } from '../../hooks/useTaskStatuses.ts';
import { formatCalendarDate } from '../../utils/dateUtils.ts';
import { formatSprintPeriod, sprintPhase } from '../../utils/sprints.ts';
import { Modal } from '../ui/Modal.tsx';
import { PriorityBadge } from '../ui/Badge.tsx';
import { inputClass, labelClass, primaryBtn, ghostBtn } from './sprintUi.tsx';

/** Sprints que podem receber demandas: não encerradas, exceto a atual. */
function useTargetSprints(currentId: string) {
  const { sprints } = useWorkspace();
  return useMemo(
    () =>
      sprints
        .filter((sp) => sp.id !== currentId && sprintPhase(sp) !== 'closed')
        .sort((a, b) => a.startDate.localeCompare(b.startDate)),
    [sprints, currentId]
  );
}

const SprintSelect: React.FC<{ id: string; value: string; onChange: (v: string) => void; options: Sprint[]; emptyLabel: string }> = ({
  id,
  value,
  onChange,
  options,
  emptyLabel,
}) => (
  <select id={id} value={value} onChange={(e) => onChange(e.target.value)} className={inputClass}>
    <option value="">{emptyLabel}</option>
    {options.map((sp) => (
      <option key={sp.id} value={sp.id}>
        {sp.name} ({formatSprintPeriod(sp)})
      </option>
    ))}
  </select>
);

// ---------------------------------------------------------------------------

export const AddExistingTasksModal: React.FC<{ isOpen: boolean; onClose: () => void; sprint: Sprint }> = ({ isOpen, onClose, sprint }) => {
  const { tasks, projects, sprints, linkTasksToSprint } = useWorkspace();
  const { isTaskDone } = useTaskStatuses();
  const [search, setSearch] = useState('');
  const [projectFilter, setProjectFilter] = useState<string>('SPRINT');
  const [showDone, setShowDone] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setSearch('');
      setProjectFilter('SPRINT');
      setShowDone(false);
      setSelected([]);
    }
  }, [isOpen]);

  const projectName = (id: string) => projects.find((p) => p.id === id)?.name || 'Projeto';
  const sprintName = (id: string) => sprints.find((sp) => sp.id === id)?.name;

  const candidates = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tasks
      .filter((t) => t.sprintId !== sprint.id)
      .filter((t) =>
        projectFilter === 'ALL' ? true : projectFilter === 'SPRINT' ? sprint.projectIds.includes(t.projectId) : t.projectId === projectFilter
      )
      .filter((t) => showDone || !isTaskDone(t))
      .filter((t) => !q || t.title.toLowerCase().includes(q))
      .sort((a, b) => Number(!!a.sprintId) - Number(!!b.sprintId) || a.title.localeCompare(b.title, 'pt-BR'))
      .slice(0, 150);
  }, [tasks, sprint, projectFilter, showDone, search, isTaskDone]);

  const submit = async () => {
    setSaving(true);
    try {
      await linkTasksToSprint(sprint.id, selected);
      onClose();
    } catch {
      /* contexto avisou */
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Adicionar tarefas existentes" description="As tarefas continuam no projeto delas; a sprint só passa a acompanhá-las." maxWidth="2xl">
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar pelo título"
              aria-label="Buscar tarefas"
              className={`${inputClass} pl-9`}
            />
          </div>
          <select value={projectFilter} onChange={(e) => setProjectFilter(e.target.value)} aria-label="Filtrar por projeto" className={`${inputClass} sm:w-56`}>
            <option value="SPRINT">Projetos da sprint</option>
            <option value="ALL">Todos os projetos</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
        <label className="inline-flex items-center gap-2 text-xs text-slate-600">
          <input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} className="accent-brand-600" />
          Mostrar tarefas concluídas
        </label>

        <ul className="max-h-[45vh] overflow-y-auto rounded-xl border border-slate-200 divide-y divide-slate-100">
          {candidates.length === 0 && <li className="py-10 text-center text-xs text-slate-400">Nenhuma tarefa encontrada.</li>}
          {candidates.map((t: Task) => {
            const inOther = !!t.sprintId;
            const checked = selected.includes(t.id);
            return (
              <li key={t.id}>
                <label className={`flex items-center gap-3 px-3 py-2.5 ${inOther ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer hover:bg-brand-50/60'}`}>
                  <input
                    type="checkbox"
                    disabled={inOther}
                    checked={checked}
                    onChange={() => setSelected((l) => (checked ? l.filter((x) => x !== t.id) : [...l, t.id]))}
                    className="accent-brand-600"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold text-slate-800 truncate">{t.title}</span>
                    <span className="block text-[11px] text-slate-400 truncate">
                      {projectName(t.projectId)}
                      {t.assigneeName ? ` · ${t.assigneeName}` : ''}
                      {inOther ? ` · já está na sprint "${sprintName(t.sprintId!) || 'outra sprint'}"` : ''}
                    </span>
                  </span>
                  <PriorityBadge priority={t.priority} size="sm" />
                  {t.dueDate && <span className="text-[11px] text-slate-500 shrink-0">{formatCalendarDate(t.dueDate)}</span>}
                </label>
              </li>
            );
          })}
        </ul>

        <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-100">
          <span className="text-xs text-slate-500">{selected.length} selecionada(s)</span>
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className={ghostBtn}>
              Cancelar
            </button>
            <button type="button" disabled={saving || selected.length === 0} onClick={submit} className={primaryBtn}>
              {saving ? 'Adicionando...' : `Adicionar à sprint${selected.length ? ` (${selected.length})` : ''}`}
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
};

// ---------------------------------------------------------------------------

export const TransferTaskModal: React.FC<{ isOpen: boolean; onClose: () => void; sprint: Sprint; task: Task | null }> = ({
  isOpen,
  onClose,
  sprint,
  task,
}) => {
  const { transferSprintTasks } = useWorkspace();
  const targets = useTargetSprints(sprint.id);
  const [target, setTarget] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (isOpen) setTarget(targets[0]?.id ?? '');
  }, [isOpen, task?.id]);

  const submit = async () => {
    if (!task || !target) return;
    setSaving(true);
    try {
      await transferSprintTasks(sprint.id, target, [task.id]);
      onClose();
    } catch {
      /* contexto avisou */
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Mover para outra sprint" maxWidth="md">
      <div className="space-y-4">
        <p className="text-sm text-slate-600">
          <strong className="text-slate-900">{task?.title}</strong> sai de "{sprint.name}" e passa para a sprint escolhida. A tarefa é a mesma: projeto,
          responsável, prazo e histórico não mudam.
        </p>
        {targets.length === 0 ? (
          <p className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-800">
            Não há outra sprint planejada ou em andamento. Crie a próxima sprint primeiro.
          </p>
        ) : (
          <div>
            <label className={labelClass} htmlFor="transfer-target">
              Sprint de destino
            </label>
            <SprintSelect id="transfer-target" value={target} onChange={setTarget} options={targets} emptyLabel="Escolha uma sprint" />
          </div>
        )}
        <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
          <button type="button" onClick={onClose} className={ghostBtn}>
            Cancelar
          </button>
          <button type="button" disabled={saving || !target} onClick={submit} className={primaryBtn}>
            {saving ? 'Movendo...' : 'Mover tarefa'}
          </button>
        </div>
      </div>
    </Modal>
  );
};

// ---------------------------------------------------------------------------

export const CloseSprintModal: React.FC<{ isOpen: boolean; onClose: () => void; sprint: Sprint; sprintTasks: Task[] }> = ({
  isOpen,
  onClose,
  sprint,
  sprintTasks,
}) => {
  const { closeSprint, projects } = useWorkspace();
  const { isTaskDone } = useTaskStatuses();
  const targets = useTargetSprints(sprint.id);
  const pending = useMemo(() => sprintTasks.filter((t) => !isTaskDone(t)), [sprintTasks, isTaskDone]);
  const doneCount = sprintTasks.length - pending.length;
  const [target, setTarget] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setTarget(targets[0]?.id ?? '');
    setSelected(pending.map((t) => t.id));
  }, [isOpen]);

  const submit = async () => {
    setSaving(true);
    try {
      await closeSprint(sprint.id, target && selected.length ? { toSprintId: target, taskIds: selected } : null);
      onClose();
    } catch {
      /* contexto avisou */
    } finally {
      setSaving(false);
    }
  };

  const projectName = (id: string) => projects.find((p) => p.id === id)?.name || 'Projeto';

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Encerrar sprint" description={`${sprint.name} · ${formatSprintPeriod(sprint)}`} maxWidth="xl">
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-xl bg-emerald-50 px-4 py-3">
            <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-emerald-700">Concluídas</p>
            <p className="text-2xl font-extrabold text-emerald-700 tabular-nums">{doneCount}</p>
          </div>
          <div className="rounded-xl bg-amber-50 px-4 py-3">
            <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-amber-700">Pendentes</p>
            <p className="text-2xl font-extrabold text-amber-700 tabular-nums">{pending.length}</p>
          </div>
        </div>

        {pending.length > 0 && (
          <>
            <div>
              <label className={labelClass} htmlFor="close-target">
                Transferir pendências para
              </label>
              <SprintSelect
                id="close-target"
                value={target}
                onChange={setTarget}
                options={targets}
                emptyLabel="Não transferir (ficam registradas nesta sprint)"
              />
              {targets.length === 0 && (
                <p className="mt-1 text-[11px] text-slate-500">Para transferir, crie antes a próxima sprint.</p>
              )}
            </div>
            {target && (
              <ul className="max-h-56 overflow-y-auto rounded-xl border border-slate-200 divide-y divide-slate-100">
                {pending.map((t) => {
                  const checked = selected.includes(t.id);
                  return (
                    <li key={t.id}>
                      <label className="flex items-center gap-3 px-3 py-2 cursor-pointer hover:bg-brand-50/60">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => setSelected((l) => (checked ? l.filter((x) => x !== t.id) : [...l, t.id]))}
                          className="accent-brand-600"
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-semibold text-slate-800 truncate">{t.title}</span>
                          <span className="block text-[11px] text-slate-400">{projectName(t.projectId)}</span>
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        )}

        <p className="text-xs text-slate-500">
          As tarefas concluídas continuam registradas nesta sprint. Depois de encerrada, a sprint não recebe novas demandas, mas pode ser reaberta.
        </p>

        <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
          <button type="button" onClick={onClose} className={ghostBtn}>
            Cancelar
          </button>
          <button type="button" disabled={saving} onClick={submit} className={primaryBtn}>
            {saving
              ? 'Encerrando...'
              : target && selected.length
                ? `Encerrar e transferir ${selected.length}`
                : 'Encerrar sprint'}
          </button>
        </div>
      </div>
    </Modal>
  );
};
