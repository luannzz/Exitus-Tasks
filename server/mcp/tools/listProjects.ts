import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { resolveUserWorkspace } from '../../workspaceAuthz';
import { getProjectsByWorkspace } from '../../dataAccess';
import type { McpToolContext } from '../context';
import { errorResult, jsonResult, noWorkspaceResult, DATABASE_UNAVAILABLE_MESSAGE } from './shared';

export function registerListProjectsTool(server: McpServer, ctx: McpToolContext): void {
  server.registerTool(
    'list_projects',
    {
      title: 'List Projects',
      description:
        'Lista os projetos do workspace do TaskFlow do usuário autenticado (somente leitura, qualquer papel). ' +
        'Não recebe parâmetros: o workspace é resolvido automaticamente a partir da identidade do usuário ' +
        'autenticado no servidor. Nunca peça, solicite ou exiba workspaceId, firebaseUid ou qualquer outro ' +
        'identificador técnico ao usuário — esses valores são de uso interno do servidor.',
      inputSchema: {},
    },
    async () => {
      const { authUser, firestore } = ctx;
      const resolved = await resolveUserWorkspace(firestore, authUser.uid);
      if (!resolved) {
        return noWorkspaceResult();
      }

      if (!firestore) {
        return errorResult(DATABASE_UNAVAILABLE_MESSAGE);
      }

      try {
        const projects = await getProjectsByWorkspace(firestore, resolved.workspaceId);
        return jsonResult({ projects });
      } catch (err: any) {
        return errorResult(`Erro ao buscar projetos: ${err?.message || err}`);
      }
    }
  );
}
