import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { getWorkspaceRole, canWriteToWorkspace } from '../../workspaceAuthz';
import { getSubtaskById, updateSubtaskDoc, getUserDisplayName } from '../../dataAccess';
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

export function registerUpdateSubtaskTool(server: McpServer, ctx: McpToolContext): void {
  server.registerTool(
    'update_subtask',
    {
      title: 'Update Subtask',
      description:
        'Atualiza campos de uma subtarefa existente do TaskFlow (título, status, prioridade, responsável e ' +
        'prazo), desde que o usuário autenticado pertença ao workspace da tarefa e seu papel permita escrita ' +
        '(Owner, Admin ou Member — Viewer não pode editar). Apenas os campos informados são alterados; os ' +
        'demais permanecem exatamente como estavam. Quando o status é alterado, os contadores e o progresso da ' +
        'tarefa-pai são recalculados automaticamente. O parâmetro subtaskId é obrigatório e de uso interno: ' +
        'obtenha-o a partir do resultado da tool list_subtasks. O parâmetro assigneeId é opcional e de uso ' +
        'interno. Nunca peça, solicite ou exiba subtaskId, assigneeId, taskId, workspaceId, firebaseUid ou ' +
        'qualquer outro identificador técnico ao usuário.',
      inputSchema: {
        subtaskId: z.string().min(1, 'subtaskId é obrigatório'),
        title: z.string().min(1).optional(),
        status: z.enum(SUBTASK_STATUSES).optional(),
        priority: z.enum(PRIORITY_LEVELS).optional(),
        assigneeId: z.string().min(1).optional(),
        dueDate: z.string().min(1).optional(),
      },
    },
    async ({ subtaskId, title, status, priority, assigneeId, dueDate }) => {
      const { authUser, firestore } = ctx;
      if (!firestore) {
        return errorResult(DATABASE_UNAVAILABLE_MESSAGE);
      }

      let subtask;
      try {
        subtask = await getSubtaskById(firestore, subtaskId);
      } catch (err: any) {
        return errorResult(`Erro ao buscar subtarefa: ${err?.message || err}`);
      }

      if (!subtask) {
        return errorResult(`Subtarefa "${subtaskId}" não encontrada.`);
      }

      // A permissão é validada estritamente pelo workspaceId real da
      // subtarefa encontrada, nunca por um valor informado pelo cliente.
      const role = await getWorkspaceRole(firestore, subtask.workspaceId, authUser.uid);
      if (!role) {
        return accessDeniedResult();
      }
      if (!canWriteToWorkspace(role)) {
        return insufficientPermissionResult();
      }

      const updates: Partial<Subtask> = {};
      if (title !== undefined) updates.title = title;
      if (status !== undefined) updates.status = status;
      if (priority !== undefined) updates.priority = priority;
      if (dueDate !== undefined) updates.dueDate = dueDate;
      if (assigneeId !== undefined) {
        updates.assigneeId = assigneeId;
        const assigneeName = await getUserDisplayName(firestore, assigneeId);
        if (assigneeName) updates.assigneeName = assigneeName;
      }

      if (Object.keys(updates).length === 0) {
        return errorResult('Nenhum campo para atualizar foi informado.');
      }

      try {
        await updateSubtaskDoc(firestore, subtaskId, subtask.taskId, updates);
        return jsonResult({ subtask: { ...subtask, ...updates } });
      } catch (err: any) {
        return errorResult(`Erro ao atualizar subtarefa: ${err?.message || err}`);
      }
    }
  );
}
