/**
 * Serviço do fluxo de etapas (P-002) com Firestore em memória.
 * `bun test server/workflow/service.test.ts`
 */
import { describe, test, expect, beforeEach } from 'bun:test';
import type { Firestore } from 'firebase-admin/firestore';
import { WorkflowError, runWorkflowAction, saveProjectWorkflow, startWorkflowIfActive } from './service';

// ---------------------------------------------------------------------------
// Firestore fake (get/set/update/where/batch/runTransaction)
// ---------------------------------------------------------------------------

class FakeDocRef {
  constructor(readonly store: Map<string, any>, readonly id: string) {}
  async get() {
    const data = this.store.get(this.id);
    return { exists: data !== undefined, id: this.id, data: () => (data === undefined ? undefined : structuredClone(data)) };
  }
  async set(data: any) {
    this.store.set(this.id, structuredClone(data));
  }
  async update(partial: any) {
    const existing = this.store.get(this.id);
    if (existing === undefined) throw new Error(`update: "${this.id}" não existe`);
    this.store.set(this.id, { ...existing, ...structuredClone(partial) });
  }
}
class FakeQuery {
  constructor(readonly store: Map<string, any>, readonly filters: [string, any][] = []) {}
  where(field: string, _op: string, value: any) {
    return new FakeQuery(this.store, [...this.filters, [field, value]]);
  }
  limit() {
    return this;
  }
  async get() {
    const docs = [...this.store.entries()]
      .filter(([, d]) => this.filters.every(([f, v]) => d?.[f] === v))
      .map(([id, d]) => ({ id, data: () => structuredClone(d) }));
    return { empty: docs.length === 0, docs };
  }
}
class FakeCollection extends FakeQuery {
  constructor() {
    super(new Map());
  }
  doc(id: string) {
    return new FakeDocRef(this.store, id);
  }
}
class FakeFirestore {
  readonly cols = new Map<string, FakeCollection>();
  commits = 0;
  collection(name: string) {
    if (!this.cols.has(name)) this.cols.set(name, new FakeCollection());
    return this.cols.get(name)!;
  }
  batch() {
    const ops: (() => Promise<void>)[] = [];
    return {
      set: (ref: FakeDocRef, d: any) => ops.push(() => ref.set(d)),
      update: (ref: FakeDocRef, d: any) => ops.push(() => ref.update(d)),
      commit: async () => {
        this.commits++;
        for (const op of ops) await op();
      },
    };
  }
  async runTransaction<T>(fn: (tx: any) => Promise<T>): Promise<T> {
    const ops: (() => Promise<void>)[] = [];
    const result = await fn({
      get: (ref: FakeDocRef) => ref.get(),
      set: (ref: FakeDocRef, d: any) => ops.push(() => ref.set(d)),
      update: (ref: FakeDocRef, d: any) => ops.push(() => ref.update(d)),
    });
    for (const op of ops) await op();
    return result;
  }
  docs(name: string) {
    return [...this.collection(name).store.values()];
  }
  get(name: string, id: string) {
    return this.collection(name).store.get(id);
  }
}

// ---------------------------------------------------------------------------
// Fixtures: Owner sem documento de membro; Gil é gerente (leadId) do projeto.
// ---------------------------------------------------------------------------

const WS = 'ws_1';
const P = 'proj_1';
let fake: FakeFirestore;
let fs: Firestore;

const member = (uid: string, role: string, name: string) =>
  fake.collection('workspaceMembers').doc(`${WS}_${uid}`).set({ workspaceId: WS, userId: uid, role, displayName: name });

const STAGES = [
  { id: 's1', name: 'Criação', roleId: 'r_des' },
  { id: 's2', name: 'Revisão', roleId: 'r_rev' },
  { id: 's3', name: 'Aprovação final', roleId: 'r_apr' },
];
const ROLES = [
  { id: 'r_des', name: 'Design', memberIds: ['bia', 'duda'] },
  { id: 'r_rev', name: 'Revisão', memberIds: ['caio'] },
  { id: 'r_apr', name: 'Aprovação', memberIds: ['ana'] },
];

async function saveConfig(over: any = {}, uid = 'gil') {
  return saveProjectWorkflow(fs, { projectId: P, enabled: true, stages: STAGES, roles: ROLES, actor: { uid }, ...over });
}

