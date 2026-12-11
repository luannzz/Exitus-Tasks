/**
 * Sprints (P-006) no app: toda gravação vai para o servidor, que valida as
 * permissões e grava em transação (rotas em server/sprints/routes.ts). No modo
 * local (sem Firebase) as mesmas regras rodam no navegador, só para
 * demonstração e testes.
 */
import { isFirebaseConfigured } from './config.ts';
import { dbService } from './dbService.ts';
import { getCurrentAuthToken } from '../services/invitationApiService.ts';
import type { Sprint } from '../types/index.ts';
import type { SprintInput } from '../utils/sprints.ts';

export class SprintApiError extends Error {
  constructor(
    message: string,
    public readonly status: number
  ) {
    super(message);
  }
}

type Actor = { uid: string; displayName: string };

async function call<T>(method: 'POST' | 'PUT' | 'DELETE', url: string, body?: unknown): Promise<T> {
  const token = await getCurrentAuthToken();
  if (!token) throw new SprintApiError('Sessão expirada. Faça login novamente.', 401);
  const res = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new SprintApiError(data.error || `Erro ${res.status} na sprint.`, res.status);
  return data as T;
}

// Modo local: converte a recusa em SprintApiError com o mesmo status do servidor.
async function local<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e: any) {
    throw new SprintApiError(e?.message || 'Operação recusada.', e?.status || 400);
  }
}

const base = (sprintId: string) => `/api/sprints/${encodeURIComponent(sprintId)}`;

export const sprintApi = {
  async create(workspaceId: string, data: SprintInput, actor: Actor): Promise<Sprint> {
    if (!isFirebaseConfigured()) return local(() => dbService.localSprintCreate(workspaceId, data, actor));
    const { sprint } = await call<{ sprint: Sprint }>('POST', '/api/sprints', { workspaceId, ...data });
    return sprint;
  },

  async update(sprintId: string, data: SprintInput, actor: Actor): Promise<Sprint> {
    if (!isFirebaseConfigured()) return local(() => dbService.localSprintUpdate(sprintId, data, actor));
    const { sprint } = await call<{ sprint: Sprint }>('PUT', base(sprintId), data);
    return sprint;
  },

  async remove(sprintId: string, actor: Actor): Promise<{ unlinked: number }> {
    if (!isFirebaseConfigured()) return local(() => dbService.localSprintDelete(sprintId, actor));
    return call('DELETE', base(sprintId));
  },

  async linkTasks(sprintId: string, taskIds: string[], actor: Actor): Promise<{ linked: string[] }> {
    if (!isFirebaseConfigured()) return local(() => dbService.localSprintLink(sprintId, taskIds, actor));
    return call('POST', `${base(sprintId)}/tasks`, { taskIds });
  },

  async unlinkTask(sprintId: string, taskId: string, actor: Actor): Promise<void> {
    if (!isFirebaseConfigured()) return local(() => dbService.localSprintUnlink(sprintId, taskId, actor));
    await call('DELETE', `${base(sprintId)}/tasks/${encodeURIComponent(taskId)}`);
  },

  async transfer(fromSprintId: string, toSprintId: string, taskIds: string[], actor: Actor): Promise<{ transferred: string[] }> {
    if (!isFirebaseConfigured()) {
      return local(() => dbService.localSprintTransfer(fromSprintId, toSprintId, taskIds, actor));
    }
    return call('POST', `${base(fromSprintId)}/transfer`, { toSprintId, taskIds });
  },

  async close(
    sprintId: string,
    transfer: { toSprintId: string; taskIds: string[] } | null,
    actor: Actor
  ): Promise<{ sprint: Sprint; transferred: string[] }> {
    if (!isFirebaseConfigured()) {
      return local(() => dbService.localSprintClose(sprintId, transfer?.toSprintId ?? null, transfer?.taskIds ?? [], actor));
    }
    return call('POST', `${base(sprintId)}/close`, transfer ? { transferToSprintId: transfer.toSprintId, taskIds: transfer.taskIds } : {});
  },

  async reopen(sprintId: string, actor: Actor): Promise<Sprint> {
    if (!isFirebaseConfigured()) return local(() => dbService.localSprintReopen(sprintId, actor));
    const { sprint } = await call<{ sprint: Sprint }>('POST', `${base(sprintId)}/reopen`);
    return sprint;
  },
};
