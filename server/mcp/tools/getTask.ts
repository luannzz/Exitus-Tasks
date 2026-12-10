import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { getWorkspaceRole } from '../../workspaceAuthz';
import { getTaskById } from '../../dataAccess';
import { getWorkflowById } from '../../workflow/service';
import { WORKFLOW_STATE_LABEL } from '../../../src/utils/workflow';
import type { McpToolContext } from '../context';
import { accessDeniedResult, errorResult, jsonResult, DATABASE_UNAVAILABLE_MESSAGE } from './shared';

export function registerGetTaskTool(server: McpServer, ctx: McpToolContext): void {
  server.registerTool(
    'get_task',
    {
      title: 'Get Task',
      description:
        'Retorna os detalhes de uma tarefa do TaskFlow, desde que o usuário autenticado pertença ao workspace ' +
        'da tarefa (somente leitura, qualquer papel). O parâmetro taskId é de uso interno: obtenha-o a partir ' +
        'do resultado das tools list_tasks ou search quando o usuário mencionar uma tarefa pelo título — nunca ' +
        'peça, solicite ou exiba taskId, workspaceId, firebaseUid ou qualquer outro identificador técnico ao usuário.',
      inputSchema: {
        taskId: z.string().min(1, 'taskId é obrigatório'),
      },
    },
    async ({ taskId }) => {
      const { authUser, firestore } = ctx;
      if (!firestore) {
        return errorResult(DATABASE_UNAVAILABLE_MESSAGE);
      }

      let task;
      try {
        task = await getTaskById(firestore, taskId);
      } catch (err: any) {
        return errorResult(`Erro ao buscar tarefa: ${err?.message || err}`);
      }

      if (!task) {
        return errorResult(`Tarefa "${taskId}" não encontrada.`);
      }

      // A permissão é validada estritamente pelo workspaceId real do documento
      // encontrado, nunca por um valor informado pelo cliente.
      const role = await getWorkspaceRole(firestore, task.workspaceId, authUser.uid);
      if (!role) {
        return accessDeniedResult();
      }

      // Fluxo de etapas (P-002): etapa atual, situação e conferente do ajuste.
      let workflow: Record<string, unknown> | undefined;
      if (task.workflow) {
        const config = await getWorkflowById(firestore, task.workflow.workflowId || task.projectId).catch(() => null);
        const stage = config?.stages.find((s) => s.id === task.workflow!.stageId);
        workflow = {
          name: config?.name ?? null,
          stage: stage?.name ?? null,
          state: WORKFLOW_STATE_LABEL[task.workflow.state],
          stages: config?.stages.map((s) => s.name) ?? [],
          adjustment: task.workflow.adjustment
            ? {
                requestedBy: task.workflow.adjustment.requestedByName,
                note: task.workflow.adjustment.note,
                round: task.workflow.adjustment.round,
              }
            : null,
        };
      }

      return jsonResult({ task, role, ...(workflow ? { workflow } : {}) });
    }
  );
}
