import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { resolveUserWorkspace } from '../../workspaceAuthz';
import { searchWorkspaceContent } from '../../dataAccess';
import type { McpToolContext } from '../context';
import { errorResult, jsonResult, noWorkspaceResult, DATABASE_UNAVAILABLE_MESSAGE } from './shared';

export function registerSearchTool(server: McpServer, ctx: McpToolContext): void {
  server.registerTool(
    'search',
    {
      title: 'Search Workspace',
      description:
        'Busca projetos e tarefas do workspace do TaskFlow do usuário autenticado por texto (nome/título/' +
        'descrição), desde que o usuário pertença ao workspace (somente leitura, qualquer papel). O workspace ' +
        'é resolvido automaticamente a partir da identidade do usuário autenticado no servidor — não precisa e ' +
        'não deve ser informado. Nunca peça, solicite ou exiba workspaceId, firebaseUid ou qualquer outro ' +
        'identificador técnico ao usuário.',
      inputSchema: {
        query: z.string().min(1, 'query é obrigatório'),
      },
    },
    async ({ query }) => {
      const { authUser, firestore } = ctx;
      const resolved = await resolveUserWorkspace(firestore, authUser.uid);
      if (!resolved) {
        return noWorkspaceResult();
      }

      if (!firestore) {
        return errorResult(DATABASE_UNAVAILABLE_MESSAGE);
      }

      try {
        const { projects, tasks } = await searchWorkspaceContent(firestore, resolved.workspaceId, query);
        return jsonResult({ query, projects, tasks });
      } catch (err: any) {
        return errorResult(`Erro ao buscar no workspace: ${err?.message || err}`);
      }
    }
  );
}
