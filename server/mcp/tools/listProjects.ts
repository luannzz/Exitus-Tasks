import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { getWorkspaceRole } from '../../workspaceAuthz';
import { getProjectsByWorkspace } from '../../dataAccess';
import type { McpToolContext } from '../context';
import { accessDeniedResult, errorResult, jsonResult, DATABASE_UNAVAILABLE_MESSAGE } from './shared';

export function registerListProjectsTool(server: McpServer, ctx: McpToolContext): void {
  server.registerTool(
    'list_projects',
    {
      title: 'List Projects',
      description:
        'Lista os projetos de um workspace do TaskFlow ao qual o usuário autenticado pertence (somente leitura, qualquer papel).',
      inputSchema: {
        workspaceId: z.string().min(1, 'workspaceId é obrigatório'),
      },
    },
    async ({ workspaceId }) => {
      const { authUser, firestore } = ctx;
      const role = await getWorkspaceRole(firestore, workspaceId, authUser.uid);
      if (!role) {
        return accessDeniedResult(workspaceId);
      }

      if (!firestore) {
        return errorResult(DATABASE_UNAVAILABLE_MESSAGE);
      }

      try {
        const projects = await getProjectsByWorkspace(firestore, workspaceId);
        return jsonResult({ workspaceId, projects });
      } catch (err: any) {
        return errorResult(`Erro ao buscar projetos: ${err?.message || err}`);
      }
    }
  );
}
