import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { getWorkspaceRole, canWriteToWorkspace } from '../../workspaceAuthz';
import { getTaskById, updateTaskDoc, getUserDisplayName, getStatusByRole } from '../../dataAccess';
import { completionPatch } from '../../../src/utils/completion';
import { statusKey } from '../../../src/utils/statusUtils';
import type { Task } from '../../../src/types';
import { WorkflowError, runWorkflowAction } from '../../workflow/service';
import type { McpToolContext } from '../context';
import { findMemberByName, memberMatchError } from '../members';
import {
  accessDeniedResult,
  errorResult,
  insufficientPermissionResult,
  jsonResult,
  DATABASE_UNAVAILABLE_MESSAGE,
} from './shared';

const PRIORITY_LEVELS = ['Baixa', 'Média', 'Alta', 'Urgente'] as const;

export function registerUpdateTaskTool(server: McpServer, ctx: McpToolContext): void {
  server.registerTool(
    'update_task',
    {
      title: 'Update Task',
      description:
        'Atualiza campos de uma tarefa existente do TaskFlow (título, descrição, status, prioridade, ' +
        'responsável e datas), desde que o usuário autenticado pertença ao workspace da tarefa e seu papel ' +
        'permita escrita (Owner, Admin ou Member — Viewer não pode editar). Apenas os campos informados são ' +
        'alterados; os demais permanecem exatamente como estavam. O parâmetro taskId é obrigatório e de uso ' +
        'interno: obtenha-o a partir do resultado das tools list_tasks, get_task ou search. Para trocar o ' +
        'responsável, informe assigneeName com o nome ou e-mail da pessoa como o usuário falou; o servidor encontra ' +
        'o membro no workspace da tarefa e, se não achar ou houver mais de uma pessoa com esse nome, devolve erro ' +
        'sem alterar nada. assigneeId (uso interno) também é aceito e tem prioridade. Nunca peça, solicite ou exiba taskId, assigneeId, workspaceId, firebaseUid ou qualquer outro ' +
        'identificador técnico ao usuário. Em tarefas de projetos com fluxo de etapas, mudar o status para o de ' +
        'conclusão é recusado (use task_workflow_action com completeStage) e só gerente, Admin ou Proprietário ' +
        'trocam o responsável.',
      inputSchema: {
        taskId: z.string().min(1, 'taskId é obrigatório'),
        title: z.string().min(1).optional(),
        description: z.string().optional(),
        status: z.string().min(1).optional(),
        priority: z.enum(PRIORITY_LEVELS).optional(),
        assigneeId: z.string().min(1).optional(),
        assigneeName: z.string().min(1).optional(),
        startDate: z.string().min(1).optional(),
        dueDate: z.string().min(1).optional(),
      },
    },
    async ({ taskId, title, description, status, priority, assigneeId, assigneeName: assigneeQuery, startDate, dueDate }) => {
      const { authUser, firestore } = ctx;
      if (!firestore) {
        return errorResult(DATABASE_UNAVAILABLE_MESSAGE);
      }

      let task;
      try {
        task = await getTaskById(firestore, taskId);
      } catch (err: any) {
        return errorResult(`Erro ao buscar tarefa: ${err?.message || err}`);
      }

      if (!task) {
        return errorResult(`Tarefa "${taskId}" não encontrada.`);
      }

      // A permissão é validada estritamente pelo workspaceId real da tarefa
      // encontrada, nunca por um valor informado pelo cliente.
      const role = await getWorkspaceRole(firestore, task.workspaceId, authUser.uid);
      if (!role) {
        return accessDeniedResult();
      }
      if (!canWriteToWorkspace(role)) {
        return insufficientPermissionResult();
      }

      // Responsável pelo nome: resolvido entre os membros do workspace da tarefa.
      let matchedName: string | undefined;
      if (!assigneeId && assigneeQuery) {
        const found = await findMemberByName(firestore, task.workspaceId, assigneeQuery);
        if (found.status !== 'ok') return errorResult(memberMatchError(assigneeQuery, found));
        assigneeId = found.userId;
        matchedName = found.name || undefined;
      }

      // Tarefa no fluxo de etapas (P-002): status e responsável passam pelas
      // mesmas regras do app (servidor), nunca por gravação direta.
      let current: Task = task;
      if (task.workflow && (status !== undefined || assigneeId !== undefined)) {
        try {
          if (status !== undefined && status !== task.status) {
            current = await runWorkflowAction(firestore, {
              taskId,
              action: 'changeStatus',
              payload: { status },
              actor: { uid: authUser.uid },
            });
          }
          if (assigneeId !== undefined && assigneeId !== current.assigneeId) {
            current = await runWorkflowAction(firestore, {
              taskId,
              action: 'reassign',
              payload: { assigneeId },
              actor: { uid: authUser.uid },
            });
          }
        } catch (err: any) {
          return errorResult(err instanceof WorkflowError ? err.message : `Erro ao atualizar tarefa: ${err?.message || err}`);
        }
        status = undefined;
        assigneeId = undefined;
        if ([title, description, priority, startDate, dueDate].every((v) => v === undefined)) {
          return jsonResult({ task: current });
        }
      }

      const updates: Partial<Task> = {};
      if (title !== undefined) updates.title = title;
      if (description !== undefined) updates.description = description;
      if (status !== undefined) updates.status = status;
      if (priority !== undefined) updates.priority = priority;
      if (startDate !== undefined) updates.startDate = startDate;
      if (dueDate !== undefined) updates.dueDate = dueDate;
      if (assigneeId !== undefined) {
        updates.assigneeId = assigneeId;
        const assigneeName = (await getUserDisplayName(firestore, assigneeId)) ?? matchedName;
        if (assigneeName) updates.assigneeName = assigneeName;
      }

      if (Object.keys(updates).length === 0) {
        return errorResult('Nenhum campo para atualizar foi informado.');
      }

      // Histórico de concluídas: mesma regra do app (WorkspaceContext.updateTask)
      // — grava data/autor ao entrar no status de conclusão do projeto e limpa
      // ao sair dele.
      if (status !== undefined) {
        try {
          const doneStatus = await getStatusByRole(firestore, task.workspaceId, task.projectId, 'isDone');
          const isDone = (s: string | undefined) => !!doneStatus && statusKey(doneStatus.name) === statusKey(s);
          const patch = completionPatch(isDone(task.status), isDone(status), {
            uid: authUser.uid,
            displayName: (await getUserDisplayName(firestore, authUser.uid)) || '',
          });
          Object.assign(updates, patch);
        } catch (err) {
          console.warn('update_task: não foi possível registrar a conclusão:', err);
        }
      }

      try {
        await updateTaskDoc(firestore, taskId, updates);
        return jsonResult({ task: { ...current, ...updates } });
      } catch (err: any) {
        return errorResult(`Erro ao atualizar tarefa: ${err?.message || err}`);
      }
    }
  );
}
