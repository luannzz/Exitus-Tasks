import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Check, CheckCheck, ChevronDown, CornerUpLeft, PlayCircle, Undo2, Workflow } from 'lucide-react';
import type { Project, ProjectWorkflow, Task } from '../../types/index.ts';
import { useWorkspace } from '../../contexts/WorkspaceContext.tsx';
import { useAuth } from '../../contexts/AuthContext.tsx';
import {
  WORKFLOW_STATE_LABEL,
  canChooseStageAssignee,
  canManageProjectWorkflow,
  canWrite,
  isWorkflowActive,
  stageHolder,
  stageIndex,
  stageMembers,
  type WorkflowActionName,
  type WorkflowActionPayload,
} from '../../utils/workflow.ts';

const STATE_STYLE: Record<string, string> = {
  in_progress: 'bg-sky-50 text-sky-800 border-sky-200',
  adjustment: 'bg-amber-50 text-amber-800 border-amber-200',
  awaiting_review: 'bg-violet-50 text-violet-800 border-violet-200',
  done: 'bg-emerald-50 text-emerald-800 border-emerald-200',
};

const primaryBtn =
  'inline-flex items-center gap-1.5 rounded-full bg-brand-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-brand-700 disabled:opacity-60 transition-colors';
const secondaryBtn =
  'inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 transition-colors';

const POPOVER_WIDTH = 224;

