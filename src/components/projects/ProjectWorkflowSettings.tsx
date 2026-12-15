import React, { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Crown, Plus, Trash2, Workflow, X } from 'lucide-react';
import { Modal } from '../ui/Modal.tsx';
import { useWorkspace } from '../../contexts/WorkspaceContext.tsx';
import { useNotifications } from '../../contexts/NotificationContext.tsx';
import { useProjectStatuses } from '../../hooks/useTaskStatuses.ts';
import type { Project, WorkflowRole, WorkflowStage } from '../../types/index.ts';
import { buildWorkflowTemplate, peoplePerStage } from '../../utils/workflow.ts';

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

// Na tela, cada etapa tem as próprias pessoas; nos dados, elas ficam no papel da etapa.
const editable = (f: { stages: WorkflowStage[]; roles: WorkflowRole[] } | null) =>
  peoplePerStage(f ?? { stages: [], roles: [] }, newId);

const inputClass =
  'w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-100';
const iconBtn =
  'p-1 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 disabled:opacity-30 disabled:hover:bg-transparent transition-colors';

/**
 * Configuração do fluxo de etapas de um projeto (P-002). Só gerente do
 * projeto, Admins e o Proprietário abrem esta tela; o servidor valida de novo.
 */
export const ProjectWorkflowSettings: React.FC<Props> = ({ isOpen, onClose, project }) => {
  const { members, tasks, getProjectWorkflows, saveProjectWorkflow, deleteProjectWorkflow } = useWorkspace();
  const { showToast } = useNotifications();
  const flows = getProjectWorkflows(project.id);
  // A coluna de conclusão fica de fora: só a última etapa, ao ser concluída, leva a ela.
  const { list: statuses } = useProjectStatuses(project.id);
  const columns = statuses.filter((s) => !s.isDone);
  const doneColumn = statuses.find((s) => s.isDone);

  // Fluxo em edição: id de um existente ou null = novo fluxo.
  const [selectedId, setSelectedId] = useState<string | null>(flows[0]?.id ?? null);
  const current = flows.find((f) => f.id === selectedId) ?? null;

  const [name, setName] = useState<string>(current?.name ?? '');
  const [enabled, setEnabled] = useState<boolean>(current?.enabled ?? true);
  const [initial] = useState(() => editable(current));
  const [roles, setRoles] = useState<WorkflowRole[]>(initial.roles);
  const [stages, setStages] = useState<WorkflowStage[]>(initial.stages);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = (id: string | null) => {
    const f = flows.find((x) => x.id === id) ?? null;
    setSelectedId(id);
    setName(f?.name ?? '');
    setEnabled(f?.enabled ?? true);
    const next = editable(f);
    setRoles(next.roles);
    setStages(next.stages);
    setDirty(false);
    setError(null);
  };
  const select = (id: string | null) => {
    if (dirty && !confirm('Descartar as alterações deste fluxo?')) return;
    load(id);
  };

  const writers = useMemo(() => members.filter((m) => m.role !== 'Viewer'), [members]);
  const nameOf = (uid: string) => members.find((m) => m.userId === uid)?.displayName || 'Membro';

  // Tarefas abertas por etapa (para avisar antes de remover uma etapa).
  const openByStage = useMemo(() => {
    const map = new Map<string, number>();
    tasks
      .filter((t) => t.projectId === project.id && t.workflow?.workflowId === selectedId && t.workflow.state !== 'done')
      .forEach((t) => map.set(t.workflow!.stageId, (map.get(t.workflow!.stageId) ?? 0) + 1));
    return map;
  }, [tasks, project.id, selectedId]);
  const usingCount = tasks.filter((t) => t.projectId === project.id && t.workflow?.workflowId === selectedId).length;

  const updateRole = (id: string, patch: Partial<WorkflowRole>) => {
    setRoles((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
    setDirty(true);
  };
  const updateStage = (id: string, patch: Partial<WorkflowStage>) => {
    setStages((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));
    setDirty(true);
  };
  const changeStages = (fn: (prev: WorkflowStage[]) => WorkflowStage[]) => {
    setStages(fn);
    setDirty(true);
  };

  const addStage = () => {
    const roleId = newId('rol');
    setRoles((prev) => [...prev, { id: roleId, name: '', memberIds: [] }]);
    changeStages((prev) => [...prev, { id: newId('stg'), name: '', roleId }]);
  };

  const applyTemplate = () => {
    const tpl = buildWorkflowTemplate(newId);
    setRoles(tpl.roles);
    setStages(tpl.stages);
    if (!name.trim()) setName('Fluxo principal');
    setDirty(true);
  };

  const handleSave = async () => {
    setError(null);
    setSaving(true);
    try {
      const res = await saveProjectWorkflow(project.id, selectedId ?? undefined, {
        name,
        enabled,
        ...peoplePerStage({ stages, roles }, newId),
      });
      const parts = [`Fluxo "${res.config.name}" salvo.`];
      if (res.transferred) parts.push(`${res.transferred} tarefa(s) passaram para o novo titular.`);
      if (res.removedFromFlow) parts.push(`${res.removedFromFlow} tarefa(s) saíram do fluxo.`);
      showToast(parts.join(' '), 'success');
      setSelectedId(res.config.id);
      setDirty(false);
    } catch (e: any) {
      setError(e?.message || 'Não foi possível salvar o fluxo.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!current) return;
    if (!confirm(`Excluir o fluxo "${current.name}"?`)) return;
    setError(null);
    try {
      await deleteProjectWorkflow(project.id, current.id);
      showToast(`Fluxo "${current.name}" excluído.`, 'info');
      const rest = flows.filter((f) => f.id !== current.id);
      load(rest[0]?.id ?? null);
    } catch (e: any) {
      setError(e?.message || 'Não foi possível excluir o fluxo.');
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      maxWidth="3xl"
      title={
        <span className="inline-flex items-center gap-2">
          <Workflow className="w-4 h-4 text-brand-600" /> Fluxos de etapas — {project.name}
        </span>
      }
      description="Crie um fluxo para cada tipo de tarefa. Ao criar a tarefa, escolhe-se qual fluxo ela segue (ou nenhum). A primeira pessoa de cada etapa é a titular e recebe as tarefas."
    >
      <div className="space-y-5">
        {/* Fluxos do projeto */}
        <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Fluxos do projeto">
          {flows.map((f) => (
            <button
              key={f.id}
              type="button"
              role="tab"
              aria-selected={f.id === selectedId}
              onClick={() => select(f.id)}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${
                f.id === selectedId
                  ? 'bg-brand-600 border-brand-600 text-white'
                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              {f.name}
              {!f.enabled && <span className="text-[10px] font-normal opacity-80">(inativo)</span>}
            </button>
          ))}
          <button
            type="button"
            role="tab"
            aria-selected={selectedId === null}
            onClick={() => select(null)}
            className={`inline-flex items-center gap-1 rounded-full border border-dashed px-3 py-1.5 text-xs font-semibold transition-colors ${
              selectedId === null ? 'border-brand-400 bg-brand-50 text-brand-700' : 'border-slate-300 text-slate-500 hover:text-slate-800'
            }`}
          >
            <Plus className="w-3.5 h-3.5" /> Novo fluxo
          </button>
        </div>

        <label className="block text-xs font-semibold text-slate-600">
          Nome do fluxo
          <input
            className={`${inputClass} mt-1`}
            value={name}
            placeholder="Ex.: Post para redes sociais"
            aria-label="Nome do fluxo"
            onChange={(e) => {
              setName(e.target.value);
              setDirty(true);
            }}
          />
        </label>

        <label className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5">
          <span className="text-xs text-slate-700">
            <strong className="font-semibold">Fluxo ativo</strong>
            <span className="block text-slate-500">
              Inativo, não aparece para novas tarefas e as tarefas que o usam saem dele (o histórico continua guardado).
            </span>
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={enabled}
            aria-label="Fluxo ativo"
            onClick={() => {
              setEnabled((v) => !v);
              setDirty(true);
            }}
            className={`relative h-5 w-9 flex-shrink-0 rounded-full transition-colors ${enabled ? 'bg-brand-600' : 'bg-slate-300'}`}
          >
            <span
              className={`absolute top-0.5 left-0 h-4 w-4 rounded-full bg-white shadow transition-transform ${enabled ? 'translate-x-4' : 'translate-x-0.5'}`}
            />
          </button>
        </label>

        {stages.length === 0 && (
          <div className="rounded-xl border border-dashed border-brand-200 bg-brand-50/50 p-4 text-center">
            <p className="text-xs text-slate-600 mb-2">
              {flows.length === 0 ? 'Este projeto ainda não tem fluxo configurado.' : 'Novo fluxo, ainda sem etapas.'}
            </p>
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

        {/* Etapas, cada uma com as suas pessoas */}
        <section>
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">Etapas (em ordem)</h3>
            <button
              type="button"
              onClick={addStage}
              className="inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:text-brand-800"
            >
              <Plus className="w-3.5 h-3.5" /> Nova etapa
            </button>
          </div>
          <p className="mb-2 text-[11px] text-slate-500">
            Se quiser, escolha a coluna do Kanban de cada etapa: o card vai para ela quando a tarefa entra na etapa. Arrastar o
            card não muda a etapa.
            {doneColumn && ` Ao concluir a última etapa, o card vai para "${doneColumn.name}".`}
          </p>
          <ol className="space-y-2">
            {stages.map((stage, i) => {
              const open = openByStage.get(stage.id) ?? 0;
              const label = stage.name.trim() || `Etapa ${i + 1}`;
              const people = roles.find((r) => r.id === stage.roleId)?.memberIds ?? [];
              const setPeople = (memberIds: string[]) => updateRole(stage.roleId, { memberIds });
              const available = writers.filter((m) => !people.includes(m.userId));
              return (
                <li key={stage.id} className="rounded-xl border border-slate-200 p-3">
                  <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
                    <span className="w-5 text-xs font-semibold text-slate-400">{i + 1}.</span>
                    <input
                      className={`${inputClass} min-w-0 flex-1`}
                      value={stage.name}
                      placeholder="Nome da etapa (ex.: Design)"
                      aria-label={`Nome da etapa ${i + 1}`}
                      onChange={(e) => updateStage(stage.id, { name: e.target.value })}
                    />
                    <select
                      className={`${inputClass} sm:max-w-[13rem]`}
                      value={columns.some((c) => c.id === stage.statusId) ? stage.statusId : ''}
                      aria-label={`Coluna do Kanban da etapa ${label}`}
                      title="Coluna do Kanban para onde o card vai nesta etapa"
                      onChange={(e) => updateStage(stage.id, { statusId: e.target.value || undefined })}
                    >
                      <option value="">Não mover o card</option>
                      {columns.map((c) => (
                        <option key={c.id} value={c.id}>
                          Coluna: {c.name}
                        </option>
                      ))}
                    </select>
                    <button type="button" className={iconBtn} disabled={i === 0} title="Subir etapa" aria-label={`Subir etapa ${label}`} onClick={() => changeStages((p) => move(p, i, -1))}>
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button type="button" className={iconBtn} disabled={i === stages.length - 1} title="Descer etapa" aria-label={`Descer etapa ${label}`} onClick={() => changeStages((p) => move(p, i, 1))}>
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      className={iconBtn}
                      disabled={open > 0}
                      title={open > 0 ? `${open} tarefa(s) nesta etapa: mova-as antes de remover` : 'Remover etapa'}
                      aria-label={`Remover etapa ${label}`}
                      onClick={() => changeStages((p) => p.filter((s) => s.id !== stage.id))}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <ol className="mt-2 space-y-1 sm:ml-7" aria-label={`Pessoas da etapa ${label}`}>
                    {people.map((uid, n) => (
                      <li key={uid} className="flex items-center gap-2 rounded-lg bg-slate-50 px-2 py-1 text-xs text-slate-700">
                        <span className="flex-1 truncate">{nameOf(uid)}</span>
                        {n === 0 && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                            <Crown className="w-3 h-3" /> Titular
                          </span>
                        )}
                        <button type="button" className={iconBtn} disabled={n === 0} title="Subir" aria-label={`Subir ${nameOf(uid)}`}
                          onClick={() => setPeople(move(people, n, -1))}>
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button type="button" className={iconBtn} disabled={n === people.length - 1} title="Descer" aria-label={`Descer ${nameOf(uid)}`}
                          onClick={() => setPeople(move(people, n, 1))}>
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button type="button" className={iconBtn} title="Tirar da etapa" aria-label={`Tirar ${nameOf(uid)} da etapa ${label}`}
                          onClick={() => setPeople(people.filter((m) => m !== uid))}>
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </li>
                    ))}
                    {available.length > 0 && (
                      <li>
                        <select
                          className={`${inputClass} text-slate-500`}
                          value=""
                          aria-label={`Adicionar pessoa à etapa ${label}`}
                          onChange={(e) => e.target.value && setPeople([...people, e.target.value])}
                        >
                          <option value="">+ Adicionar pessoa</option>
                          {available.map((m) => (
                            <option key={m.userId} value={m.userId}>
                              {m.displayName || m.email}
                            </option>
                          ))}
                        </select>
                      </li>
                    )}
                  </ol>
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

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-4">
          {current && (
            <button
              type="button"
              onClick={handleDelete}
              disabled={usingCount > 0}
              title={usingCount > 0 ? `${usingCount} tarefa(s) usam este fluxo: desative-o em vez de excluir` : 'Excluir este fluxo'}
              className="mr-auto inline-flex items-center gap-1 rounded-full px-3 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50 disabled:opacity-40 disabled:hover:bg-transparent"
            >
              <Trash2 className="w-3.5 h-3.5" /> Excluir fluxo
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              if (dirty && !confirm('Fechar sem salvar as alterações?')) return;
              onClose();
            }}
            className="rounded-full px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100"
          >
            Fechar
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="rounded-full bg-brand-600 px-4 py-2 text-xs font-bold text-white hover:bg-brand-700 disabled:opacity-60"
          >
            {saving ? 'Salvando…' : selectedId ? 'Salvar fluxo' : 'Criar fluxo'}
          </button>
        </div>
      </div>
    </Modal>
  );
};
