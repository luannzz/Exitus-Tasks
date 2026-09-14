import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { getWorkspaceRole, canWriteToWorkspace } from '../../workspaceAuthz';
import { getTaskById, createSubtaskDoc, getUserDisplayName } from '../../dataAccess';
import type { Subtask } from '../../../src/types';
import type { McpToolContext } from '../context';
import {
  accessDeniedResult,
  errorResult,
  insufficientPermissionResult,
  jsonResult,
  DATABASE_UNAVAILABLE_MESSAGE,
} from './shared';

const SUBTASK_STATUSES = ['Pendente', 'Concluído'] as const;
const PRIORITY_LEVELS = ['Baixa', 'Média', 'Alta', 'Urgente'] as const;

export function registerCreateSubtaskTool(server: McpServer, ctx: McpToolContext): void {
  server.registerTool(
    'create_subtask',
    {
      title: 'Create Subtask',
      description:
        'Cria uma nova subtarefa em uma tarefa do TaskFlow, desde que o usuário autenticado pertença ao ' +
        'workspace da tarefa e seu papel permita escrita (Owner, Admin ou Member — Viewer não pode criar). O ' +
        'parâmetro taskId é obrigatório e de uso interno: obtenha-o a partir do resultado das tools list_tasks, ' +
        'get_task ou search quando o usuário mencionar uma tarefa pelo título. O parâmetro assigneeId é opcional ' +
        'e de uso interno. Nunca peça, solicite ou exiba taskId, assigneeId, workspaceId, firebaseUid ou ' +
        'qualquer outro identificador técnico ao usuário.',
      inputSchema: {
        taskId: z.string().min(1, 'taskId é obrigatório'),
        title: z.string().min(1, 'title é obrigatório'),
        status: z.enum(SUBTASK_STATUSES).optional(),
        priority: z.enum(PRIORITY_LEVELS).optional(),
        assigneeId: z.string().min(1).optional(),
        dueDate: z.string().min(1).optional(),
      },
    },
    async ({ taskId, title, status, priority, assigneeId, dueDate }) => {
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

      // A permissão é validada estritamente pelo workspaceId real da tarefa
      // encontrada, nunca por um valor informado pelo cliente.
      const role = await getWorkspaceRole(firestore, task.workspaceId, authUser.uid);
      if (!role) {
        return accessDeniedResult();
      }
      if (!canWriteToWorkspace(role)) {
        return insufficientPermissionResult();
      }

      const assigneeName = assigneeId ? await getUserDisplayName(firestore, assigneeId) : undefined;

      const data: Omit<Subtask, 'id' | 'createdAt'> = {
        taskId,
        workspaceId: task.workspaceId,
        projectId: task.projectId,
        title,
        status: status ?? 'Pendente',
        ...(priority ? { priority } : {}),
        ...(assigneeId ? { assigneeId, ...(assigneeName ? { assigneeName } : {}) } : {}),
        ...(dueDate ? { dueDate } : {}),
      };

      try {
        const subtask = await createSubtaskDoc(firestore, data);
        return jsonResult({ subtask });
      } catch (err: any) {
        return errorResult(`Erro ao criar subtarefa: ${err?.message || err}`);
      }
    }
  );
}
