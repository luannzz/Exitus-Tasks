import React, { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Crown, Plus, Trash2, Workflow, X } from 'lucide-react';
import { Modal } from '../ui/Modal.tsx';
import { useWorkspace } from '../../contexts/WorkspaceContext.tsx';
import { useNotifications } from '../../contexts/NotificationContext.tsx';
import type { Project, WorkflowRole, WorkflowStage } from '../../types/index.ts';
import { buildWorkflowTemplate } from '../../utils/workflow.ts';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  project: Project;
}

const newId = (prefix: string) => `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

function move<T>(list: T[], index: number, delta: number): T[] {
  const target = index + delta;
  if (target < 0 || target >= list.length) return list;
  const next = [...list];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

const inputClass =
  'w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-100';
const iconBtn =
  'p-1 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 disabled:opacity-30 disabled:hover:bg-transparent transition-colors';

/**
 * Configuração do fluxo de etapas de um projeto (P-002). Só gerente do
 * projeto, Admins e o Proprietário abrem esta tela; o servidor valida de novo.
 */
export const ProjectWorkflowSettings: React.FC<Props> = ({ isOpen, onClose, project }) => {
  const { members, tasks, getProjectWorkflow, saveProjectWorkflow } = useWorkspace();
  const { showToast } = useNotifications();
  const current = getProjectWorkflow(project.id);

  const [enabled, setEnabled] = useState<boolean>(current?.enabled ?? true);
  const [roles, setRoles] = useState<WorkflowRole[]>(current?.roles ?? []);
  const [stages, setStages] = useState<WorkflowStage[]>(current?.stages ?? []);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const writers = useMemo(() => members.filter((m) => m.role !== 'Viewer'), [members]);
  const nameOf = (uid: string) => members.find((m) => m.userId === uid)?.displayName || 'Membro';

  // Tarefas abertas por etapa (para avisar antes de remover uma etapa).
  const openByStage = useMemo(() => {
    const map = new Map<string, number>();
    tasks
      .filter((t) => t.projectId === project.id && t.workflow && t.workflow.state !== 'done')
      .forEach((t) => map.set(t.workflow!.stageId, (map.get(t.workflow!.stageId) ?? 0) + 1));
    return map;
  }, [tasks, project.id]);

  const updateRole = (id: string, patch: Partial<WorkflowRole>) =>
    setRoles((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const updateStage = (id: string, patch: Partial<WorkflowStage>) =>
    setStages((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));

  const applyTemplate = () => {
    const tpl = buildWorkflowTemplate(newId);
    setRoles(tpl.roles);
    setStages(tpl.stages);
  };

  const handleSave = async () => {
    setError(null);
    setSaving(true);
    try {
      const res = await saveProjectWorkflow(project.id, { enabled, stages, roles });
      const parts = ['Fluxo de etapas salvo.'];
      if (res.transferred) parts.push(`${res.transferred} tarefa(s) passaram para o novo titular.`);
      if (res.removedFromFlow) parts.push(`${res.removedFromFlow} tarefa(s) saíram do fluxo.`);
      showToast(parts.join(' '), 'success');
      onClose();
    } catch (e: any) {
      setError(e?.message || 'Não foi possível salvar o fluxo.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      maxWidth="3xl"
      title={
        <span className="inline-flex items-center gap-2">
          <Workflow className="w-4 h-4 text-brand-600" /> Fluxo de etapas — {project.name}
        </span>
      }
      description="Defina as etapas por onde cada tarefa passa e quem responde por elas. O primeiro da lista de cada papel é o titular e recebe as tarefas."
    >
      <div className="space-y-5">
        <label className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5">
          <span className="text-xs text-slate-700">
            <strong className="font-semibold">Fluxo ativo neste projeto</strong>
            <span className="block text-slate-500">
              Desativar tira todas as tarefas do fluxo (o histórico continua guardado).
            </span>
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={enabled}
            aria-label="Fluxo ativo neste projeto"
            onClick={() => setEnabled((v) => !v)}
            className={`relative h-5 w-9 flex-shrink-0 rounded-full transition-colors ${enabled ? 'bg-brand-600' : 'bg-slate-300'}`}
          >
            <span
              className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform ${enabled ? 'translate-x-4' : 'translate-x-0.5'}`}
            />
          </button>
        </label>

        {roles.length === 0 && stages.length === 0 && (
          <div className="rounded-xl border border-dashed border-brand-200 bg-brand-50/50 p-4 text-center">
            <p className="text-xs text-slate-600 mb-2">Este projeto ainda não tem fluxo configurado.</p>
            <button
              type="button"
              onClick={applyTemplate}
              className="inline-flex items-center gap-1.5 rounded-full bg-brand-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-brand-700"
            >
              Começar pelo modelo de 6 etapas
            </button>
            <p className="text-[11px] text-slate-500 mt-2">Você pode renomear, remover e reordenar tudo depois.</p>
          </div>
        )}

        {/* Papéis */}
        <section>
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">Papéis</h3>
            <button
              type="button"
              onClick={() => setRoles((prev) => [...prev, { id: newId('rol'), name: '', memberIds: [] }])}
              className="inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:text-brand-800"
            >
              <Plus className="w-3.5 h-3.5" /> Novo papel
            </button>
          </div>
          <div className="space-y-2">
            {roles.map((role) => {
              const available = writers.filter((m) => !role.memberIds.includes(m.userId));
              const usedBy = stages.filter((s) => s.roleId === role.id).length;
              return (
                <div key={role.id} className="rounded-xl border border-slate-200 p-3">
                  <div className="flex items-center gap-2">
                    <input
                      className={inputClass}
                      value={role.name}
                      placeholder="Nome do papel (ex.: Design)"
                      aria-label="Nome do papel"
                      onChange={(e) => updateRole(role.id, { name: e.target.value })}
                    />
                    <button
                      type="button"
                      className={iconBtn}
                      disabled={usedBy > 0}
                      title={usedBy > 0 ? 'Usado por etapas: troque o papel delas antes' : 'Remover papel'}
                      onClick={() => setRoles((prev) => prev.filter((r) => r.id !== role.id))}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <ol className="mt-2 space-y-1">
                    {role.memberIds.map((uid, i) => (
                      <li key={uid} className="flex items-center gap-2 rounded-lg bg-slate-50 px-2 py-1 text-xs text-slate-700">
                        <span className="w-4 text-slate-400">{i + 1}.</span>
                        <span className="flex-1 truncate">{nameOf(uid)}</span>
                        {i === 0 && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                            <Crown className="w-3 h-3" /> Titular
                          </span>
                        )}
                        <button type="button" className={iconBtn} disabled={i === 0} title="Subir" aria-label={`Subir ${nameOf(uid)}`}
                          onClick={() => updateRole(role.id, { memberIds: move(role.memberIds, i, -1) })}>
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button type="button" className={iconBtn} disabled={i === role.memberIds.length - 1} title="Descer" aria-label={`Descer ${nameOf(uid)}`}
                          onClick={() => updateRole(role.id, { memberIds: move(role.memberIds, i, 1) })}>
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button type="button" className={iconBtn} title="Tirar do papel" aria-label={`Tirar ${nameOf(uid)} do papel`}
                          onClick={() => updateRole(role.id, { memberIds: role.memberIds.filter((m) => m !== uid) })}>
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </li>
                    ))}
                  </ol>
                  {available.length > 0 && (
                    <select
                      className={`${inputClass} mt-2 text-slate-500`}
                      value=""
                      aria-label={`Adicionar pessoa ao papel ${role.name}`}
                      onChange={(e) => e.target.value && updateRole(role.id, { memberIds: [...role.memberIds, e.target.value] })}
                    >
                      <option value="">+ Adicionar pessoa</option>
                      {available.map((m) => (
                        <option key={m.userId} value={m.userId}>
                          {m.displayName || m.email}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {/* Etapas */}
        <section>
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">Etapas (em ordem)</h3>
            <button
              type="button"
              disabled={roles.length === 0}
              onClick={() => setStages((prev) => [...prev, { id: newId('stg'), name: '', roleId: roles[0]?.id ?? '' }])}
              className="inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:text-brand-800 disabled:opacity-40"
            >
              <Plus className="w-3.5 h-3.5" /> Nova etapa
            </button>
          </div>
          <ol className="space-y-1.5">
            {stages.map((stage, i) => {
              const open = openByStage.get(stage.id) ?? 0;
              return (
                <li key={stage.id} className="flex items-center gap-2">
                  <span className="w-5 text-xs font-semibold text-slate-400">{i + 1}.</span>
                  <input
                    className={inputClass}
                    value={stage.name}
                    placeholder="Nome da etapa"
                    aria-label={`Nome da etapa ${i + 1}`}
                    onChange={(e) => updateStage(stage.id, { name: e.target.value })}
                  />
                  <select
                    className={`${inputClass} max-w-[11rem]`}
                    value={stage.roleId}
                    aria-label={`Papel da etapa ${i + 1}`}
                    onChange={(e) => updateStage(stage.id, { roleId: e.target.value })}
                  >
                    {roles.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name || '(sem nome)'}
                      </option>
                    ))}
                  </select>
                  <button type="button" className={iconBtn} disabled={i === 0} title="Subir etapa" onClick={() => setStages((p) => move(p, i, -1))}>
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button type="button" className={iconBtn} disabled={i === stages.length - 1} title="Descer etapa" onClick={() => setStages((p) => move(p, i, 1))}>
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    className={iconBtn}
                    disabled={open > 0}
                    title={open > 0 ? `${open} tarefa(s) nesta etapa: mova-as antes de remover` : 'Remover etapa'}
                    onClick={() => setStages((p) => p.filter((s) => s.id !== stage.id))}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </li>
              );
            })}
          </ol>
        </section>

        {error && (
          <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {error}
          </p>
        )}

        <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
          <button type="button" onClick={onClose} className="rounded-full px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100">
            Cancelar
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="rounded-full bg-brand-600 px-4 py-2 text-xs font-bold text-white hover:bg-brand-700 disabled:opacity-60"
          >
            {saving ? 'Salvando…' : 'Salvar fluxo'}
          </button>
        </div>
      </div>
    </Modal>
  );
};
