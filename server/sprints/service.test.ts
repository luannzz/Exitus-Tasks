/**
 * Serviço das sprints (P-006) com Firestore em memória.
 * `bun test server/sprints/service.test.ts`
 */
import { describe, test, expect, beforeEach } from 'bun:test';
import type { Firestore } from 'firebase-admin/firestore';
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

// ---------------------------------------------------------------------------
// Firestore fake (get/set/update/delete/where/batch/runTransaction)
// ---------------------------------------------------------------------------

class FakeDocRef {
  constructor(readonly store: Map<string, any>, readonly id: string) {}
  async get() {
    const data = this.store.get(this.id);
    return { exists: data !== undefined, id: this.id, ref: this, data: () => (data === undefined ? undefined : structuredClone(data)) };
  }
  async set(data: any) {
    this.store.set(this.id, structuredClone(data));
  }
  async delete() {
    this.store.delete(this.id);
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
  async get() {
    const docs = [...this.store.entries()]
      .filter(([, d]) => this.filters.every(([f, v]) => (d?.[f] ?? null) === v))
      .map(([id, d]) => ({ id, ref: new FakeDocRef(this.store, id), data: () => structuredClone(d) }));
    return { empty: docs.length === 0, size: docs.length, docs };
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
        for (const op of ops) await op();
      },
    };
  }
  // Escritas só no fim, como numa transação real: se algo falhar, nada é gravado.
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
  get(name: string, id: string) {
    return this.collection(name).store.get(id);
  }
  docs(name: string) {
    return [...this.collection(name).store.values()];
  }
}

// ---------------------------------------------------------------------------
// Fixtures: Olga é Owner (pelo workspace), Ana e Bia são Member, Vera é Viewer.
// ---------------------------------------------------------------------------

const WS = 'ws_1';
let fake: FakeFirestore;
let fs: Firestore;

const member = (uid: string, role: string, name: string) =>
  fake.collection('workspaceMembers').doc(`${WS}_${uid}`).set({ workspaceId: WS, userId: uid, role, displayName: name });

async function newTask(id: string, over: any = {}) {
  await fake.collection('tasks').doc(id).set({
    id, workspaceId: WS, projectId: 'mkt', title: `Tarefa ${id}`, description: 'Descrição original', creatorId: 'ana',
    assigneeId: 'bia', collaboratorIds: [], status: 'A fazer', priority: 'Alta', dueDate: '2026-12-10',
    createdAt: '2026-12-01', tags: [], subtasksCount: 0, completedSubtasksCount: 0, progress: 0, ...over,
  });
}

const input = (over: any = {}) => ({
  name: 'Sprint 50',
  description: 'Lançamento',
  startDate: '2026-12-07',
  endDate: '2026-12-11',
  participantIds: ['bia'],
  projectIds: ['mkt'],
  ...over,
});
const NOW = '2026-12-08T12:00:00.000Z';
const create = (uid = 'ana', over: any = {}) => createSprint(fs, { workspaceId: WS, data: input(over), actor: { uid }, now: NOW });

async function expectError(p: Promise<unknown>, status: number) {
  try {
    await p;
  } catch (e) {
    expect(e).toBeInstanceOf(SprintError);
    expect((e as SprintError).status).toBe(status);
    return e as SprintError;
  }
  throw new Error(`esperava erro ${status}`);
}

beforeEach(async () => {
  fake = new FakeFirestore();
  fs = fake as unknown as Firestore;
  await fake.collection('workspaces').doc(WS).set({ id: WS, ownerId: 'olga', name: 'WS' });
  await member('ana', 'Member', 'Ana');
  await member('bia', 'Member', 'Bia');
  await member('vera', 'Viewer', 'Vera');
  await member('adm', 'Admin', 'Adm');
  for (const [id, name] of [['mkt', 'Marketing'], ['com', 'Comercial']]) {
    await fake.collection('projects').doc(id).set({ id, workspaceId: WS, name });
    await fake.collection('statuses').doc(`${id}_todo`).set({ workspaceId: WS, projectId: id, name: 'A fazer', order: 0, isDefault: true });
    await fake.collection('statuses').doc(`${id}_done`).set({ workspaceId: WS, projectId: id, name: 'Concluído', order: 1, isDone: true });
  }
  await newTask('t1');
  await newTask('t2', { projectId: 'com' });
  await newTask('t3', { status: 'Concluído' });
});

