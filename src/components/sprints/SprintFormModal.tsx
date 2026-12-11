/**
 * Criar ou editar uma sprint (P-006): nome, objetivo, período, participantes
 * e projetos envolvidos. A validação é a mesma do servidor (validateSprintInput).
 */
import React, { useEffect, useMemo, useState } from 'react';
import { Check } from 'lucide-react';
import type { Sprint } from '../../types/index.ts';
import { useWorkspace } from '../../contexts/WorkspaceContext.tsx';
import { useAuth } from '../../contexts/AuthContext.tsx';
import { todayKey, validateSprintInput } from '../../utils/sprints.ts';
import { Modal } from '../ui/Modal.tsx';
import { Avatar } from '../ui/Avatar.tsx';
import { inputClass, labelClass, primaryBtn, ghostBtn } from './sprintUi.tsx';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  sprint?: Sprint | null; // presente = editar
  onSaved?: (sprint: Sprint) => void;
}

const addDays = (key: string, days: number) => {
  const [y, m, d] = key.split('-').map(Number);
  return todayKey(new Date(y, m - 1, d + days));
};

export const SprintFormModal: React.FC<Props> = ({ isOpen, onClose, sprint, onSaved }) => {
  const { members, projects, tasks, createSprint, updateSprint } = useWorkspace();
  const { user } = useAuth();
  const editing = !!sprint;

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [participantIds, setParticipantIds] = useState<string[]>([]);
  const [projectIds, setProjectIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const activeProjects = useMemo(
    () => projects.filter((p) => !p.isArchived || sprint?.projectIds.includes(p.id)),
    [projects, sprint]
  );
  // Projetos com demandas nesta sprint não podem sair (o servidor também recusa).
  const lockedProjectIds = useMemo(
    () => new Set(sprint ? tasks.filter((t) => t.sprintId === sprint.id).map((t) => t.projectId) : []),
    [tasks, sprint]
  );

  useEffect(() => {
    if (!isOpen) return;
    setSubmitted(false);
    if (sprint) {
      setName(sprint.name);
      setDescription(sprint.description || '');
      setStartDate(sprint.startDate);
      setEndDate(sprint.endDate);
      setParticipantIds(sprint.participantIds);
      setProjectIds(sprint.projectIds);
    } else {
      const start = todayKey();
      setName('');
      setDescription('');
      setStartDate(start);
      setEndDate(addDays(start, 4));
      setParticipantIds(user?.uid ? [user.uid] : []);
      setProjectIds([]);
    }
  }, [isOpen, sprint?.id]);

  const validation = validateSprintInput(
    { name, description, startDate, endDate, participantIds, projectIds },
    {
      memberIds: new Set([...members.map((m) => m.userId), ...(sprint?.participantIds ?? [])]),
      projectIds: new Set(projects.map((p) => p.id)),
    }
  );
  const errors = validation.ok === false ? validation.errors : [];

  const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    if (validation.ok === false) return;
    setSaving(true);
    try {
      const data = { name, description, startDate, endDate, participantIds, projectIds };
      const saved = editing ? await updateSprint(sprint!.id, data) : await createSprint(data);
      onSaved?.(saved);
      onClose();
    } catch {
      // O contexto já mostrou o motivo.
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={editing ? 'Editar sprint' : 'Nova sprint'}
      description="Defina o período, quem participa e quais projetos entram no planejamento."
      maxWidth="2xl"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className={labelClass} htmlFor="sprint-name">
            Nome da sprint <span className="text-rose-500">*</span>
          </label>
          <input
            id="sprint-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Ex.: Sprint 51 — Lançamento de dezembro"
            maxLength={120}
            className={inputClass}
            autoFocus
          />
        </div>

        <div>
          <label className={labelClass} htmlFor="sprint-description">
            Objetivo
          </label>
          <textarea
            id="sprint-description"
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="O que a equipe quer entregar nesta sprint?"
            className={inputClass}
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={labelClass} htmlFor="sprint-start">
              Início <span className="text-rose-500">*</span>
            </label>
            <input id="sprint-start" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className={inputClass} />
          </div>
          <div>
            <label className={labelClass} htmlFor="sprint-end">
              Encerramento <span className="text-rose-500">*</span>
            </label>
            <input id="sprint-end" type="date" value={endDate} min={startDate || undefined} onChange={(e) => setEndDate(e.target.value)} className={inputClass} />
          </div>
        </div>

        <fieldset>
          <legend className={labelClass}>
            Projetos envolvidos <span className="text-rose-500">*</span>
          </legend>
          <div className="flex flex-wrap gap-2">
            {activeProjects.map((p) => {
              const on = projectIds.includes(p.id);
              const locked = on && lockedProjectIds.has(p.id);
              return (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={on}
                  disabled={locked}
                  title={locked ? 'Há demandas deste projeto na sprint' : undefined}
                  onClick={() => setProjectIds((l) => toggle(l, p.id))}
                  className={`inline-flex items-center gap-2 h-8 px-3 rounded-full border text-xs font-semibold transition-colors ${
                    on ? 'border-brand-300 bg-brand-50 text-brand-800' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  } disabled:cursor-not-allowed`}
                >
                  <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: p.color || '#6366f1' }} />
                  {p.name}
                  {on && <Check className="w-3.5 h-3.5 text-brand-600" />}
                </button>
              );
            })}
          </div>
        </fieldset>

        <fieldset>
          <legend className={labelClass}>Participantes</legend>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 max-h-48 overflow-y-auto rounded-lg border border-slate-200 p-1.5">
            {members.map((m) => {
              const on = participantIds.includes(m.userId);
              return (
                <label
                  key={m.userId}
                  className={`flex items-center gap-2.5 rounded-md px-2 py-1.5 cursor-pointer text-xs ${on ? 'bg-brand-50' : 'hover:bg-slate-50'}`}
                >
                  <input
                    type="checkbox"
                    checked={on}
                    onChange={() => setParticipantIds((l) => toggle(l, m.userId))}
                    className="accent-brand-600"
                  />
                  <Avatar name={m.displayName} photoURL={m.photoURL} size="xs" />
                  <span className="truncate font-medium text-slate-700">{m.displayName}</span>
                </label>
              );
            })}
          </div>
        </fieldset>

        {submitted && errors.length > 0 && (
          <ul className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 space-y-0.5" role="alert">
            {errors.map((err) => (
              <li key={err}>{err}</li>
            ))}
          </ul>
        )}

        <div className="flex items-center justify-end gap-2 pt-4 border-t border-slate-100">
          <button type="button" onClick={onClose} className={ghostBtn}>
            Cancelar
          </button>
          <button type="submit" disabled={saving} className={primaryBtn}>
            {saving ? 'Salvando...' : editing ? 'Salvar alterações' : 'Criar sprint'}
          </button>
        </div>
      </form>
    </Modal>
  );
};
