import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WorkflowError, getWorkflowById, runWorkflowAction } from '../../workflow/service';
import type { McpToolContext } from '../context';
import { errorResult, jsonResult, DATABASE_UNAVAILABLE_MESSAGE } from './shared';

const ACTIONS = ['completeStage', 'requestAdjustment', 'completeAdjustment', 'approveAdjustment', 'rejectAdjustment'] as const;

/**
 * Ações do fluxo de etapas (P-002) pelo MCP, com as mesmas regras do app
 * (server/workflow/service.ts). As etapas são informadas pelo NOME.
 */
export function registerTaskWorkflowActionTool(server: McpServer, ctx: McpToolContext): void {
  server.registerTool(
    'task_workflow_action',
    {
      title: 'Task Workflow Action',
      description:
        'Executa uma ação do fluxo de etapas de uma tarefa (projetos com fluxo configurado): ' +
        'completeStage (concluir a etapa atual e passar para a próxima, ou concluir a tarefa na última), ' +
        'requestAdjustment (pedir ajuste para uma etapa anterior, informando stageName e note), ' +
        'completeAdjustment (marcar o ajuste como feito; a tarefa segue o fluxo para a próxima etapa), ' +
        'approveAdjustment e rejectAdjustment (só para tarefas antigas que ainda aguardam conferência de ajuste). ' +
        'As permissões são as do app: responsável pela etapa, quem pediu o ajuste, gerente do projeto, Admin ou Proprietário. ' +
        'Use get_task para ver a etapa atual. O taskId é de uso interno: obtenha-o por list_tasks, get_task ou search, ' +
        'e nunca o peça ou exiba ao usuário.',
      inputSchema: {
        taskId: z.string().min(1, 'taskId é obrigatório'),
        action: z.enum(ACTIONS),
        stageName: z.string().optional(),
        note: z.string().optional(),
      },
    },
    async ({ taskId, action, stageName, note }) => {
      const { authUser, firestore } = ctx;
      if (!firestore) return errorResult(DATABASE_UNAVAILABLE_MESSAGE);

      try {
        let targetStageId: string | undefined;
        if (stageName) {
          const taskSnap = await firestore.collection('tasks').doc(taskId).get();
          const data = taskSnap.exists ? taskSnap.data() : undefined;
          const config = data?.workflow ? await getWorkflowById(firestore, data.workflow.workflowId || data.projectId) : null;
          const key = stageName.trim().toLowerCase();
          targetStageId = config?.stages.find((s) => s.name.trim().toLowerCase() === key)?.id;
          if (!targetStageId) return errorResult(`Etapa "${stageName}" não encontrada no fluxo do projeto.`);
        }
        const task = await runWorkflowAction(firestore, {
          taskId,
          action,
          payload: { targetStageId, note },
          actor: { uid: authUser.uid },
        });
        return jsonResult({ task });
      } catch (err: any) {
        return errorResult(err instanceof WorkflowError ? err.message : `Erro no fluxo: ${err?.message || err}`);
      }
    }
  );
}
