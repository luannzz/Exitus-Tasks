/**
 * Ferramentas de sprint do MCP (P-006). Toda gravação passa pelo serviço de
 * server/sprints/service.ts, com as mesmas regras do app (quem cria, quem
 * organiza, uma tarefa em uma sprint só). O workspace vem sempre da
 * identidade do usuário autenticado, nunca do cliente.
 */
import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { Sprint } from '../../../src/types';
import { SPRINT_PHASE_LABEL, sprintPhase, todayKey } from '../../../src/utils/sprints';
import { resolveUserWorkspace } from '../../workspaceAuthz';
import { getProjectsByWorkspace, getTasksByWorkspace } from '../../dataAccess';
import { SprintError, createSprint, linkTasks, unlinkTask } from '../../sprints/service';
import type { McpToolContext } from '../context';
import { errorResult, jsonResult, noWorkspaceResult, DATABASE_UNAVAILABLE_MESSAGE } from './shared';

const PHASES = ['planned', 'active', 'closed'] as const;
const DATE = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use o formato AAAA-MM-DD');

const NO_IDS =
  'Nunca peça, solicite ou exiba sprintId, projectId, taskId, workspaceId ou qualquer outro ' +
  'identificador técnico ao usuário: obtenha-os pelas outras tools a partir dos nomes.';

/** Mensagem do erro de sprint para o usuário; erros inesperados viram mensagem genérica. */
export function sprintErrorResult(err: unknown, fallback: string) {
  if (err instanceof SprintError) return errorResult(err.message);
  console.error('[mcp sprints]', (err as any)?.message || err);
  return errorResult(fallback);
}

const norm = (v: unknown) =>
  typeof v === 'string' ? v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase() : '';

/**
 * Resolve participantes informados por nome ou e-mail entre os membros do
 * workspace. Nome ambíguo (duas pessoas) ou desconhecido vai para `unresolved`.
 */
export async function resolveMembersByName(
  firestore: FirebaseFirestore.Firestore,
  workspaceId: string,
  names: string[]
): Promise<{ ids: string[]; unresolved: string[] }> {
  const snap = await firestore.collection('workspaceMembers').where('workspaceId', '==', workspaceId).get();
  const members = snap.docs.map((d) => d.data() || {}).filter((m) => typeof m.userId === 'string');
  const ids: string[] = [];
  const unresolved: string[] = [];
  for (const raw of names) {
    const key = norm(raw);
    if (!key) continue;
    let hits = members.filter((m) => norm(m.email) === key || norm(m.displayName) === key);
    // Só o primeiro nome ("Bia"), quando identifica uma pessoa só.
    if (hits.length === 0) hits = members.filter((m) => norm(m.displayName).split(/\s+/)[0] === key);
    if (hits.length === 1) ids.push(hits[0].userId);
    else unresolved.push(raw);
  }
  return { ids: [...new Set(ids)], unresolved };
}

/** Sprint com fase calculada, nomes dos projetos e número de tarefas, para o modelo. */
function describeSprint(sprint: Sprint, projectNames: Map<string, string>, taskCount: number, today: string) {
  const phase = sprintPhase(sprint, today);
  return {
    ...sprint,
    phase,
    phaseLabel: SPRINT_PHASE_LABEL[phase],
    projectNames: sprint.projectIds.map((id) => projectNames.get(id) ?? 'Projeto removido'),
    taskCount,
  };
}

