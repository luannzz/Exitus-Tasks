import type express from 'express';
import type { AuthenticatedUser } from '../authContext';
import { WorkflowError, deleteProjectWorkflow, runWorkflowAction, saveProjectWorkflow } from './service';

interface WorkflowRouteDeps {
  verifyAuthToken: (req: express.Request) => Promise<AuthenticatedUser | null>;
  getFirestore: () => FirebaseFirestore.Firestore | null;
}

function sendError(res: express.Response, err: unknown) {
  if (err instanceof WorkflowError) {
    return res.status(err.status).json({ error: err.message, details: err.details });
  }
  console.error('[workflow] erro inesperado:', err);
  return res.status(500).json({ error: 'Não foi possível concluir a ação do fluxo.' });
}

/**
 * Rotas do fluxo de etapas (P-002). Toda transição passa por aqui (ou pelo
 * MCP), validada no servidor com o Firebase Admin.
 *  POST   /api/projects/:projectId/workflows              — criar um fluxo
 *  PUT    /api/projects/:projectId/workflows/:workflowId  — atualizar um fluxo
 *  DELETE /api/projects/:projectId/workflows/:workflowId  — excluir (se nenhuma tarefa usa)
 *  POST   /api/tasks/:taskId/workflow                     — { action, payload, expectedRevision }
 */
export function registerWorkflowRoutes(app: express.Express, deps: WorkflowRouteDeps): void {
  // Criar (sem :workflowId) ou atualizar um fluxo do projeto.
  const saveHandler: express.RequestHandler = async (req, res) => {
    try {
      const authUser = await deps.verifyAuthToken(req);
      if (!authUser) return res.status(401).json({ error: 'Não autorizado. Faça login novamente.' });
      const firestore = deps.getFirestore();
      if (!firestore) return res.status(503).json({ error: 'Banco de dados indisponível no momento.' });

      const { name, enabled, stages, roles } = req.body || {};
      const result = await saveProjectWorkflow(firestore, {
        projectId: req.params.projectId,
        workflowId: req.params.workflowId,
        name: typeof name === 'string' ? name : '',
        enabled: Boolean(enabled),
        stages,
        roles,
        actor: { uid: authUser.uid, displayName: authUser.displayName },
      });
      return res.json(result);
    } catch (err) {
      return sendError(res, err);
    }
  };
  app.post('/api/projects/:projectId/workflows', saveHandler);
  app.put('/api/projects/:projectId/workflows/:workflowId', saveHandler);

  app.delete('/api/projects/:projectId/workflows/:workflowId', async (req, res) => {
    try {
      const authUser = await deps.verifyAuthToken(req);
      if (!authUser) return res.status(401).json({ error: 'Não autorizado. Faça login novamente.' });
      const firestore = deps.getFirestore();
      if (!firestore) return res.status(503).json({ error: 'Banco de dados indisponível no momento.' });
      await deleteProjectWorkflow(firestore, {
        projectId: req.params.projectId,
        workflowId: req.params.workflowId,
        actor: { uid: authUser.uid },
      });
      return res.json({ ok: true });
    } catch (err) {
      return sendError(res, err);
    }
  });

  app.post('/api/tasks/:taskId/workflow', async (req, res) => {
    try {
      const authUser = await deps.verifyAuthToken(req);
      if (!authUser) return res.status(401).json({ error: 'Não autorizado. Faça login novamente.' });
      const firestore = deps.getFirestore();
      if (!firestore) return res.status(503).json({ error: 'Banco de dados indisponível no momento.' });

      const { action, payload, expectedRevision } = req.body || {};
      if (typeof action !== 'string') return res.status(400).json({ error: 'Ação do fluxo não informada.' });
      const task = await runWorkflowAction(firestore, {
        taskId: req.params.taskId,
        action,
        payload: payload && typeof payload === 'object' ? payload : {},
        expectedRevision: typeof expectedRevision === 'number' ? expectedRevision : undefined,
        actor: { uid: authUser.uid, displayName: authUser.displayName },
      });
      return res.json({ task });
    } catch (err) {
      return sendError(res, err);
    }
  });
}