/** Linha de etapas. Cada etapa abre um cartão com o responsável (e a escolha, se couber). */
const StageLine: React.FC<{
  config: ProjectWorkflow;
  currentIdx: number;
  finished: boolean;
  pendingChoice: boolean;
  busy: boolean;
  holderOf: (stageId: string) => string | null;
  nameOf: (id: string | null | undefined) => string;
  canChoose: (stageId: string) => boolean;
  onChoose: (stageId: string, assigneeId: string) => void;
}> = ({ config, currentIdx, finished, pendingChoice, busy, holderOf, nameOf, canChoose, onChoose }) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState<{ stageId: string; left: number; top: number } | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(null);
      triggerRef.current?.focus();
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const toggle = (stageId: string, btn: HTMLButtonElement) => {
    if (open?.stageId === stageId) return setOpen(null);
    triggerRef.current = btn;
    // Abre embaixo da etapa, sem passar da borda direita do painel.
    const maxLeft = Math.max(0, (rootRef.current?.clientWidth ?? 0) - POPOVER_WIDTH);
    setOpen({ stageId, left: Math.min(btn.offsetLeft, maxLeft), top: btn.offsetTop + btn.offsetHeight + 6 });
  };

  const openStage = open && config.stages.find((s) => s.id === open.stageId);
  const openHolder = openStage ? holderOf(openStage.id) : null;
  const choosing = !!openStage && canChoose(openStage.id);

  return (
    <div ref={rootRef} className="relative">
      <ol className="flex flex-wrap items-center gap-1.5">
        {config.stages.map((stage, i) => {
          const done = finished || i < currentIdx;
          const active = i === currentIdx && !finished;
          const pending = active && pendingChoice;
          return (
            <li key={stage.id} className="flex items-center gap-1.5">
              <button
                type="button"
                title={`${stage.name} — responsável: ${nameOf(holderOf(stage.id))}`}
                aria-current={active ? 'step' : undefined}
                aria-expanded={open?.stageId === stage.id}
                onClick={(e) => toggle(stage.id, e.currentTarget)}
                className={`inline-flex cursor-pointer items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold border transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 ${
                  active
                    ? 'bg-brand-600 border-brand-600 text-white hover:bg-brand-700'
                    : done
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800 hover:border-emerald-400'
                      : 'bg-slate-50 border-slate-200 text-slate-500 hover:border-slate-400'
                }`}
              >
                {done && <Check className="w-3 h-3" aria-hidden="true" />}
                {stage.name}
                {pending && (
                  <>
                    <span className="h-1.5 w-1.5 rounded-full bg-amber-400" aria-hidden="true" />
                    <span className="sr-only"> (escolher quem vai fazer)</span>
                  </>
                )}
                {canChoose(stage.id) && <ChevronDown className="w-3 h-3" aria-hidden="true" />}
              </button>
              {i < config.stages.length - 1 && <span className="text-slate-300 text-xs" aria-hidden="true">›</span>}
            </li>
          );
        })}
      </ol>

      {open && openStage && (
        <div
          role="group"
          aria-label={`Responsável da etapa ${openStage.name}`}
          style={{ left: open.left, top: open.top, width: POPOVER_WIDTH }}
          className="absolute z-20 max-w-full rounded-lg border border-slate-200 bg-white p-2 shadow-lg"
        >
          <p className="px-1.5 pb-1 text-[11px] font-semibold text-slate-500">
            {choosing ? 'Quem faz esta etapa? (só nesta tarefa)' : 'Responsável da etapa'}
          </p>
          {choosing ? (
            <ul className="max-h-52 overflow-y-auto">
              {stageMembers(config, openStage.id).map((id, i) => (
                <li key={id}>
                  <button
                    type="button"
                    disabled={busy}
                    aria-pressed={id === openHolder}
                    onClick={() => {
                      onChoose(openStage.id, id);
                      setOpen(null);
                      triggerRef.current?.focus();
                    }}
                    className={`flex w-full items-center gap-1.5 rounded-md px-1.5 py-1.5 text-left text-xs transition-colors hover:bg-slate-50 disabled:opacity-60 ${
                      id === openHolder ? 'font-semibold text-brand-700' : 'text-slate-700'
                    }`}
                  >
                    <span className="min-w-0 flex-1 truncate">
                      {nameOf(id)}
                      {i === 0 && <span className="font-normal text-slate-500"> (titular)</span>}
                    </span>
                    {id === openHolder && <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-1.5 pb-1 text-xs font-semibold text-slate-800">{nameOf(openHolder)}</p>
          )}
        </div>
      )}
    </div>
  );
};

/**
 * Etapa atual da tarefa e as ações do fluxo (P-002) que a pessoa logada pode
 * fazer. As permissões aqui só escondem botões: quem decide é o servidor.
 */
export const WorkflowPanel: React.FC<{ task: Task; project: Project | undefined }> = ({ task, project }) => {
  const { getProjectWorkflows, getTaskWorkflow, runWorkflowAction, userRole, members } = useWorkspace();
  const { user } = useAuth();
  const activeFlows = getProjectWorkflows(task.projectId).filter(isWorkflowActive);
  const config = getTaskWorkflow(task);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState<null | 'request' | 'reject'>(null);
  const [targetStageId, setTargetStageId] = useState('');
  const [note, setNote] = useState('');
  const [moveTo, setMoveTo] = useState('');
  const [flowChoice, setFlowChoice] = useState('');

  if (!user) return null;
  const uid = user.uid;
  const isManager = canManageProjectWorkflow({ role: userRole, isLead: project?.leadId === uid });
  // Projeto sem nenhum fluxo ativo e tarefa fora de fluxo: nada a mostrar.
  if (!task.workflow && activeFlows.length === 0) return null;
  const wf = task.workflow ?? null;
  const nameOf = (id: string | null | undefined) =>
    (id && members.find((m) => m.userId === id)?.displayName) || (id ? 'Membro' : 'Sem responsável');
  // Nome atual de quem pediu o ajuste; o nome gravado no pedido fica só como reserva.
  const requesterName = (adjustment: { requestedById: string; requestedByName: string } | null | undefined) =>
    (adjustment && members.find((m) => m.userId === adjustment.requestedById)?.displayName) || adjustment?.requestedByName;

  const act = async (action: WorkflowActionName, payload: WorkflowActionPayload = {}) => {
    setBusy(true);
    try {
      await runWorkflowAction(task.id, action, payload);
      setForm(null);
      setNote('');
      setMoveTo('');
      setFlowChoice('');
    } catch {
      // o motivo já foi mostrado (toast)
    } finally {
      setBusy(false);
    }
  };

  // Tarefa sem fluxo num projeto que tem fluxos (escolheu "Sem fluxo" ou já existia).
  if (!wf || !isWorkflowActive(config)) {
    return (
      <section aria-label="Fluxo de etapas" className="rounded-xl border border-dashed border-slate-300 bg-slate-50/60 p-3 flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-2 text-xs text-slate-600">
          <Workflow className="w-4 h-4 text-slate-400" />
          {wf ? 'O fluxo desta tarefa foi desativado.' : 'Tarefa sem fluxo de etapas.'}
        </span>
        {isManager && activeFlows.length > 0 && (
          <span className="inline-flex items-center gap-2">
            <select
              aria-label="Fluxo para a tarefa"
              className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-700"
              value={flowChoice || activeFlows[0].id}
              onChange={(e) => setFlowChoice(e.target.value)}
            >
              {activeFlows.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              className={secondaryBtn}
              disabled={busy}
              onClick={() => act(wf ? 'switchWorkflow' : 'start', { workflowId: flowChoice || activeFlows[0].id })}
            >
              <PlayCircle className="w-3.5 h-3.5" /> Colocar no fluxo
            </button>
          </span>
        )}
      </section>
    );
  }

  const currentIdx = stageIndex(config, wf.stageId);
  const current = config.stages[currentIdx];
  const isLast = currentIdx === config.stages.length - 1;
  const isAssignee = task.assigneeId === uid;
  const isParticipant = wf.participantIds?.includes(uid);
  const adj = wf.adjustment;
  const isRequester = adj?.requestedById === uid;
  const writer = canWrite(userRole);

  const canComplete = writer && wf.state === 'in_progress' && (isAssignee || isManager);
  const canRequest = writer && wf.state === 'in_progress' && currentIdx > 0 && (isAssignee || isParticipant || isManager);
  const canFinishAdjustment = writer && wf.state === 'adjustment' && (isAssignee || isManager);
  const canReview = writer && wf.state === 'awaiting_review' && (isRequester || isManager);

  // Etapas para onde um ajuste pode voltar: anteriores à etapa de origem.
  const originIdx = adj ? stageIndex(config, adj.fromStageId) : currentIdx;
  const adjustableStages = config.stages.slice(0, form === 'reject' ? originIdx : currentIdx);

  const openForm = (kind: 'request' | 'reject') => {
    setForm(kind);
    setNote('');
    setTargetStageId(kind === 'reject' && adj ? adj.targetStageId : adjustableStages[adjustableStages.length - 1]?.id ?? '');
  };

  // Quem está (ou estará) com cada etapa nesta tarefa.
  const holderOf = (stageId: string) =>
    stageId === wf.stageId && (wf.state === 'in_progress' || wf.state === 'adjustment')
      ? task.assigneeId ?? null
      : stageHolder(config, stageId, wf.stageAssignees);
  const canChoose = (stageId: string) =>
    canChooseStageAssignee(task, config, stageId, { uid, role: userRole, isLead: project?.leadId === uid });
  // Etapa atual com mais de uma pessoa e ninguém escolhido ainda: sinaliza na própria etapa.
  const pendingChoice =
    canChoose(wf.stageId) && !(wf.stageAssignees?.[wf.stageId] && wf.stageAssignees[wf.stageId] === task.assigneeId);

  const nextStage = config.stages[currentIdx + 1];

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-3" aria-label="Fluxo de etapas">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-2 text-xs font-semibold text-slate-500 uppercase tracking-wider">
          <Workflow className="w-4 h-4 text-brand-600" /> Fluxo de etapas
          <span className="normal-case tracking-normal font-semibold text-slate-700">· {config.name}</span>
        </span>
        <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${STATE_STYLE[wf.state]}`}>
          {WORKFLOW_STATE_LABEL[wf.state]}
        </span>
      </div>

      {/* Linha de etapas: clicar mostra o responsável e, se houver opção, escolhe ali */}
      <StageLine
        key={task.id}
        config={config}
        currentIdx={currentIdx}
        finished={wf.state === 'done'}
        pendingChoice={pendingChoice}
        busy={busy}
        holderOf={holderOf}
        nameOf={nameOf}
        canChoose={canChoose}
        onChoose={(stageId, assigneeId) => {
          const same = wf.stageAssignees?.[stageId] === assigneeId && holderOf(stageId) === assigneeId;
          if (!same) act('setStageAssignee', { stageId, assigneeId });
        }}
      />

      <p className="text-xs text-slate-600">
        {wf.state === 'done' ? (
          <>Fluxo concluído. Para reabrir, mova a tarefa para outra coluna: ela volta para a etapa final.</>
        ) : wf.state === 'awaiting_review' ? (
          <>
            Ajuste feito. Aguardando a conferência de <strong>{requesterName(adj)}</strong> na etapa <strong>{current?.name}</strong>.
          </>
        ) : (
          <>
            Etapa <strong>{current?.name}</strong> com <strong>{nameOf(task.assigneeId)}</strong>
            {!task.assigneeId && (
              <span className="ml-1 inline-flex items-center gap-1 text-amber-700">
                <AlertTriangle className="w-3 h-3" /> etapa sem responsável
              </span>
            )}
            .
            {pendingChoice && <span className="text-slate-500"> Clique na etapa para escolher quem vai fazer.</span>}
          </>
        )}
      </p>

      {adj && wf.state !== 'done' && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          <strong>Ajuste{adj.round > 1 ? ` (rodada ${adj.round})` : ''}</strong> pedido por {requesterName(adj)} em “
          {config.stages[stageIndex(config, adj.fromStageId)]?.name}”: {adj.note}
        </div>
      )}

      {/* Ações */}
      {form ? (
        <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
          <fieldset>
            <legend className="text-xs font-semibold text-slate-600 mb-1.5">
              {form === 'request' ? 'Para qual etapa vai o ajuste?' : 'Para qual etapa vai o novo ajuste?'}
            </legend>
            <div className="flex flex-wrap gap-1.5" role="radiogroup">
              {adjustableStages.map((s) => (
                <label
                  key={s.id}
                  className={`cursor-pointer rounded-lg border px-2.5 py-1.5 text-xs transition-colors ${
                    targetStageId === s.id
                      ? 'border-amber-400 bg-amber-50 text-amber-900 font-semibold'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <input
                    type="radio"
                    name={`adj-stage-${task.id}`}
                    className="sr-only"
                    value={s.id}
                    checked={targetStageId === s.id}
                    onChange={() => setTargetStageId(s.id)}
                  />
                  {s.name}
                  <span className="block text-[10px] font-normal text-slate-500">{nameOf(stageHolder(config, s.id, wf.stageAssignees))}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <label className="block text-xs font-semibold text-slate-600">
            O que precisa ser ajustado?
            <textarea
              className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
              rows={3}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Ex.: trocar a foto principal por uma mais clara"
            />
          </label>
          <div className="flex justify-end gap-2">
            <button type="button" className={secondaryBtn} onClick={() => setForm(null)}>
              Cancelar
            </button>
            <button
              type="button"
              className={primaryBtn}
              disabled={busy || !note.trim() || !targetStageId}
              onClick={() =>
                act(form === 'request' ? 'requestAdjustment' : 'rejectAdjustment', { targetStageId, note })
              }
            >
              {form === 'request' ? 'Pedir ajuste' : 'Pedir novo ajuste'}
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {canComplete && (
            <button type="button" className={primaryBtn} disabled={busy} onClick={() => act('completeStage')}>
              <CheckCheck className="w-3.5 h-3.5" />
              {isLast ? 'Concluir etapa e a tarefa' : `Concluir etapa → ${nextStage?.name}`}
            </button>
          )}
          {canRequest && (
            <button type="button" className={secondaryBtn} disabled={busy} onClick={() => openForm('request')}>
              <CornerUpLeft className="w-3.5 h-3.5" /> Pedir ajuste
            </button>
          )}
          {canFinishAdjustment && (
            <button type="button" className={primaryBtn} disabled={busy} onClick={() => act('completeAdjustment')}>
              <Check className="w-3.5 h-3.5" /> {isLast ? 'Ajuste feito e concluir a tarefa' : `Ajuste feito → ${nextStage?.name}`}
            </button>
          )}
          {canReview && (
            <>
              <button type="button" className={primaryBtn} disabled={busy} onClick={() => act('approveAdjustment')}>
                <CheckCheck className="w-3.5 h-3.5" /> Aprovar ajuste
              </button>
              <button type="button" className={secondaryBtn} disabled={busy} onClick={() => openForm('reject')}>
                <Undo2 className="w-3.5 h-3.5" /> Pedir novo ajuste
              </button>
            </>
          )}
        </div>
      )}

      {/* Ferramentas do gerente, Admin e Proprietário */}
      {isManager && wf.state !== 'done' && !form && (
        <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-2.5">
          <select
            aria-label="Mover para a etapa"
            className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-600"
            value={moveTo}
            onChange={(e) => setMoveTo(e.target.value)}
          >
            <option value="">Mover para a etapa…</option>
            {config.stages
              .filter((s) => s.id !== wf.stageId || wf.state !== 'in_progress')
              .map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
          </select>
          <button
            type="button"
            className="text-[11px] font-semibold text-brand-700 hover:underline disabled:opacity-40"
            disabled={!moveTo || busy}
            onClick={() => act('setStage', { stageId: moveTo })}
          >
            Mover
          </button>
          <span className="text-slate-300" aria-hidden="true">|</span>
          <button
            type="button"
            className="text-[11px] font-semibold text-slate-500 hover:text-slate-800 hover:underline disabled:opacity-40"
            disabled={busy}
            onClick={() => {
              if (confirm('Concluir a tarefa sem passar pelas etapas restantes? Isso fica registrado no histórico.')) {
                act('forceComplete');
              }
            }}
          >
            Concluir fora do fluxo
          </button>
          <span className="text-slate-300" aria-hidden="true">|</span>
          <select
            aria-label="Trocar o fluxo da tarefa"
            className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-600"
            value=""
            onChange={(e) => {
              const target = e.target.value;
              if (!target) return;
              const label = target === '__none' ? 'tirar a tarefa do fluxo' : `passar para o fluxo "${activeFlows.find((f) => f.id === target)?.name}" (recomeça na etapa 1)`;
              if (confirm(`Deseja ${label}?`)) act('switchWorkflow', { workflowId: target === '__none' ? null : target });
            }}
          >
            <option value="">Trocar fluxo…</option>
            {activeFlows
              .filter((f) => f.id !== config.id)
              .map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            <option value="__none">Sem fluxo</option>
          </select>
        </div>
      )}
    </section>
  );
};