async function newTask(id = 't1', over: any = {}) {
  await fake.collection('tasks').doc(id).set({
    id, workspaceId: WS, projectId: P, title: 'Post', description: '', creatorId: 'bia', collaboratorIds: [],
    status: 'A fazer', priority: 'Média', createdAt: '2026-12-01', tags: [], subtasksCount: 0, completedSubtasksCount: 0, progress: 0,
    ...over,
  });
}

const act = (taskId: string, action: string, uid: string, payload: any = {}, expectedRevision?: number) =>
  runWorkflowAction(fs, { taskId, action, payload, expectedRevision, actor: { uid } });

async function expectError(p: Promise<unknown>, status: number) {
  try {
    await p;
  } catch (e) {
    expect(e).toBeInstanceOf(WorkflowError);
    expect((e as WorkflowError).status).toBe(status);
    return e as WorkflowError;
  }
  throw new Error(`esperava erro ${status}`);
}

beforeEach(async () => {
  fake = new FakeFirestore();
  fs = fake as unknown as Firestore;
  await fake.collection('workspaces').doc(WS).set({ id: WS, ownerId: 'olga' });
  await fake.collection('users').doc('olga').set({ displayName: 'Olga' });
  await member('ana', 'Member', 'Ana');
  await member('bia', 'Member', 'Bia');
  await member('caio', 'Member', 'Caio');
  await member('duda', 'Member', 'Duda');
  await member('gil', 'Member', 'Gil');
  await member('adm', 'Admin', 'Adm');
  await member('vera', 'Viewer', 'Vera');
  await fake.collection('projects').doc(P).set({ id: P, workspaceId: WS, name: 'Marketing', leadId: 'gil' });
  await fake.collection('statuses').doc('st1').set({ id: 'st1', workspaceId: WS, projectId: P, name: 'A fazer', order: 0, isDefault: true });
  await fake.collection('statuses').doc('st2').set({ id: 'st2', workspaceId: WS, projectId: P, name: 'Em andamento', order: 1 });
  await fake.collection('statuses').doc('st3').set({ id: 'st3', workspaceId: WS, projectId: P, name: 'Concluído', order: 2, isDone: true });
});

// ---------------------------------------------------------------------------

describe('configuração do fluxo', () => {
  test('gerente, Admin e Owner (mesmo sem documento de membro) salvam; Member e Viewer não', async () => {
    expect((await saveConfig({}, 'gil')).config.version).toBe(1);
    expect((await saveConfig({}, 'adm')).config.version).toBe(2);
    expect((await saveConfig({}, 'olga')).config.version).toBe(3);
    await expectError(saveConfig({}, 'bia'), 403);
    await expectError(saveConfig({}, 'vera'), 403);
    await expectError(saveConfig({}, 'estranho'), 403);
  });

  test('recusa configuração inválida com a lista de erros', async () => {
    const err = await expectError(saveConfig({ roles: [{ ...ROLES[0], memberIds: ['vera'] }, ...ROLES.slice(1)] }), 400);
    expect(err.details?.length).toBeGreaterThan(0);
  });

  test('reordenar o papel transfere as tarefas abertas do titular anterior e notifica o novo', async () => {
    await saveConfig();
    await newTask('t1');
    await newTask('t2');
    await act('t1', 'start', 'bia');
    await act('t2', 'start', 'bia');
    await act('t2', 'reassign', 'gil', { assigneeId: 'gil' }); // manual: não transfere

    const res = await saveConfig({ roles: [{ ...ROLES[0], memberIds: ['duda', 'bia'] }, ...ROLES.slice(1)] });
    expect(res.transferred).toBe(1);
    expect(fake.get('tasks', 't1').assigneeId).toBe('duda');
    expect(fake.get('tasks', 't1').assigneeName).toBe('Duda');
    expect(fake.get('tasks', 't2').assigneeId).toBe('gil');
    expect(fake.docs('notifications').some((n) => n.userId === 'duda' && n.title.includes('transferidas'))).toBe(true);
    expect(fake.docs('activityLogs').some((l) => l.taskId === 't1' && l.action === 'Fluxo: titular alterado')).toBe(true);
  });

  test('não remove etapa com tarefas em andamento', async () => {
    await saveConfig();
    await newTask('t1');
    await act('t1', 'start', 'bia');
    await expectError(saveConfig({ stages: STAGES.slice(1) }), 400);
  });

  test('desativar o fluxo tira as tarefas do fluxo', async () => {
    await saveConfig();
    await newTask('t1');
    await act('t1', 'start', 'bia');
    const res = await saveConfig({ enabled: false });
    expect(res.removedFromFlow).toBe(1);
    expect(fake.get('tasks', 't1').workflow).toBeNull();
  });

  test('transferências grandes são gravadas em lotes', async () => {
    await saveConfig();
    for (let i = 0; i < 450; i++) {
      await newTask(`t${i}`, {
        assigneeId: 'bia',
        workflow: { stageId: 's1', state: 'in_progress', revision: 1, configVersion: 1, stageEnteredAt: '', participantIds: ['bia'], adjustment: null },
      });
    }
    fake.commits = 0;
    const res = await saveConfig({ roles: [{ ...ROLES[0], memberIds: ['duda'] }, ...ROLES.slice(1)] });
    expect(res.transferred).toBe(450);
    // 1 config + 450 tarefas + 450 registros + 1 notificação = 902 gravações → 3 lotes de até 400.
    expect(fake.commits).toBe(3);
  });
});

