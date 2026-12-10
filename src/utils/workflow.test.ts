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

describe('ajustes (D2, D4 e conferência)', () => {
  const atReview = () => run(started(), 'completeStage', 'bia'); // s2, Caio
  const atFinal = () => run(atReview(), 'completeStage', 'caio'); // s3, Ana

  test('ajuste volta direto para a etapa de quem pediu, aguardando a conferência dele', () => {
    let t = run(atFinal(), 'requestAdjustment', 'ana', { targetStageId: 's1', note: 'Trocar a foto' });
    expect(t.workflow).toMatchObject({ stageId: 's1', state: 'adjustment' });
    expect(t.workflow!.adjustment).toMatchObject({ round: 1, requestedById: 'ana', fromStageId: 's3', requesterCanAdvance: true });
    expect(t.assigneeId).toBe('bia');

    t = run(t, 'completeAdjustment', 'bia');
    // Pula a Revisão (Caio): volta direto para a Aprovação final, com a Ana.
    expect(t.workflow).toMatchObject({ stageId: 's3', state: 'awaiting_review' });
    expect(t.assigneeId).toBe('ana');
  });

  test('aprovar o ajuste na última etapa conclui a tarefa (D4)', () => {
    let t = run(atFinal(), 'requestAdjustment', 'ana', { targetStageId: 's1', note: 'Trocar a foto' });
    t = run(t, 'completeAdjustment', 'bia');
    t = run(t, 'approveAdjustment', 'ana');
    expect(t.status).toBe('Concluído');
    expect(t.workflow!.state).toBe('done');
    expect(t.completedById).toBe('ana');
  });

  test('aprovar ajuste numa etapa intermediária avança para a próxima', () => {
    let t = run(atReview(), 'requestAdjustment', 'caio', { targetStageId: 's1', note: 'Cor errada' });
    t = run(t, 'completeAdjustment', 'bia');
    t = run(t, 'approveAdjustment', 'caio');
    expect(t.workflow).toMatchObject({ stageId: 's3', state: 'in_progress', adjustment: null });
    expect(t.assigneeId).toBe('ana');
  });

  test('reprovar abre nova rodada e mantém quem pediu como conferente', () => {
    let t = run(atFinal(), 'requestAdjustment', 'ana', { targetStageId: 's1', note: 'Foto' });
    t = run(t, 'completeAdjustment', 'bia');
    t = run(t, 'rejectAdjustment', 'ana', { note: 'Ainda escura', targetStageId: 's2' });
    expect(t.workflow).toMatchObject({ stageId: 's2', state: 'adjustment' });
    expect(t.workflow!.adjustment).toMatchObject({ round: 2, requestedById: 'ana', fromStageId: 's3', note: 'Ainda escura' });
    t = run(t, 'completeAdjustment', 'caio');
    expect(t.assigneeId).toBe('ana');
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

  test('gerente, Admin e Owner aprovam ou reprovam no lugar de quem pediu; outro membro não', () => {
    const pending = () => run(run(atFinal(), 'requestAdjustment', 'ana', { targetStageId: 's1', note: 'x' }), 'completeAdjustment', 'bia');
    for (const who of ['gil', 'admin', 'owner']) {
      expect(run(pending(), 'approveAdjustment', who).workflow!.state).toBe('done');
      expect(run(pending(), 'rejectAdjustment', who, { note: 'y' }).workflow!.state).toBe('adjustment');
    }
    refuse(pending(), 'approveAdjustment', 'caio');
    refuse(pending(), 'rejectAdjustment', 'bia', { note: 'y' });
  });

  test('participante que não respondia pela etapa: aprovar devolve a tarefa ao responsável dela', () => {
    let t = run(atFinal(), 'requestAdjustment', 'bia', { targetStageId: 's2', note: 'Texto' });
    expect(t.workflow!.adjustment!.requesterCanAdvance).toBe(false);
    t = run(t, 'completeAdjustment', 'caio');
    expect(t.assigneeId).toBe('bia');
    t = run(t, 'approveAdjustment', 'bia');
    // Não conclui sem a Ana: volta para a Aprovação final com ela.
    expect(t.status).toBe('Em andamento');
    expect(t.workflow).toMatchObject({ stageId: 's3', state: 'in_progress', adjustment: null });
    expect(t.assigneeId).toBe('ana');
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
