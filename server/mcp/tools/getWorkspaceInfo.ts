import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { resolveUserWorkspace } from '../../workspaceAuthz';
import type { McpToolContext } from '../context';
import { errorResult, jsonResult, noWorkspaceResult, DATABASE_UNAVAILABLE_MESSAGE } from './shared';

export function registerGetWorkspaceInfoTool(server: McpServer, ctx: McpToolContext): void {
  server.registerTool(
    'get_workspace_info',
    {
      title: 'Get Workspace Info',
      description:
        'Retorna informações básicas do workspace do TaskFlow do usuário autenticado (somente leitura). ' +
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
      const { workspaceId, role } = resolved;

      if (!firestore) {
        return errorResult(DATABASE_UNAVAILABLE_MESSAGE);
      }

      let workspaceData: FirebaseFirestore.DocumentData | undefined;
      try {
        const wsDoc = await firestore.collection('workspaces').doc(workspaceId).get();
        workspaceData = wsDoc.exists ? wsDoc.data() : undefined;
      } catch (err: any) {
        return errorResult(`Erro ao buscar workspace: ${err?.message || err}`);
      }

      if (!workspaceData) {
        return errorResult('Workspace não encontrado.');
      }

      return jsonResult({
        name: workspaceData.name ?? null,
        description: workspaceData.description ?? null,
        role,
      });
    }
  );
}