export function registerSprintTools(server: McpServer, ctx: McpToolContext): void {
  server.registerTool(
    'list_sprints',
    {
      title: 'List Sprints',
      description:
        'Lista as sprints do workspace do Prisma do usuário autenticado (somente leitura, qualquer papel), com a ' +
        'fase (planned = planejada, active = em andamento, closed = encerrada), os projetos (setores) envolvidos e ' +
        'o número de tarefas vinculadas. Filtros opcionais: phase e projectId (de list_projects). Use antes de ' +
        'criar uma sprint, para não duplicar uma que já existe, e para achar a sprint pelo nome. ' + NO_IDS,
      inputSchema: {
        phase: z.enum(PHASES).optional(),
        projectId: z.string().min(1).optional(),
      },
    },
    async ({ phase, projectId }) => {
      const { authUser, firestore } = ctx;
      const resolved = await resolveUserWorkspace(firestore, authUser.uid);
      if (!resolved) return noWorkspaceResult();
      if (!firestore) return errorResult(DATABASE_UNAVAILABLE_MESSAGE);
      try {
        const [snap, projects, tasks] = await Promise.all([
          firestore.collection('sprints').where('workspaceId', '==', resolved.workspaceId).get(),
          getProjectsByWorkspace(firestore, resolved.workspaceId),
          getTasksByWorkspace(firestore, resolved.workspaceId),
        ]);
        const projectNames = new Map(projects.map((p) => [p.id, p.name]));
        const counts = new Map<string, number>();
        tasks.forEach((t) => t.sprintId && counts.set(t.sprintId, (counts.get(t.sprintId) ?? 0) + 1));
        const today = todayKey();
        const sprints = snap.docs
          .map((d) => {
            const data = d.data() || {};
            const sprint = {
              ...data,
              id: d.id,
              participantIds: Array.isArray(data.participantIds) ? data.participantIds : [],
              projectIds: Array.isArray(data.projectIds) ? data.projectIds : [],
            } as Sprint;
            return describeSprint(sprint, projectNames, counts.get(d.id) ?? 0, today);
          })
          .filter((s) => (!phase || s.phase === phase) && (!projectId || s.projectIds.includes(projectId)))
          .sort((a, b) => (b.startDate || '').localeCompare(a.startDate || ''));
        return jsonResult({ sprints });
      } catch (err: any) {
        return errorResult(`Erro ao buscar sprints: ${err?.message || err}`);
      }
    }
  );

  server.registerTool(
    'create_sprint',
    {
      title: 'Create Sprint',
      description:
        'Cria uma sprint no workspace do usuário autenticado (Owner, Admin ou Member; Viewer não pode). Uma sprint ' +
        'reúne demandas de um ou mais projetos (setores, ex.: Comercial, Marketing, Tráfego) num período. Informe ' +
        'name, startDate e endDate (AAAA-MM-DD), projectIds (pelo menos um, de list_projects), e opcionalmente ' +
        'description (o objetivo) e participantNames (nomes ou e-mails dos membros participantes, como aparecem ' +
        'na ata; o servidor encontra a pessoa no workspace). Para montar a sprint a partir ' +
        'de uma ata: confira com list_sprints se ela já existe, crie-a aqui e depois crie as tarefas com create_task ' +
        'informando o sprintId, ou vincule tarefas existentes com add_tasks_to_sprint. ' + NO_IDS,
      inputSchema: {
        name: z.string().min(1, 'name é obrigatório'),
        description: z.string().optional(),
        startDate: DATE,
        endDate: DATE,
        projectIds: z.array(z.string().min(1)).min(1, 'Informe pelo menos um projeto'),
        participantNames: z.array(z.string().min(1)).optional(),
      },
    },
    async ({ name, description, startDate, endDate, projectIds, participantNames }) => {
      const { authUser, firestore } = ctx;
      const resolved = await resolveUserWorkspace(firestore, authUser.uid);
      if (!resolved) return noWorkspaceResult();
      if (!firestore) return errorResult(DATABASE_UNAVAILABLE_MESSAGE);
      try {
        const { ids: participantIds, unresolved } = participantNames?.length
          ? await resolveMembersByName(firestore, resolved.workspaceId, participantNames)
          : { ids: [], unresolved: [] };
        const sprint = await createSprint(firestore, {
          workspaceId: resolved.workspaceId,
          data: { name, description, startDate, endDate, projectIds, participantIds },
          actor: { uid: authUser.uid },
        });
        return jsonResult(
          unresolved.length
            ? {
                sprint,
                warning: `Não encontrei no workspace (ou há mais de uma pessoa com esse nome): ${unresolved.join(', ')}. A sprint foi criada sem esses participantes; dá para incluí-los na tela da sprint.`,
              }
            : { sprint }
        );
      } catch (err) {
        return sprintErrorResult(err, 'Não foi possível criar a sprint.');
      }
    }
  );

  server.registerTool(
    'add_tasks_to_sprint',
    {
      title: 'Add Tasks to Sprint',
      description:
        'Vincula tarefas existentes a uma sprint (até 200 por vez). Uma tarefa fica em uma sprint só: se já estiver ' +
        'em outra, a operação é recusada e é preciso removê-la de lá antes. Projetos das tarefas que ainda não estão ' +
        'na sprint passam a fazer parte dela. Sprints encerradas não recebem tarefas. ' + NO_IDS,
      inputSchema: {
        sprintId: z.string().min(1, 'sprintId é obrigatório'),
        taskIds: z.array(z.string().min(1)).min(1, 'Informe pelo menos uma tarefa'),
      },
    },
    async ({ sprintId, taskIds }) => {
      const { authUser, firestore } = ctx;
      if (!firestore) return errorResult(DATABASE_UNAVAILABLE_MESSAGE);
      try {
        const { linked } = await linkTasks(firestore, { sprintId, taskIds, actor: { uid: authUser.uid } });
        return jsonResult({ sprintId, linked });
      } catch (err) {
        return sprintErrorResult(err, 'Não foi possível adicionar as tarefas à sprint.');
      }
    }
  );

  server.registerTool(
    'remove_task_from_sprint',
    {
      title: 'Remove Task from Sprint',
      description:
        'Tira uma tarefa da sprint. A tarefa continua no projeto, só deixa de fazer parte da sprint. ' + NO_IDS,
      inputSchema: {
        sprintId: z.string().min(1, 'sprintId é obrigatório'),
        taskId: z.string().min(1, 'taskId é obrigatório'),
      },
    },
    async ({ sprintId, taskId }) => {
      const { authUser, firestore } = ctx;
      if (!firestore) return errorResult(DATABASE_UNAVAILABLE_MESSAGE);
      try {
        await unlinkTask(firestore, { sprintId, taskId, actor: { uid: authUser.uid } });
        return jsonResult({ sprintId, removed: taskId });
      } catch (err) {
        return sprintErrorResult(err, 'Não foi possível tirar a tarefa da sprint.');
      }
    }
  );
}
