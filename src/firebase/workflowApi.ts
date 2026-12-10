/**
 * Fluxo de etapas (P-002) no app: toda gravação vai para o servidor, que
 * valida a transição (rotas em server/workflow/routes.ts). No modo local
 * (sem Firebase) as mesmas regras rodam no navegador, só para demonstração.
 */
import { isFirebaseConfigured } from './config.ts';
import { dbService } from './dbService.ts';
import { getCurrentAuthToken } from '../services/invitationApiService.ts';
import type { ProjectWorkflow, Task, WorkflowRole, WorkflowStage } from '../types/index.ts';
import type { WorkflowActionName, WorkflowActionPayload } from '../utils/workflow.ts';

export class WorkflowApiError extends Error {
  constructor(
    message: string,
    public readonly status: number
  ) {
    super(message);
  }
}

async function call<T>(method: 'POST' | 'PUT' | 'DELETE', url: string, body: unknown): Promise<T> {
  const token = await getCurrentAuthToken();
  if (!token) throw new WorkflowApiError('Sessão expirada. Faça login novamente.', 401);
  const res = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new WorkflowApiError(data.error || `Erro ${res.status} no fluxo de etapas.`, res.status);
  return data as T;
}

export const workflowApi = {
  async runAction(
    taskId: string,
    action: WorkflowActionName,
    payload: WorkflowActionPayload,
    expectedRevision: number | undefined,
    actor: { uid: string; displayName: string }
  ): Promise<Task> {
    if (!isFirebaseConfigured()) {
      try {
        return await dbService.localWorkflowAction(taskId, action, payload, expectedRevision, actor);
      } catch (e: any) {
        throw new WorkflowApiError(e?.message || 'Ação recusada.', 400);
      }
    }
    const { task } = await call<{ task: Task }>('POST', `/api/tasks/${encodeURIComponent(taskId)}/workflow`, {
      action,
      payload,
      expectedRevision,
    });
    return task;
  },

  async saveConfig(
    projectId: string,
    workflowId: string | undefined,
    input: { name: string; enabled: boolean; stages: WorkflowStage[]; roles: WorkflowRole[] },
    actor: { uid: string; displayName: string }
  ): Promise<{ config: ProjectWorkflow; transferred: number; removedFromFlow: number }> {
    if (!isFirebaseConfigured()) {
      try {
        return await dbService.localSaveProjectWorkflow(projectId, workflowId, input, actor);
      } catch (e: any) {
        throw new WorkflowApiError(e?.message || 'Configuração recusada.', 400);
      }
    }
    const base = `/api/projects/${encodeURIComponent(projectId)}/workflows`;
    return workflowId
      ? call('PUT', `${base}/${encodeURIComponent(workflowId)}`, input)
      : call('POST', base, input);
  },

  async deleteConfig(projectId: string, workflowId: string): Promise<void> {
    if (!isFirebaseConfigured()) {
      try {
        return await dbService.localDeleteProjectWorkflow(projectId, workflowId);
      } catch (e: any) {
        throw new WorkflowApiError(e?.message || 'Não foi possível excluir o fluxo.', 400);
      }
    }
    await call('DELETE', `/api/projects/${encodeURIComponent(projectId)}/workflows/${encodeURIComponent(workflowId)}`, undefined);
  },
};
