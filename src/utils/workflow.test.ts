/**
 * Regras do fluxo de etapas (P-002). `bun test src/utils/workflow.test.ts`
 */
import { describe, test, expect } from 'bun:test';
import type { ProjectWorkflow, Task, WorkspaceRole } from '../types/index.ts';
import {
  workflowProgress,
  decideWorkflowAction,
  planHolderTransfers,
  validateWorkflowConfig,
  normalizeStages,
  peoplePerStage,
  stageHolder,
  openTasksByStage,
  type WorkflowActionName,
  type WorkflowActionPayload,
  type WorkflowActor,
  type WorkflowContext,
} from './workflow.ts';

const NAMES: Record<string, string> = {
  ana: 'Ana', bia: 'Bia', caio: 'Caio', duda: 'Duda', edu: 'Edu', gil: 'Gil', owner: 'Olga', admin: 'Adm', vera: 'Vera',
};

// Etapas: Criação (Bia) → Revisão (Caio) → Aprovação final (Ana). Gerente do projeto: Gil.
function config(over: Partial<ProjectWorkflow> = {}): ProjectWorkflow {
  return {
    id: 'wf1',
    name: 'Post',
    projectId: 'p1',
    workspaceId: 'ws',
    enabled: true,
    version: 3,
    roles: [
      { id: 'r_des', name: 'Design', memberIds: ['bia', 'duda'] },
      { id: 'r_rev', name: 'Revisão', memberIds: ['caio'] },
      { id: 'r_apr', name: 'Aprovação', memberIds: ['ana'] },
    ],
    stages: [
      { id: 's1', name: 'Criação', roleId: 'r_des' },
      { id: 's2', name: 'Revisão', roleId: 'r_rev' },
      { id: 's3', name: 'Aprovação final', roleId: 'r_apr' },
    ],
    updatedAt: '2026-12-10T00:00:00Z',
    ...over,
  };
}

function task(over: Partial<Task> = {}): Task {
  return {
    id: 't1', workspaceId: 'ws', projectId: 'p1', title: 'Post', description: '', creatorId: 'edu',
    collaboratorIds: [], status: 'Em andamento', priority: 'Média', createdAt: '2026-12-01T00:00:00Z',
    tags: [], subtasksCount: 0, completedSubtasksCount: 0, progress: 0,
    ...over,
  };
}

const ROLES: Record<string, WorkspaceRole> = {
  owner: 'Owner', admin: 'Admin', vera: 'Viewer',
};
function actor(uid: string): WorkflowActor {
  return { uid, name: NAMES[uid], role: ROLES[uid] ?? 'Member', isLead: uid === 'gil' };
}

const ctx: WorkflowContext = {
  doneStatus: 'Concluído',
  initialStatus: 'A fazer',
  now: '2026-12-10T12:00:00Z',
  nameOf: (uid) => NAMES[uid],
};

/** Aplica uma ação e devolve a tarefa resultante (falha o teste se recusada). */
function run(t: Task, action: WorkflowActionName, who: string, payload: WorkflowActionPayload = {}, cfg = config()): Task {
  const d = decideWorkflowAction(t, cfg, action, payload, actor(who), ctx);
  if (d.ok === false) throw new Error(`${action} por ${who} recusada: ${d.message}`);
  return { ...t, ...d.taskPatch };
}
function refuse(t: Task, action: WorkflowActionName, who: string, payload: WorkflowActionPayload = {}, cfg = config()) {
  const d = decideWorkflowAction(t, cfg, action, payload, actor(who), ctx);
  expect(d.ok).toBe(false);
  return d as { ok: false; code: string; message: string };
}

const started = () => run(task(), 'start', 'edu');