describe('criar e editar', () => {
  test('membro cria; criador e nome vêm do servidor, não do cliente', async () => {
    const sp = await create('ana', { creatorId: 'intruso' });
    expect(sp).toMatchObject({ creatorId: 'ana', creatorName: 'Ana', workspaceId: WS, closedAt: null });
    expect(fake.get('sprints', sp.id)).toMatchObject({ name: 'Sprint 50', projectIds: ['mkt'] });
  });

  test('Viewer e quem não é do workspace não criam; dados inválidos dão 400', async () => {
    await expectError(create('vera'), 403);
    await expectError(create('estranho'), 403);
    const err = await expectError(create('ana', { projectIds: [] }), 400);
    expect(err.details?.length).toBeGreaterThan(0);
  });

  test('só criador, Admin e Owner editam', async () => {
    const sp = await create();
    await expectError(updateSprint(fs, { sprintId: sp.id, data: input({ name: 'X' }), actor: { uid: 'bia' } }), 403);
    expect((await updateSprint(fs, { sprintId: sp.id, data: input({ name: 'Nova' }), actor: { uid: 'adm' } })).name).toBe('Nova');
    expect((await updateSprint(fs, { sprintId: sp.id, data: input({ name: 'Dona' }), actor: { uid: 'olga' } })).name).toBe('Dona');
  });

  test('não tira um projeto que ainda tem demandas na sprint', async () => {
    const sp = await create('ana', { projectIds: ['mkt', 'com'] });
    await linkTasks(fs, { sprintId: sp.id, taskIds: ['t2'], actor: { uid: 'ana' } });
    await expectError(updateSprint(fs, { sprintId: sp.id, data: input({ projectIds: ['mkt'] }), actor: { uid: 'ana' } }), 409);
  });
});

describe('demandas: vincular, remover, excluir a sprint', () => {
  test('vincular tarefas existentes grava só o sprintId e registra no histórico', async () => {
    const sp = await create();
    const before = fake.get('tasks', 't1');
    const res = await linkTasks(fs, { sprintId: sp.id, taskIds: ['t1', 't2'], actor: { uid: 'ana' }, now: NOW });
    expect(res.linked).toEqual(['t1', 't2']);
    expect(fake.get('tasks', 't1')).toEqual({ ...before, sprintId: sp.id });
    // Projeto Comercial entrou nos projetos envolvidos (S6).
    expect(fake.get('sprints', sp.id).projectIds).toEqual(['mkt', 'com']);
    expect(fake.docs('activityLogs').filter((l) => l.action === 'Adicionou à sprint')).toHaveLength(2);
  });

  test('participante e outro membro não vinculam; tarefa em outra sprint é conflito', async () => {
    const sp = await create();
    await expectError(linkTasks(fs, { sprintId: sp.id, taskIds: ['t1'], actor: { uid: 'bia' } }), 403);
    const other = await create('ana', { name: 'Sprint 49' });
    await linkTasks(fs, { sprintId: other.id, taskIds: ['t1'], actor: { uid: 'ana' } });
    const err = await expectError(linkTasks(fs, { sprintId: sp.id, taskIds: ['t1'], actor: { uid: 'ana' } }), 409);
    expect(err.message).toContain('Sprint 49');
    // Nada mudou: a tarefa continua só na outra sprint.
    expect(fake.get('tasks', 't1').sprintId).toBe(other.id);
  });

  test('vínculo é tudo ou nada: uma tarefa inexistente cancela a operação', async () => {
    const sp = await create();
    await expectError(linkTasks(fs, { sprintId: sp.id, taskIds: ['t1', 'nao_existe'], actor: { uid: 'ana' } }), 404);
    expect(fake.get('tasks', 't1').sprintId).toBeUndefined();
  });

  test('remover da sprint mantém a tarefa e todos os dados dela', async () => {
    const sp = await create();
    await linkTasks(fs, { sprintId: sp.id, taskIds: ['t1'], actor: { uid: 'ana' } });
    const linked = fake.get('tasks', 't1');
    await unlinkTask(fs, { sprintId: sp.id, taskId: 't1', actor: { uid: 'ana' } });
    expect(fake.get('tasks', 't1')).toEqual({ ...linked, sprintId: null });
    await expectError(unlinkTask(fs, { sprintId: sp.id, taskId: 't1', actor: { uid: 'ana' } }), 409);
  });

  test('excluir a sprint limpa os vínculos e não apaga tarefas', async () => {
    const sp = await create();
    await linkTasks(fs, { sprintId: sp.id, taskIds: ['t1', 't3'], actor: { uid: 'ana' } });
    await expectError(deleteSprint(fs, { sprintId: sp.id, actor: { uid: 'bia' } }), 403);
    expect((await deleteSprint(fs, { sprintId: sp.id, actor: { uid: 'adm' } })).unlinked).toBe(2);
    expect(fake.get('sprints', sp.id)).toBeUndefined();
    expect(fake.get('tasks', 't1')).toMatchObject({ title: 'Tarefa t1', sprintId: null });
    expect(fake.get('tasks', 't3')).toMatchObject({ status: 'Concluído', sprintId: null });
  });
});

