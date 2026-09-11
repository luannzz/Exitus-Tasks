import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { getWorkspaceRole } from '../../workspaceAuthz';
import { searchWorkspaceContent } from '../../dataAccess';
import type { McpToolContext } from '../context';
import { accessDeniedResult, errorResult, jsonResult, DATABASE_UNAVAILABLE_MESSAGE } from './shared';

export function registerSearchTool(server: McpServer, ctx: McpToolContext): void {
  server.registerTool(
    'search',
    {
      title: 'Search Workspace',
      description:
        'Busca projetos e tarefas de um workspace do TaskFlow por texto (nome/título/descrição), desde que o usuário autenticado pertença ao workspace (somente leitura, qualquer papel).',
      inputSchema: {
        workspaceId: z.string().min(1, 'workspaceId é obrigatório'),
        query: z.string().min(1, 'query é obrigatório'),
      },
    },
    async ({ workspaceId, query }) => {
      const { authUser, firestore } = ctx;
      const role = await getWorkspaceRole(firestore, workspaceId, authUser.uid);
      if (!role) {
        return accessDeniedResult(workspaceId);
      }

      if (!firestore) {
        return errorResult(DATABASE_UNAVAILABLE_MESSAGE);
      }

      try {
        const { projects, tasks } = await searchWorkspaceContent(firestore, workspaceId, query);
        return jsonResult({ workspaceId, query, projects, tasks });
      } catch (err: any) {
        return errorResult(`Erro ao buscar no workspace: ${err?.message || err}`);
      }
    }
  );
}