describe('início e avanço (D1, D3)', () => {
  test('o criador coloca a tarefa nova na etapa 1, com o titular do papel', () => {
    const t = started();
    expect(t.workflow).toMatchObject({ workflowId: 'wf1', stageId: 's1', state: 'in_progress', revision: 1, configVersion: 3 });
    expect(t.progress).toBe(0);
    expect(t.assigneeId).toBe('bia');
    expect(t.assigneeName).toBe('Bia');
    expect(t.workflow!.participantIds).toEqual(['bia']);
  });

  test('outro membro não pode iniciar o fluxo numa tarefa que não criou', () => {
    refuse(task(), 'start', 'caio');
  });

  test('o responsável conclui a etapa e a tarefa vai para o titular da próxima', () => {
    const d = decideWorkflowAction(started(), config(), 'completeStage', {}, actor('bia'), ctx);
    expect(d.ok).toBe(true);
    if (!d.ok) return;
    expect(d.taskPatch.assigneeId).toBe('caio');
    expect(d.taskPatch.workflow).toMatchObject({ stageId: 's2', state: 'in_progress', revision: 2 });
    expect(d.log.meta).toMatchObject({ capacity: 'assignee', fromStageId: 's1', toStageId: 's2' });
    expect(d.notifications).toEqual([expect.objectContaining({ userId: 'caio' })]);
  });

  test('gerente, Admin e Owner concluem no lugar do responsável, e o histórico registra quem fez', () => {
    for (const [who, capacity] of [['gil', 'manager'], ['admin', 'admin'], ['owner', 'owner']] as const) {
      const d = decideWorkflowAction(started(), config(), 'completeStage', {}, actor(who), ctx);
      expect(d.ok).toBe(true);
      if (!d.ok) continue;
      expect(d.log.meta).toMatchObject({ capacity, actorId: who, onBehalfOfId: 'bia' });
      expect(d.log.details).toContain('em nome de Bia');
    }
  });

  test('membro que não é o responsável e Viewer não concluem a etapa', () => {
    refuse(started(), 'completeStage', 'caio');
    expect(refuse(started(), 'completeStage', 'vera').code).toBe('forbidden');
  });

  test('gerente com papel Viewer no workspace não ganha permissão de gerente', () => {
    const d = decideWorkflowAction(started(), config(), 'completeStage', {}, { ...actor('gil'), role: 'Viewer' }, ctx);
    expect(d.ok).toBe(false);
  });

  test('concluir a última etapa conclui a tarefa no status isDone, com data e autor', () => {
    let t = started();
    t = run(t, 'completeStage', 'bia');
    t = run(t, 'completeStage', 'caio');
    t = run(t, 'completeStage', 'ana');
    expect(t.status).toBe('Concluído');
    expect(t.completedAt).toBe(ctx.now);
    expect(t.completedById).toBe('ana');
    expect(t.workflow).toMatchObject({ state: 'done', stageId: 's3', revision: 4 });
    expect(t.workflow!.participantIds).toEqual(['bia', 'caio', 'ana']);
  });

  test('papel sem membros deixa a etapa sem responsável', () => {
    const cfg = config({ roles: [...config().roles.slice(0, 2), { id: 'r_apr', name: 'Aprovação', memberIds: [] }] });
    let t = run(task(), 'start', 'edu', {}, cfg);
    t = run(t, 'completeStage', 'bia', {}, cfg);
    t = run(t, 'completeStage', 'caio', {}, cfg);
    expect(t.workflow!.stageId).toBe('s3');
    expect(t.assigneeId).toBeNull();
  });
});