describe('ações nas tarefas', () => {
  beforeEach(async () => {
    await saveConfig();
    await newTask('t1');
  });

  test('fluxo completo grava etapa, histórico e notificações e conclui no status isDone', async () => {
    await act('t1', 'start', 'bia');
    await act('t1', 'completeStage', 'bia', {}, 1);
    await act('t1', 'completeStage', 'caio', {}, 2);
    const done = await act('t1', 'completeStage', 'ana', {}, 3);
    expect(done.status).toBe('Concluído');

    const stored = fake.get('tasks', 't1');
    expect(stored.status).toBe('Concluído');
    expect(stored.completedById).toBe('ana');
    expect(stored.workflow.state).toBe('done');
    expect(stored.workflow.revision).toBe(4);

    const logs = fake.docs('activityLogs').filter((l) => l.taskId === 't1');
    expect(logs.map((l) => l.id).sort()).toEqual(['t1_wf_1', 't1_wf_2', 't1_wf_3', 't1_wf_4']);
    expect(logs.every((l) => l.kind === 'workflow')).toBe(true);
    const notifs = fake.docs('notifications');
    expect(notifs.map((n) => n.userId)).toEqual(expect.arrayContaining(['caio', 'ana']));
    expect(notifs.every((n) => n.type === 'workflow' && typeof n.createdBy === 'string')).toBe(true);
  });

  test('revisão desatualizada é recusada com 409 (ação duplicada ou concorrente)', async () => {
    await act('t1', 'start', 'bia');
    await act('t1', 'completeStage', 'bia', {}, 1);
    await expectError(act('t1', 'completeStage', 'bia', {}, 1), 409);
  });

  test('Viewer e quem não é do workspace são recusados com 403', async () => {
    await act('t1', 'start', 'bia');
    await expectError(act('t1', 'completeStage', 'vera'), 403);
    await expectError(act('t1', 'completeStage', 'estranho'), 403);
  });

  test('Owner sem documento de membro age como gerente', async () => {
    await act('t1', 'start', 'bia');
    const t = await act('t1', 'completeStage', 'olga');
    expect(t.workflow!.stageId).toBe('s2');
    const log = fake.get('activityLogs', 't1_wf_2');
    expect(log.userName).toBe('Olga');
    expect(log.meta.capacity).toBe('owner');
  });

  test('ir para a coluna de conclusão pelo Kanban é recusado (400)', async () => {
    await act('t1', 'start', 'bia');
    await expectError(act('t1', 'changeStatus', 'bia', { status: 'Concluído' }), 400);
  });

  test('ação desconhecida e tarefa inexistente', async () => {
    await expectError(act('t1', 'apagarTudo', 'bia'), 400);
    await expectError(act('nao_existe', 'start', 'bia'), 404);
  });

  test('startWorkflowIfActive só inicia em projeto com fluxo ativo', async () => {
    const t = await startWorkflowIfActive(fs, { id: 't1', projectId: P }, { uid: 'bia' });
    expect(t?.workflow?.stageId).toBe('s1');
    await saveConfig({ enabled: false });
    await newTask('t2');
    expect(await startWorkflowIfActive(fs, { id: 't2', projectId: P }, { uid: 'bia' })).toBeNull();
  });
});
