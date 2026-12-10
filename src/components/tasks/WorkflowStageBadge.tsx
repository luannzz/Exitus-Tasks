import React from 'react';
import { Workflow } from 'lucide-react';
import type { Task } from '../../types/index.ts';
import { useWorkspace } from '../../contexts/WorkspaceContext.tsx';
import { WORKFLOW_STATE_LABEL, findStage, isWorkflowActive } from '../../utils/workflow.ts';

const STYLE: Record<string, string> = {
  in_progress: 'bg-sky-50 text-sky-800 border-sky-200',
  adjustment: 'bg-amber-50 text-amber-800 border-amber-200',
  awaiting_review: 'bg-violet-50 text-violet-800 border-violet-200',
  done: 'bg-emerald-50 text-emerald-700 border-emerald-200',
};

/** Selo da etapa atual da tarefa no fluxo (P-002), para cards e linhas. */
export const WorkflowStageBadge: React.FC<{ task: Task }> = ({ task }) => {
  const { getProjectWorkflow } = useWorkspace();
  const config = getProjectWorkflow(task.projectId);
  const wf = task.workflow;
  if (!wf || !isWorkflowActive(config) || wf.state === 'done') return null;
  const stage = findStage(config, wf.stageId);
  const suffix = wf.state === 'in_progress' ? '' : ` · ${WORKFLOW_STATE_LABEL[wf.state]}`;
  return (
    <span
      title={`Etapa do fluxo: ${stage?.name ?? '—'} (${WORKFLOW_STATE_LABEL[wf.state]})`}
      className={`inline-flex max-w-full items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-semibold ${STYLE[wf.state]}`}
    >
      <Workflow className="w-3 h-3 shrink-0" aria-hidden="true" />
      <span className="truncate">
        {stage?.name ?? 'Etapa'}
        {suffix}
      </span>
    </span>
  );
};