describe('ajustes (D2 e D4)', () => {
  const atReview = () => run(started(), 'completeStage', 'bia'); // s2, Caio
  const atFinal = () => run(atReview(), 'completeStage', 'caio'); // s3, Ana

  test('depois do ajuste feito, a tarefa segue o fluxo para a próxima etapa (não volta para quem pediu)', () => {
    let t = run(atFinal(), 'requestAdjustment', 'ana', { targetStageId: 's1', note: 'Trocar a foto' });
    expect(t.workflow).toMatchObject({ stageId: 's1', state: 'adjustment' });
    expect(t.workflow!.adjustment).toMatchObject({ round: 1, requestedById: 'ana', fromStageId: 's3' });
    expect(t.assigneeId).toBe('bia');

    const d = decideWorkflowAction(t, config(), 'completeAdjustment', {}, actor('bia'), ctx);
    expect(d.ok).toBe(true);
    if (!d.ok) return;
    // Segue para a Revisão (Caio), como numa conclusão normal da Criação.
    expect(d.taskPatch.workflow).toMatchObject({ stageId: 's2', state: 'in_progress', adjustment: null });
    expect(d.taskPatch.assigneeId).toBe('caio');
    expect(d.log.action).toBe('Fluxo: ajuste feito');
    // Caio recebe a etapa; Ana é avisada de que o ajuste foi feito.
    expect(d.notifications.map((n) => n.userId)).toEqual(['caio', 'ana']);

    t = { ...t, ...d.taskPatch };
    t = run(t, 'completeStage', 'caio');
    expect(t.workflow).toMatchObject({ stageId: 's3', state: 'in_progress' });
    expect(t.assigneeId).toBe('ana');
  });

  test('gerente, Admin e Owner marcam o ajuste como feito; outro membro não', () => {
    const pending = () => run(atFinal(), 'requestAdjustment', 'ana', { targetStageId: 's1', note: 'x' });
    for (const who of ['gil', 'admin', 'owner']) {
      expect(run(pending(), 'completeAdjustment', who).workflow).toMatchObject({ stageId: 's2', state: 'in_progress' });
    }
    refuse(pending(), 'completeAdjustment', 'caio');
  });

  test('tarefas antigas aguardando conferência ainda podem ser aprovadas ou reprovadas', () => {
    const legacy = () => {
      const t = run(atFinal(), 'requestAdjustment', 'ana', { targetStageId: 's1', note: 'x' });
      return { ...t, assigneeId: 'ana', workflow: { ...t.workflow!, stageId: 's3', state: 'awaiting_review' as const } };
    };
    expect(run(legacy(), 'approveAdjustment', 'ana').workflow!.state).toBe('done');
    expect(run(legacy(), 'rejectAdjustment', 'ana', { note: 'y' }).workflow!.state).toBe('adjustment');
    refuse(legacy(), 'approveAdjustment', 'caio');
  });

  test('quem já trabalhou na tarefa pode pedir ajuste; quem nunca trabalhou, não', () => {
    // Bia trabalhou na Criação; a tarefa está na Aprovação final (Ana).
    expect(run(atFinal(), 'requestAdjustment', 'bia', { targetStageId: 's2', note: 'Texto' }).workflow!.state).toBe('adjustment');
    refuse(atFinal(), 'requestAdjustment', 'duda', { targetStageId: 's2', note: 'Texto' });
  });

  test('gerente, Admin e Owner pedem ajuste mesmo sem ter trabalhado na tarefa', () => {
    for (const who of ['gil', 'admin', 'owner']) {
      expect(run(atFinal(), 'requestAdjustment', who, { targetStageId: 's1', note: 'x' }).workflow!.state).toBe('adjustment');
    }
  });

  test('ajuste precisa de descrição e de uma etapa anterior à atual', () => {
    refuse(atReview(), 'requestAdjustment', 'caio', { targetStageId: 's1', note: '  ' });
    refuse(atReview(), 'requestAdjustment', 'caio', { targetStageId: 's3', note: 'x' });
    refuse(atReview(), 'requestAdjustment', 'caio', { targetStageId: 's2', note: 'x' });
  });

  test('não é possível concluir a etapa durante o ajuste', () => {
    const t = run(atFinal(), 'requestAdjustment', 'ana', { targetStageId: 's1', note: 'x' });
    expect(refuse(t, 'completeStage', 'bia').code).toBe('conflict');
  });
});

describe('status do Kanban (D5) e reabertura (D6)', () => {
  test('mover entre colunas comuns não muda a etapa', () => {
    const t = run(started(), 'changeStatus', 'bia', { status: 'Em revisão' });
    expect(t.status).toBe('Em revisão');
    expect(t.workflow).toMatchObject({ stageId: 's1', state: 'in_progress' });
    expect(t.assigneeId).toBe('bia');
  });

  test('mover para a coluna de conclusão é recusado; gerente usa concluir fora do fluxo', () => {
    expect(refuse(started(), 'changeStatus', 'bia', { status: 'concluído' }).message).toContain('etapa final');
    refuse(started(), 'forceComplete', 'bia');
    const t = run(started(), 'forceComplete', 'gil');
    expect(t.status).toBe('Concluído');
    expect(t.workflow!.state).toBe('done');
    expect(t.completedById).toBe('gil');
  });

  test('reabrir volta para a última etapa com o titular e limpa a conclusão', () => {
    let t = started();
    for (const who of ['bia', 'caio', 'ana']) t = run(t, 'completeStage', who);
    t = run(t, 'changeStatus', 'caio', { status: 'Em andamento' });
    expect(t.status).toBe('Em andamento');
    expect(t.workflow).toMatchObject({ stageId: 's3', state: 'in_progress' });
    expect(t.assigneeId).toBe('ana');
    expect(t.completedAt).toBeNull();
    expect(t.completedById).toBeNull();
  });

  test('trocar o responsável manualmente é só para gerente, Admin e Owner', () => {
    refuse(started(), 'reassign', 'bia', { assigneeId: 'duda' });
    const t = run(started(), 'reassign', 'gil', { assigneeId: 'duda' });
    expect(t.assigneeId).toBe('duda');
    expect(t.workflow!.stageId).toBe('s1');
  });

  test('gerente move a tarefa para qualquer etapa', () => {
    const t = run(started(), 'setStage', 'owner', { stageId: 's3' });
    expect(t.workflow!.stageId).toBe('s3');
    expect(t.assigneeId).toBe('ana');
    refuse(started(), 'setStage', 'bia', { stageId: 's3' });
  });

  test('fluxo desativado recusa as ações', () => {
    expect(refuse(started(), 'completeStage', 'bia', {}, config({ enabled: false })).code).toBe('invalid');
  });
});

