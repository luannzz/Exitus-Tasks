import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { resolveUserWorkspace, canWriteToWorkspace } from '../../workspaceAuthz';
import { createProjectDoc, getUserDisplayName } from '../../dataAccess';
import type { Project } from '../../../src/types';
import type { McpToolContext } from '../context';
import { errorResult, insufficientPermissionResult, jsonResult, noWorkspaceResult, DATABASE_UNAVAILABLE_MESSAGE } from './shared';

const PROJECT_STATUSES = ['Planejamento', 'Em andamento', 'Em pausa', 'Concluído', 'Cancelado'] as const;
const PRIORITY_LEVELS = ['Baixa', 'Média', 'Alta', 'Urgente'] as const;
const DEFAULT_PROJECT_COLOR = '#3B82F6';

export function registerCreateProjectTool(server: McpServer, ctx: McpToolContext): void {
  server.registerTool(
    'create_project',
    {
      title: 'Create Project',
      description:
        'Cria um novo projeto no workspace do TaskFlow do usuário autenticado, desde que seu papel permita ' +
        'escrita (Owner, Admin ou Member — Viewer não pode criar). O workspace é resolvido automaticamente a ' +
        'partir da identidade do usuário autenticado no servidor — nunca peça, solicite ou exiba workspaceId, ' +
        'firebaseUid ou qualquer outro identificador técnico ao usuário. O parâmetro leadId é opcional e de uso ' +
        'interno (obtenha-o pelas outras tools quando o usuário mencionar uma pessoa); se omitido, o próprio ' +
        'usuário autenticado é definido como líder do projeto.',
      inputSchema: {
        name: z.string().min(1, 'name é obrigatório'),
        description: z.string().optional(),
        color: z.string().min(1).optional(),
        status: z.enum(PROJECT_STATUSES).optional(),
        priority: z.enum(PRIORITY_LEVELS).optional(),
        leadId: z.string().min(1).optional(),
        memberIds: z.array(z.string().min(1)).optional(),
        startDate: z.string().min(1).optional(),
        dueDate: z.string().min(1).optional(),
      },
    },
    async ({ name, description, color, status, priority, leadId, memberIds, startDate, dueDate }) => {
      const { authUser, firestore } = ctx;
      const resolved = await resolveUserWorkspace(firestore, authUser.uid);
      if (!resolved) {
        return noWorkspaceResult();
      }

      if (!firestore) {
        return errorResult(DATABASE_UNAVAILABLE_MESSAGE);
      }

      if (!canWriteToWorkspace(resolved.role)) {
        return insufficientPermissionResult();
      }

      const finalLeadId = leadId ?? authUser.uid;
      const leadName = await getUserDisplayName(firestore, finalLeadId);

      const data: Omit<Project, 'id' | 'createdAt'> = {
        workspaceId: resolved.workspaceId,
        name,
        description: description ?? '',
        color: color ?? DEFAULT_PROJECT_COLOR,
        status: status ?? 'Planejamento',
        priority: priority ?? 'Média',
        leadId: finalLeadId,
        memberIds: memberIds ?? [],
        ...(leadName ? { leadName } : {}),
        ...(startDate ? { startDate } : {}),
        ...(dueDate ? { dueDate } : {}),
      };

      try {
        const project = await createProjectDoc(firestore, data);
        return jsonResult({ project });
      } catch (err: any) {
        return errorResult(`Erro ao criar projeto: ${err?.message || err}`);
      }
    }
  );
}
