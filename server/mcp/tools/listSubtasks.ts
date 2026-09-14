import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { getWorkspaceRole } from '../../workspaceAuthz';
import { getTaskById, getSubtasksByTask } from '../../dataAccess';
import type { McpToolContext } from '../context';
import { accessDeniedResult, errorResult, jsonResult, DATABASE_UNAVAILABLE_MESSAGE } from './shared';

export function registerListSubtasksTool(server: McpServer, ctx: McpToolContext): void {
  server.registerTool(
    'list_subtasks',
    {
      title: 'List Subtasks',
      description:
        'Lista as subtarefas de uma tarefa do TaskFlow, desde que o usuário autenticado pertença ao workspace ' +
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

      try {
        const subtasks = await getSubtasksByTask(firestore, taskId);
        return jsonResult({ taskId, subtasks });
      } catch (err: any) {
        return errorResult(`Erro ao buscar subtarefas: ${err?.message || err}`);
      }
    }
  );
}