describe('pessoas dentro de cada etapa', () => {
  let n = 0;
  const id = (p: string) => `${p}_${++n}`;
  // Criação e Aprovação final compartilham o papel Design; "Aprovação" fica sem etapa.
  const shared = config({ stages: config().stages.map((s) => (s.id === 's3' ? { ...s, roleId: 'r_des' } : s)) });

  test('papel compartilhado vira um grupo por etapa, com as mesmas pessoas; papel sem uso sai', () => {
    const out = peoplePerStage(shared, id);
    expect(out.roles.map((r) => [r.name, r.memberIds])).toEqual([
      ['Criação', ['bia', 'duda']], ['Revisão', ['caio']], ['Aprovação final', ['bia', 'duda']],
    ]);
    expect(new Set(out.stages.map((s) => s.roleId)).size).toBe(3);
    expect(out.stages[0].roleId).toBe('r_des');
    expect(peoplePerStage(out, id)).toEqual(out);
    const writerIds = new Set(Object.keys(NAMES));
    expect(validateWorkflowConfig({ name: 'x', enabled: true, ...out }, { writerIds, hasDoneStatus: true })).toEqual([]);
  });

  test('separar não transfere tarefas; trocar o titular de uma etapa separada transfere só as dela', () => {
    const next = { ...shared, ...peoplePerStage(shared, id) };
    const at = (tid: string, stageId: string) => ({ ...run(task({ id: tid }), 'start', 'edu', {}, shared), workflow: { ...started().workflow!, stageId } });
    const tasks = [at('a', 's1'), at('b', 's3')];
    expect(planHolderTransfers(shared, next, tasks)).toEqual([]);
    next.roles[2].memberIds = ['duda', 'bia'];
    expect(planHolderTransfers(shared, next, tasks).map((t) => [t.taskId, t.toUid])).toEqual([['b', 'duda']]);
  });
});

