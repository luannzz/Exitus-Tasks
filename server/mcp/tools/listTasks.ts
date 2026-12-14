import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { resolveUserWorkspace } from '../../workspaceAuthz';
import { getTasksByWorkspace } from '../../dataAccess';
import type { McpToolContext } from '../context';
import { errorResult, jsonResult, noWorkspaceResult, DATABASE_UNAVAILABLE_MESSAGE } from './shared';

export function registerListTasksTool(server: McpServer, ctx: McpToolContext): void {
  server.registerTool(
    'list_tasks',
    {
      title: 'List Tasks',
      description:
        'Lista as tarefas do workspace do TaskFlow do usuário autenticado, com filtro opcional por projeto ' +
        '(somente leitura, qualquer papel). O workspace é resolvido automaticamente a partir da identidade do ' +
        'usuário autenticado no servidor — não precisa e não deve ser informado. O parâmetro projectId é ' +
        'opcional e de uso interno: obtenha-o a partir do resultado da tool list_projects quando o usuário ' +
        'mencionar um projeto pelo nome; nunca peça, solicite ou exiba workspaceId, firebaseUid, projectId ou ' +
        'qualquer outro identificador técnico ao usuário. O parâmetro sprintId (de list_sprints, uso interno) é ' +
        'opcional e filtra as tarefas de uma sprint.',
      inputSchema: {
        projectId: z.string().min(1).optional(),
        sprintId: z.string().min(1).optional(),
      },
    },
    async ({ projectId, sprintId }) => {
      const { authUser, firestore } = ctx;
      const resolved = await resolveUserWorkspace(firestore, authUser.uid);
      if (!resolved) {
        return noWorkspaceResult();
      }

      if (!firestore) {
        return errorResult(DATABASE_UNAVAILABLE_MESSAGE);
      }

      try {
        const all = await getTasksByWorkspace(firestore, resolved.workspaceId, projectId);
        const tasks = sprintId ? all.filter((t) => t.sprintId === sprintId) : all;
        return jsonResult({ projectId: projectId ?? null, ...(sprintId ? { sprintId } : {}), tasks });
      } catch (err: any) {
        return errorResult(`Erro ao buscar tarefas: ${err?.message || err}`);
      }
    }
  );
}