describe('encerrar e transferir', () => {
  test('transferir individualmente preserva a tarefa (mesmo id e dados)', async () => {
    const a = await create();
    const b = await create('ana', { name: 'Sprint 51', startDate: '2026-12-14', endDate: '2026-12-18' });
    await linkTasks(fs, { sprintId: a.id, taskIds: ['t1'], actor: { uid: 'ana' } });
    const before = fake.get('tasks', 't1');
    await transferTasks(fs, { fromSprintId: a.id, toSprintId: b.id, taskIds: ['t1'], actor: { uid: 'ana' } });
    expect(fake.get('tasks', 't1')).toEqual({ ...before, sprintId: b.id });
    expect(fake.docs('activityLogs').some((l) => l.action === 'Transferiu de sprint' && l.taskId === 't1')).toBe(true);
  });

  test('tarefa concluída não é transferida; destino encerrado é recusado', async () => {
    const a = await create();
    const b = await create('ana', { name: 'Sprint 51' });
    await linkTasks(fs, { sprintId: a.id, taskIds: ['t1', 't3'], actor: { uid: 'ana' } });
    await expectError(transferTasks(fs, { fromSprintId: a.id, toSprintId: b.id, taskIds: ['t3'], actor: { uid: 'ana' } }), 400);
    await closeSprint(fs, { sprintId: b.id, actor: { uid: 'ana' } });
    await expectError(transferTasks(fs, { fromSprintId: a.id, toSprintId: b.id, taskIds: ['t1'], actor: { uid: 'ana' } }), 409);
  });

  test('encerrar transfere as pendências escolhidas e mantém as concluídas na sprint', async () => {
    const a = await create();
    const b = await create('ana', { name: 'Sprint 51' });
    await linkTasks(fs, { sprintId: a.id, taskIds: ['t1', 't2', 't3'], actor: { uid: 'ana' } });
    const res = await closeSprint(fs, { sprintId: a.id, actor: { uid: 'ana' }, transferToSprintId: b.id, taskIds: ['t1'], now: NOW });
    expect(res.transferred).toEqual(['t1']);
    expect(fake.get('sprints', a.id)).toMatchObject({ closedAt: NOW, closedById: 'ana', closedByName: 'Ana' });
    expect(fake.get('tasks', 't1').sprintId).toBe(b.id);
    expect(fake.get('tasks', 't2').sprintId).toBe(a.id); // pendência não escolhida fica
    expect(fake.get('tasks', 't3').sprintId).toBe(a.id); // concluída fica registrada
    // Sprint encerrada não recebe demandas; reabrir libera de novo.
    await expectError(linkTasks(fs, { sprintId: a.id, taskIds: ['t1'], actor: { uid: 'ana' } }), 409);
    await expectError(closeSprint(fs, { sprintId: a.id, actor: { uid: 'ana' } }), 409);
    await reopenSprint(fs, { sprintId: a.id, actor: { uid: 'ana' } });
    expect(fake.get('sprints', a.id).closedAt).toBeNull();
  });

  test('encerrar com transferência inválida não encerra nada', async () => {
    const a = await create();
    const b = await create('ana', { name: 'Sprint 51' });
    await linkTasks(fs, { sprintId: a.id, taskIds: ['t3'], actor: { uid: 'ana' } });
    await expectError(closeSprint(fs, { sprintId: a.id, actor: { uid: 'ana' }, transferToSprintId: b.id, taskIds: ['t3'] }), 400);
    expect(fake.get('sprints', a.id).closedAt).toBeNull();
  });
});