describe('escolher o responsável da etapa na tarefa (D1)', () => {
  // Design: Bia (titular) e Duda. Revisão: Caio (titular) e Duda.
  const cfg = config({ roles: config().roles.map((r) => (r.id === 'r_rev' ? { ...r, memberIds: ['caio', 'duda'] } : r)) });
  const begin = () => run(task(), 'start', 'edu', {}, cfg);

  test('escolhe a etapa atual ou uma próxima; etapa que já passou, não', () => {
    let t = run(begin(), 'setStageAssignee', 'bia', { stageId: 's1', assigneeId: 'duda' }, cfg);
    expect(t.assigneeId).toBe('duda');
    expect(t.workflow).toMatchObject({ stageId: 's1', stageAssignees: { s1: 'duda' } });
    // Escolher a próxima não mexe em quem está com a tarefa agora, nem notifica.
    const d = decideWorkflowAction(t, cfg, 'setStageAssignee', { stageId: 's2', assigneeId: 'duda' }, actor('gil'), ctx);
    if (d.ok === false) throw new Error(d.message);
    expect(d.taskPatch.assigneeId).toBeUndefined();
    expect(d.taskPatch.workflow!.stageAssignees).toEqual({ s1: 'duda', s2: 'duda' });
    expect(d.notifications).toEqual([]);
    expect(run({ ...t, ...d.taskPatch }, 'completeStage', 'duda', {}, cfg).assigneeId).toBe('duda');
    // Sem escolha, a próxima etapa começa com o titular.
    t = run(t, 'completeStage', 'duda', {}, cfg);
    expect(t.assigneeId).toBe('caio');
    expect(refuse(t, 'setStageAssignee', 'gil', { stageId: 's1', assigneeId: 'bia' }, cfg).message).toContain('já passou');
    // Ajuste volta para quem foi escolhido na etapa, não para o titular.
    t = run(t, 'requestAdjustment', 'caio', { targetStageId: 's1', note: 'x' }, cfg);
    expect(t.assigneeId).toBe('duda');
    expect(begin().assigneeId).toBe('bia');
  });

  test('confirmar o titular registra a escolha sem notificar; repetir é recusado', () => {
    const payload = { stageId: 's1', assigneeId: 'bia' };
    const d = decideWorkflowAction(begin(), cfg, 'setStageAssignee', payload, actor('edu'), ctx);
    if (d.ok === false) throw new Error(d.message);
    expect(d.notifications).toEqual([]);
    expect(d.taskPatch.workflow!.stageAssignees).toEqual({ s1: 'bia' });
    expect(refuse({ ...begin(), ...d.taskPatch }, 'setStageAssignee', 'edu', payload, cfg).code).toBe('conflict');
  });

  test('escolhem: criador, responsável atual, pessoas da etapa e gestores; os demais não', () => {
    for (const who of ['edu', 'bia', 'duda', 'gil', 'admin', 'owner']) {
      expect(run(begin(), 'setStageAssignee', who, { stageId: 's1', assigneeId: 'duda' }, cfg).assigneeId).toBe('duda');
    }
    for (const who of ['ana', 'caio', 'vera']) {
      expect(refuse(begin(), 'setStageAssignee', who, { stageId: 's1', assigneeId: 'duda' }, cfg).code).toBe('forbidden');
    }
  });

  test('recusa quem não é da etapa, etapa com uma pessoa e tarefa concluída', () => {
    refuse(begin(), 'setStageAssignee', 'gil', { stageId: 's1', assigneeId: 'ana' }, cfg);
    const last = run(begin(), 'setStage', 'gil', { stageId: 's3' }, cfg);
    refuse(last, 'setStageAssignee', 'gil', { stageId: 's3', assigneeId: 'ana' }, cfg);
    const done = run(begin(), 'forceComplete', 'gil', {}, cfg);
    refuse(done, 'setStageAssignee', 'gil', { stageId: 's1', assigneeId: 'duda' }, cfg);
  });

  test('trocar de fluxo descarta as escolhas', () => {
    const t = run(begin(), 'setStageAssignee', 'edu', { stageId: 's1', assigneeId: 'duda' }, cfg);
    expect(run(t, 'switchWorkflow', 'gil', { workflowId: 'wf2' }, { ...cfg, id: 'wf2' }).workflow!.stageAssignees).toEqual({});
  });

  test('mudar o titular respeita a escolha; se a pessoa sai do papel, a tarefa vai para o titular', () => {
    const withRole = (memberIds: string[]) => ({ ...cfg, roles: cfg.roles.map((r) => (r.id === 'r_des' ? { ...r, memberIds } : r)) });
    const t = run(begin(), 'setStageAssignee', 'edu', { stageId: 's1', assigneeId: 'duda' }, cfg);
    expect(planHolderTransfers(cfg, withRole(['ana', 'bia', 'duda']), [t])).toEqual([]);
    expect(planHolderTransfers(cfg, withRole(['bia']), [t])).toEqual([{ taskId: 't1', roleId: 'r_des', fromUid: 'duda', toUid: 'bia' }]);
    expect(stageHolder(withRole(['bia']), 's1', t.workflow!.stageAssignees)).toBe('bia');
  });
});

