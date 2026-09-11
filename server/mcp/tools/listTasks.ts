import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { getWorkspaceRole } from '../../workspaceAuthz';
import { getTasksByWorkspace } from '../../dataAccess';
import type { McpToolContext } from '../context';
import { accessDeniedResult, errorResult, jsonResult, DATABASE_UNAVAILABLE_MESSAGE } from './shared';

export function registerListTasksTool(server: McpServer, ctx: McpToolContext): void {
  server.registerTool(
    'list_tasks',
    {
      title: 'List Tasks',
      description:
        'Lista as tarefas de um workspace do TaskFlow ao qual o usuário autenticado pertence, com filtro opcional por projeto (somente leitura, qualquer papel).',
      inputSchema: {
        workspaceId: z.string().min(1, 'workspaceId é obrigatório'),
        projectId: z.string().min(1).optional(),
      },
    },
    async ({ workspaceId, projectId }) => {
      const { authUser, firestore } = ctx;
      const role = await getWorkspaceRole(firestore, workspaceId, authUser.uid);
      if (!role) {
        return accessDeniedResult(workspaceId);
      }

      if (!firestore) {
        return errorResult(DATABASE_UNAVAILABLE_MESSAGE);
      }

      try {
        const tasks = await getTasksByWorkspace(firestore, workspaceId, projectId);
        return jsonResult({ workspaceId, projectId: projectId ?? null, tasks });
      } catch (err: any) {
        return errorResult(`Erro ao buscar tarefas: ${err?.message || err}`);
      }
    }
  );
}
