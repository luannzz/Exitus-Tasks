import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { getWorkspaceRole } from '../../workspaceAuthz';
import type { McpToolContext } from '../context';
import { accessDeniedResult, errorResult, jsonResult, DATABASE_UNAVAILABLE_MESSAGE } from './shared';

export function registerGetWorkspaceInfoTool(server: McpServer, ctx: McpToolContext): void {
  server.registerTool(
    'get_workspace_info',
    {
      title: 'Get Workspace Info',
      description:
        'Retorna informações básicas de um workspace do TaskFlow ao qual o usuário autenticado pertence (somente leitura).',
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

      let workspaceData: FirebaseFirestore.DocumentData | undefined;
      try {
        const wsDoc = await firestore.collection('workspaces').doc(workspaceId).get();
        workspaceData = wsDoc.exists ? wsDoc.data() : undefined;
      } catch (err: any) {
        return errorResult(`Erro ao buscar workspace: ${err?.message || err}`);
      }

      if (!workspaceData) {
        return errorResult(`Workspace "${workspaceId}" não encontrado.`);
      }

      return jsonResult({
        id: workspaceId,
        name: workspaceData.name ?? null,
        description: workspaceData.description ?? null,
        ownerId: workspaceData.ownerId ?? null,
        role,
      });
    }
  );
}