describe('coluna do Kanban por etapa (D5)', () => {
  const statuses = [
    { id: 'c1', name: 'A fazer' },
    { id: 'c2', name: 'Em andamento' },
    { id: 'c3', name: 'Em revisão' },
    { id: 'c4', name: 'Concluído', isDone: true },
  ];
  const [s1, s2, s3] = config().stages;
  const mapped = config({ stages: [{ ...s1, statusId: 'c2' }, { ...s2, statusId: 'c3' }, s3] });
  const decide = (t: Task, action: WorkflowActionName, who: string, payload: WorkflowActionPayload = {}, cfg = mapped, list: typeof statuses = statuses) => {
    const d = decideWorkflowAction(t, cfg, action, payload, actor(who), { ...ctx, statuses: list });
    if (d.ok === false) throw new Error(d.message);
    return { t: { ...t, ...d.taskPatch } as Task, log: d.log, patch: d.taskPatch };
  };
  const start = (cfg = mapped) => decide(task({ status: 'A fazer' }), 'start', 'edu', {}, cfg).t;

  test('o card acompanha as etapas, fica parado na etapa sem coluna e conclui no fim', () => {
    let t = start();
    expect(t.status).toBe('Em andamento');
    const review = decide(t, 'completeStage', 'bia');
    expect(review.t.status).toBe('Em revisão');
    expect(review.log.details).toContain('Card movido de "Em andamento" para "Em revisão"');
    expect(review.log.meta).toMatchObject({ fromStatus: 'Em andamento', toStatus: 'Em revisão' });
    const last = decide(review.t, 'completeStage', 'caio');
    expect(last.patch.status).toBeUndefined();
    t = decide(last.t, 'completeStage', 'ana').t;
    expect(t.status).toBe('Concluído');
    expect(t.completedById).toBe('ana');
  });

  test('pedir ajuste leva o card de volta; ajuste feito avança', () => {
    const review = decide(start(), 'completeStage', 'bia').t;
    const adj = decide(review, 'requestAdjustment', 'caio', { targetStageId: 's1', note: 'Trocar a foto' }).t;
    expect(adj.status).toBe('Em andamento');
    expect(decide(adj, 'completeAdjustment', 'bia').t.status).toBe('Em revisão');
  });

  test('arrastar o card não muda a etapa, e a próxima etapa volta a posicioná-lo', () => {
    const dragged = decide(start(), 'changeStatus', 'bia', { status: 'A fazer' }).t;
    expect(dragged.status).toBe('A fazer');
    expect(dragged.workflow!.stageId).toBe('s1');
    expect(decide(dragged, 'completeStage', 'bia').t.status).toBe('Em revisão');
  });

  test('reabrir mantém a coluna escolhida por quem reabriu', () => {
    const cfg = config({ stages: [s1, s2, { ...s3, statusId: 'c3' }] });
    let t = start(cfg);
    for (const who of ['bia', 'caio', 'ana']) t = decide(t, 'completeStage', who, {}, cfg).t;
    expect(decide(t, 'changeStatus', 'caio', { status: 'A fazer' }, cfg).t.status).toBe('A fazer');
  });

  test('coluna renomeada é seguida; excluída ou virada conclusão não move o card', () => {
    const t = start();
    const after = (list: typeof statuses) => decide(t, 'completeStage', 'bia', {}, mapped, list).t.status;
    expect(after(statuses.map((s) => (s.id === 'c3' ? { ...s, name: 'Conferência' } : s)))).toBe('Conferência');
    expect(after(statuses.filter((s) => s.id !== 'c3'))).toBe('Em andamento');
    expect(after(statuses.map((s) => (s.id === 'c3' ? { ...s, isDone: true } : s)))).toBe('Em andamento');
  });

  test('normalizeStages descarta coluna inexistente ou de conclusão', () => {
    const out = normalizeStages([{ ...s1, statusId: 'c2' }, { ...s2, statusId: 'sumiu' }, { ...s3, statusId: 'c4' }], statuses);
    expect(out).toEqual([{ ...s1, statusId: 'c2' }, s2, s3]);
  });
});

