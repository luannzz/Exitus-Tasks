import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { getWorkspaceRole, canWriteToWorkspace } from '../../workspaceAuthz';
import { getProjectById, createTaskDoc, getUserDisplayName, getStatusByRole } from '../../dataAccess';
import type { Task } from '../../../src/types';
import { getProjectWorkflows, startWorkflowIfActive } from '../../workflow/service';
import type { McpToolContext } from '../context';
import {
  accessDeniedResult,
  errorResult,
  insufficientPermissionResult,
  jsonResult,
  DATABASE_UNAVAILABLE_MESSAGE,
} from './shared';

const PRIORITY_LEVELS = ['Baixa', 'Média', 'Alta', 'Urgente'] as const;

export const MISSING_DEFAULT_STATUS_MESSAGE =
  'O projeto não possui um status inicial definido para novas tarefas. Informe o status desejado ' +
  'ou defina um status inicial no Kanban do projeto no Prisma e tente novamente.';

export function registerCreateTaskTool(server: McpServer, ctx: McpToolContext): void {
  server.registerTool(
    'create_task',
    {
      title: 'Create Task',
      description:
        'Cria uma nova tarefa em um projeto do TaskFlow, desde que o usuário autenticado pertença ao workspace ' +
        'do projeto e seu papel permita escrita (Owner, Admin ou Member — Viewer não pode criar). O parâmetro ' +
        'projectId é obrigatório e de uso interno: obtenha-o a partir do resultado da tool list_projects quando ' +
        'o usuário mencionar um projeto pelo nome. O parâmetro assigneeId é opcional e de uso interno (obtenha-o ' +
        'pelas outras tools quando o usuário mencionar uma pessoa). Nunca peça, solicite ou exiba projectId, ' +
        'assigneeId, workspaceId, firebaseUid ou qualquer outro identificador técnico ao usuário. ' +
        'Em projetos com fluxo de etapas, a tarefa entra na etapa 1 do fluxo informado em workflowName (pelo nome) ' +
        'ou, sem informar, do primeiro fluxo ativo; use withoutWorkflow=true para criar sem fluxo.',
      inputSchema: {
        projectId: z.string().min(1, 'projectId é obrigatório'),
        title: z.string().min(1, 'title é obrigatório'),
        description: z.string().optional(),
        status: z.string().min(1).optional(),
        priority: z.enum(PRIORITY_LEVELS).optional(),
        assigneeId: z.string().min(1).optional(),
        tags: z.array(z.string().min(1)).optional(),
        startDate: z.string().min(1).optional(),
        dueDate: z.string().min(1).optional(),
        // Fluxo de etapas (P-002): nome do fluxo do projeto; sem informar, usa o
        // primeiro fluxo ativo. withoutWorkflow cria a tarefa sem fluxo.
        workflowName: z.string().min(1).optional(),
        withoutWorkflow: z.boolean().optional(),
      },
    },
    async ({ projectId, title, description, status, priority, assigneeId, tags, startDate, dueDate, workflowName, withoutWorkflow }) => {
      const { authUser, firestore } = ctx;
      if (!firestore) {
        return errorResult(DATABASE_UNAVAILABLE_MESSAGE);
      }

      let project;
      try {
        project = await getProjectById(firestore, projectId);
      } catch (err: any) {
        return errorResult(`Erro ao buscar projeto: ${err?.message || err}`);
      }

      if (!project) {
        return errorResult(`Projeto "${projectId}" não encontrado.`);
      }

      // A permissão é validada estritamente pelo workspaceId real do projeto
      // encontrado, nunca por um valor informado pelo cliente.
      const role = await getWorkspaceRole(firestore, project.workspaceId, authUser.uid);
      if (!role) {
        return accessDeniedResult();
      }
      if (!canWriteToWorkspace(role)) {
        return insufficientPermissionResult();
      }

      // Sem status explícito, usa o nome ATUAL do status marcado como isDefault no
      // projeto. Não há nome fixo de fallback: sem status inicial, nada é criado
      // (evita recriar implicitamente um status que o usuário renomeou ou excluiu).
      let taskStatus = status;
      if (!taskStatus) {
        try {
          taskStatus = (await getStatusByRole(firestore, project.workspaceId, projectId, 'isDefault'))?.name.trim();
        } catch (err: any) {
          return errorResult(`Erro ao buscar o status inicial do projeto: ${err?.message || err}`);
        }
        if (!taskStatus) {
          return errorResult(MISSING_DEFAULT_STATUS_MESSAGE);
        }
      }

      const creatorName = (await getUserDisplayName(firestore, authUser.uid)) ?? 'Usuário';
      const assigneeName = assigneeId ? await getUserDisplayName(firestore, assigneeId) : undefined;

      const data: Omit<Task, 'id' | 'createdAt' | 'subtasksCount' | 'completedSubtasksCount' | 'progress'> = {
        workspaceId: project.workspaceId,
        projectId,
        title,
        description: description ?? '',
        creatorId: authUser.uid,
        creatorName,
        collaboratorIds: [],
        status: taskStatus,
        priority: priority ?? 'Média',
        tags: tags ?? [],
        ...(assigneeId ? { assigneeId, ...(assigneeName ? { assigneeName } : {}) } : {}),
        ...(startDate ? { startDate } : {}),
        ...(dueDate ? { dueDate } : {}),
      };

      try {
        const task = await createTaskDoc(firestore, data);
        // Projeto com fluxo de etapas ativo (P-002): a tarefa entra na etapa 1,
        // com o titular do papel como responsável.
        let chosenWorkflowId: string | undefined;
        if (workflowName) {
          const key = workflowName.trim().toLowerCase();
          chosenWorkflowId = (await getProjectWorkflows(firestore, projectId)).find(
            (f) => f.enabled && f.name.trim().toLowerCase() === key
          )?.id;
          if (!chosenWorkflowId) {
            return jsonResult({ task, warning: `Fluxo "${workflowName}" não encontrado ou inativo; a tarefa ficou sem fluxo.` });
          }
        }
        const inFlow = withoutWorkflow
          ? null
          : await startWorkflowIfActive(firestore, task, { uid: authUser.uid, displayName: creatorName }, chosenWorkflowId).catch((err) => {
          console.warn('create_task: não foi possível colocar a tarefa no fluxo:', err?.message || err);
          return null;
        });
        return jsonResult({ task: inFlow ?? task });
      } catch (err: any) {
        return errorResult(`Erro ao criar tarefa: ${err?.message || err}`);
      }
    }
  );
}
