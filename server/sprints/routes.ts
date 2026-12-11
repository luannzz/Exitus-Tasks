import type express from 'express';
import type { AuthenticatedUser } from '../authContext';
import {
  SprintError,
  closeSprint,
  createSprint,
  deleteSprint,
  linkTasks,
  reopenSprint,
  transferTasks,
  unlinkTask,
  updateSprint,
} from './service';

interface SprintRouteDeps {
  verifyAuthToken: (req: express.Request) => Promise<AuthenticatedUser | null>;
  getFirestore: () => FirebaseFirestore.Firestore | null;
}

function sendError(res: express.Response, err: unknown) {
  if (err instanceof SprintError) {
    return res.status(err.status).json({ error: err.message, details: err.details });
  }
  console.error('[sprints] erro inesperado:', err);
  return res.status(500).json({ error: 'Não foi possível concluir a operação da sprint.' });
}

/**
 * Rotas das sprints (P-006). Toda gravação de sprint e de vínculo tarefa ↔
 * sprint passa por aqui, validada no servidor com o Firebase Admin. A leitura
 * é feita pelo app direto no Firestore (regras: membros do workspace).
 *  POST   /api/sprints                          — criar { workspaceId, ...campos }
 *  PUT    /api/sprints/:sprintId                — editar campos
 *  DELETE /api/sprints/:sprintId                — excluir (limpa os vínculos; tarefas ficam)
 *  POST   /api/sprints/:sprintId/close          — encerrar { transferToSprintId?, taskIds? }
 *  POST   /api/sprints/:sprintId/reopen         — reabrir
 *  POST   /api/sprints/:sprintId/tasks          — vincular tarefas { taskIds }
 *  DELETE /api/sprints/:sprintId/tasks/:taskId  — remover o vínculo
 *  POST   /api/sprints/:sprintId/transfer       — transferir { toSprintId, taskIds }
 */
export function registerSprintRoutes(app: express.Express, deps: SprintRouteDeps): void {
  const handle =
    (fn: (fs: FirebaseFirestore.Firestore, actor: { uid: string; displayName: string }, req: express.Request) => Promise<unknown>): express.RequestHandler =>
    async (req, res) => {
      try {
        const authUser = await deps.verifyAuthToken(req);
        if (!authUser) return res.status(401).json({ error: 'Não autorizado. Faça login novamente.' });
        const firestore = deps.getFirestore();
        if (!firestore) return res.status(503).json({ error: 'Banco de dados indisponível no momento.' });
        const result = await fn(firestore, { uid: authUser.uid, displayName: authUser.displayName }, req);
        return res.json(result ?? { ok: true });
      } catch (err) {
        return sendError(res, err);
      }
    };
  const body = (req: express.Request) => (req.body && typeof req.body === 'object' ? req.body : {});

  app.post(
    '/api/sprints',
    handle(async (fs, actor, req) => {
      const { workspaceId, ...data } = body(req);
      return { sprint: await createSprint(fs, { workspaceId: typeof workspaceId === 'string' ? workspaceId : '', data, actor }) };
    })
  );
  app.put(
    '/api/sprints/:sprintId',
    handle(async (fs, actor, req) => ({ sprint: await updateSprint(fs, { sprintId: req.params.sprintId, data: body(req), actor }) }))
  );
  app.delete(
    '/api/sprints/:sprintId',
    handle((fs, actor, req) => deleteSprint(fs, { sprintId: req.params.sprintId, actor }))
  );
  app.post(
    '/api/sprints/:sprintId/close',
    handle((fs, actor, req) => {
      const { transferToSprintId, taskIds } = body(req);
      return closeSprint(fs, {
        sprintId: req.params.sprintId,
        actor,
        transferToSprintId: typeof transferToSprintId === 'string' && transferToSprintId ? transferToSprintId : null,
        taskIds,
      });
    })
  );
  app.post(
    '/api/sprints/:sprintId/reopen',
    handle(async (fs, actor, req) => ({ sprint: await reopenSprint(fs, { sprintId: req.params.sprintId, actor }) }))
  );
  app.post(
    '/api/sprints/:sprintId/tasks',
    handle((fs, actor, req) => linkTasks(fs, { sprintId: req.params.sprintId, taskIds: body(req).taskIds, actor }))
  );
  app.delete(
    '/api/sprints/:sprintId/tasks/:taskId',
    handle((fs, actor, req) => unlinkTask(fs, { sprintId: req.params.sprintId, taskId: req.params.taskId, actor }))
  );
  app.post(
    '/api/sprints/:sprintId/transfer',
    handle((fs, actor, req) => {
      const { toSprintId, taskIds } = body(req);
      return transferTasks(fs, {
        fromSprintId: req.params.sprintId,
        toSprintId: typeof toSprintId === 'string' ? toSprintId : '',
        taskIds,
        actor,
      });
    })
  );
}