describe('configuração por projeto (D7) e troca de titular (D1)', () => {
  const writers = new Set(['ana', 'bia', 'caio', 'duda', 'gil']);

  test('aceita fluxos de tamanhos diferentes', () => {
    const one = { name: 'Rápido', enabled: true, roles: [{ id: 'r', name: 'Único', memberIds: ['ana'] }], stages: [{ id: 's', name: 'Fazer', roleId: 'r' }] };
    expect(validateWorkflowConfig(one, { writerIds: writers, hasDoneStatus: true })).toEqual([]);
    expect(validateWorkflowConfig(config(), { writerIds: writers, hasDoneStatus: true })).toEqual([]);
  });

  test('recusa configurações inválidas', () => {
    const errs = (input: any, extra: any = {}) => validateWorkflowConfig(input, { writerIds: writers, hasDoneStatus: true, ...extra });
    expect(errs({ ...config(), stages: [] })).not.toEqual([]);
    expect(errs({ ...config(), name: ' ' })[0]).toContain('nome');
    expect(errs({ ...config(), stages: [{ id: 's1', name: 'X', roleId: 'nope' }] })).not.toEqual([]);
    expect(errs({ ...config(), roles: [{ id: 'r_des', name: 'D', memberIds: ['vera'] }, ...config().roles.slice(1)] })).not.toEqual([]);
    expect(errs(config(), { hasDoneStatus: false })).not.toEqual([]);
    expect(errs({ ...config(), stages: config().stages.slice(1) }, { openTaskStageIds: new Map([['s1', 2]]) })[0]).toContain('2 tarefa');
  });

  test('reordenar o papel transfere só as tarefas abertas que estavam com o titular anterior', () => {
    const prev = config();
    const next = config({ roles: [{ id: 'r_des', name: 'Design', memberIds: ['duda', 'bia'] }, ...prev.roles.slice(1)] });
    const wf = (stageId: string, state: any, workflowId = 'wf1') => ({ workflowId, stageId, state, revision: 1, configVersion: 3, stageEnteredAt: '', participantIds: [], adjustment: null });
    const tasks = [
      { id: 'a', assigneeId: 'bia', workflow: wf('s1', 'in_progress') }, // transfere
      { id: 'b', assigneeId: 'bia', workflow: wf('s1', 'adjustment') }, // transfere
      { id: 'c', assigneeId: 'gil', workflow: wf('s1', 'in_progress') }, // reatribuída manualmente: fica
      { id: 'd', assigneeId: 'bia', workflow: wf('s1', 'awaiting_review') }, // aguardando conferência: fica
      { id: 'e', assigneeId: 'caio', workflow: wf('s2', 'in_progress') }, // outro papel: fica
      { id: 'f', assigneeId: 'bia', workflow: wf('s1', 'done') }, // concluída: fica
      { id: 'g', assigneeId: 'bia', workflow: wf('s1', 'in_progress', 'wf2') }, // outro fluxo do projeto: fica
    ];
    expect(planHolderTransfers(prev, next, tasks).map((t) => t.taskId)).toEqual(['a', 'b']);
    expect(planHolderTransfers(prev, next, tasks)[0]).toMatchObject({ fromUid: 'bia', toUid: 'duda' });
    expect(openTasksByStage(tasks, 'wf1').get('s1')).toBe(4);
    expect(openTasksByStage(tasks, 'wf2').get('s1')).toBe(1);
  });
});

describe('vários fluxos por projeto', () => {
  // Fluxo "Campanha": mesmas pessoas, papéis em outra ordem (Duda é titular do Design).
  const campanha = () =>
    config({
      id: 'wf2',
      name: 'Campanha',
      roles: [
        { id: 'r_des', name: 'Design', memberIds: ['duda', 'bia'] },
        { id: 'r_apr', name: 'Aprovação', memberIds: ['caio'] },
      ],
      stages: [
        { id: 'c1', name: 'Conceito', roleId: 'r_des' },
        { id: 'c2', name: 'Aprovação', roleId: 'r_apr' },
      ],
    });

  test('a tarefa segue o fluxo escolhido, com os titulares dele', () => {
    const t = run(task(), 'start', 'edu', { workflowId: 'wf2' }, campanha());
    expect(t.workflow).toMatchObject({ workflowId: 'wf2', stageId: 'c1' });
    expect(t.assigneeId).toBe('duda');
  });

  test('gerente troca o fluxo (recomeça na etapa 1) ou tira a tarefa do fluxo', () => {
    let t = run(started(), 'completeStage', 'bia');
    refuse(t, 'switchWorkflow', 'bia', { workflowId: 'wf2' }, campanha());
    t = run(t, 'switchWorkflow', 'gil', { workflowId: 'wf2' }, campanha());
    expect(t.workflow).toMatchObject({ workflowId: 'wf2', stageId: 'c1', state: 'in_progress', participantIds: ['duda'] });
    expect(t.assigneeId).toBe('duda');
    refuse(t, 'switchWorkflow', 'gil', { workflowId: 'wf2' }, campanha());
    t = run(t, 'switchWorkflow', 'gil', { workflowId: null }, null as any);
    expect(t.workflow).toBeNull();
  });

  test('progresso acompanha as etapas', () => {
    let t = started();
    expect(t.progress).toBe(0);
    t = run(t, 'completeStage', 'bia');
    expect(t.progress).toBe(33);
    t = run(t, 'completeStage', 'caio');
    expect(t.progress).toBe(67);
    t = run(t, 'completeStage', 'ana');
    expect(t.progress).toBe(100);
    expect(workflowProgress(config(), 's2', 'adjustment')).toBe(33);
  });
});
