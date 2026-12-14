/**
 * Ferramentas de sprint do MCP (P-006): list_sprints, create_sprint,
 * add_tasks_to_sprint, remove_task_from_sprint e create_task com sprintId;
 * e o responsável pelo nome (assigneeName) em create_task e update_task.
 * `bun test server/mcp/sprintTools.test.ts`
 */
import { describe, test, expect, beforeEach, afterEach } from 'bun:test';
import type { Firestore } from 'firebase-admin/firestore';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createMcpServer } from './server';

// ---------------------------------------------------------------------------
// Firestore fake (get/set/update/delete/where/limit/batch/runTransaction)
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
  constructor(readonly store: Map<string, any>, readonly filters: [string, any][] = [], readonly max = Infinity) {}
  where(field: string, _op: string, value: any) {
    return new FakeQuery(this.store, [...this.filters, [field, value]], this.max);
  }
  limit(n: number) {
    return new FakeQuery(this.store, this.filters, n);
  }
  async get() {
    const docs = [...this.store.entries()]
      .filter(([, d]) => this.filters.every(([f, v]) => (d?.[f] ?? null) === v))
      .slice(0, this.max)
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
// Fixtures: Ana e Bia (Member), Vera (Viewer); projetos Marketing e Comercial.
// ---------------------------------------------------------------------------

const WS = 'ws_sprint_mcp';
let fake: FakeFirestore;
let firestore: Firestore;
let client: Client;

async function connectAs(uid: string) {
  const server = createMcpServer({ uid }, firestore);
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const c = new Client({ name: 'sprint-tools-test', version: '1.0.0' });
  await c.connect(clientTransport);
  return c;
}

async function call(name: string, args: Record<string, any> = {}) {
  const result = await client.callTool({ name, arguments: args });
  const text = (result.content as any[])[0].text as string;
  return { isError: result.isError === true, text, data: result.isError ? undefined : JSON.parse(text) };
}

const sprintArgs = (over: Record<string, any> = {}) => ({
  name: 'Sprint 51',
  description: 'Lançamento de dezembro',
  startDate: '2026-12-14',
  endDate: '2026-12-18',
  projectIds: ['mkt'],
  ...over,
});

async function newTask(id: string, over: any = {}) {
  await fake.collection('tasks').doc(id).set({
    id, workspaceId: WS, projectId: 'mkt', title: `Tarefa ${id}`, description: '', creatorId: 'ana',
    collaboratorIds: [], status: 'A fazer', priority: 'Média', createdAt: '2026-12-01', tags: [],
    subtasksCount: 0, completedSubtasksCount: 0, progress: 0, ...over,
  });
}

beforeEach(async () => {
  fake = new FakeFirestore();
  firestore = fake as unknown as Firestore;
  await fake.collection('workspaces').doc(WS).set({ id: WS, name: 'WS', ownerId: 'olga' });
  const member = (uid: string, role: string, displayName: string, email: string) =>
    fake.collection('workspaceMembers').doc(`${WS}_${uid}`).set({ workspaceId: WS, userId: uid, role, displayName, email });
  await member('ana', 'Member', 'Ana Souza', 'ana@px.com.br');
  await member('bia', 'Member', 'Bia Lima', 'bia@px.com.br');
  await member('vera', 'Viewer', 'Vera Costa', 'vera@px.com.br');
  await fake.collection('projects').doc('mkt').set({ id: 'mkt', workspaceId: WS, name: 'Marketing' });
  await fake.collection('projects').doc('com').set({ id: 'com', workspaceId: WS, name: 'Comercial' });
  await fake.collection('statuses').doc('s1').set({ id: 's1', workspaceId: WS, name: 'A fazer', order: 0, isDefault: true, color: '#000' });
  client = await connectAs('ana');
});

afterEach(async () => {
  await client.close();
});

// ---------------------------------------------------------------------------

describe('create_sprint', () => {
  test('cria a sprint no workspace do usuário, com participantes pelo nome', async () => {
    const { isError, data } = await call('create_sprint', sprintArgs({ participantNames: ['Bia', 'ana@px.com.br'] }));
    expect(isError).toBe(false);
    expect(data.warning).toBeUndefined();
    const stored = fake.get('sprints', data.sprint.id);
    expect(stored.workspaceId).toBe(WS);
    expect(stored.creatorId).toBe('ana');
    expect(stored.participantIds.sort()).toEqual(['ana', 'bia']);
  });

  test('nome desconhecido não impede a criação e volta como aviso', async () => {
    const { data } = await call('create_sprint', sprintArgs({ participantNames: ['Bia Lima', 'Fulano'] }));
    expect(data.sprint.participantIds).toEqual(['bia']);
    expect(data.warning).toContain('Fulano');
  });

  test('ignora acentos e maiúsculas no nome', async () => {
    await fake.collection('workspaceMembers').doc(`${WS}_jo`).set({ workspaceId: WS, userId: 'jo', role: 'Member', displayName: 'João Prado' });
    const { data } = await call('create_sprint', sprintArgs({ participantNames: ['joao prado'] }));
    expect(data.sprint.participantIds).toEqual(['jo']);
  });

  test('Viewer não pode criar sprint', async () => {
    await client.close();
    client = await connectAs('vera');
    const { isError } = await call('create_sprint', sprintArgs());
    expect(isError).toBe(true);
    expect(fake.docs('sprints')).toHaveLength(0);
  });

  test('datas invertidas são recusadas com a mensagem do serviço', async () => {
    const { isError, text } = await call('create_sprint', sprintArgs({ startDate: '2026-12-18', endDate: '2026-12-14' }));
    expect(isError).toBe(true);
    expect(text).toContain('encerramento');
  });

  test('projeto de outro workspace é recusado', async () => {
    await fake.collection('projects').doc('alheio').set({ id: 'alheio', workspaceId: 'outro', name: 'Alheio' });
    const { isError } = await call('create_sprint', sprintArgs({ projectIds: ['alheio'] }));
    expect(isError).toBe(true);
  });
});

describe('create_task com sprintId', () => {
  test('a tarefa criada já entra na sprint', async () => {
    const { data: s } = await call('create_sprint', sprintArgs());
    const { isError, data } = await call('create_task', { projectId: 'mkt', title: 'Post de Natal', sprintId: s.sprint.id });
    expect(isError).toBe(false);
    expect(data.warning).toBeUndefined();
    expect(data.task.sprintId).toBe(s.sprint.id);
    expect(fake.get('tasks', data.task.id).sprintId).toBe(s.sprint.id);
  });

  test('tarefa de outro projeto inclui o projeto na sprint', async () => {
    const { data: s } = await call('create_sprint', sprintArgs());
    await call('create_task', { projectId: 'com', title: 'Proposta', sprintId: s.sprint.id });
    expect(fake.get('sprints', s.sprint.id).projectIds.sort()).toEqual(['com', 'mkt']);
  });

  test('vínculo recusado: a tarefa é criada e o motivo vem em warning', async () => {
    const { data } = await call('create_task', { projectId: 'mkt', title: 'Sem sprint', sprintId: 'sprint_inexistente' });
    expect(data.warning).toContain('não entrou na sprint');
    expect(fake.get('tasks', data.task.id).sprintId).toBeUndefined();
  });
});

describe('add_tasks_to_sprint / remove_task_from_sprint / list_tasks', () => {
  test('vincula, filtra por sprint e remove o vínculo', async () => {
    await newTask('t1');
    await newTask('t2');
    const { data: s } = await call('create_sprint', sprintArgs());
    const sid = s.sprint.id;

    const add = await call('add_tasks_to_sprint', { sprintId: sid, taskIds: ['t1'] });
    expect(add.data.linked).toEqual(['t1']);
    const list = await call('list_tasks', { sprintId: sid });
    expect(list.data.tasks.map((t: any) => t.id)).toEqual(['t1']);

    const rm = await call('remove_task_from_sprint', { sprintId: sid, taskId: 't1' });
    expect(rm.isError).toBe(false);
    expect(fake.get('tasks', 't1').sprintId).toBeNull();
    expect(fake.get('tasks', 't1').title).toBe('Tarefa t1');
  });

  test('tarefa já em outra sprint é recusada', async () => {
    await newTask('t1');
    const { data: a } = await call('create_sprint', sprintArgs({ name: 'A' }));
    const { data: b } = await call('create_sprint', sprintArgs({ name: 'B' }));
    await call('add_tasks_to_sprint', { sprintId: a.sprint.id, taskIds: ['t1'] });
    const { isError, text } = await call('add_tasks_to_sprint', { sprintId: b.sprint.id, taskIds: ['t1'] });
    expect(isError).toBe(true);
    expect(text).toContain('"A"');
    expect(fake.get('tasks', 't1').sprintId).toBe(a.sprint.id);
  });

  test('quem não criou a sprint (e não é Admin) não organiza as demandas', async () => {
    await newTask('t1');
    const { data: s } = await call('create_sprint', sprintArgs());
    await client.close();
    client = await connectAs('bia');
    const { isError } = await call('add_tasks_to_sprint', { sprintId: s.sprint.id, taskIds: ['t1'] });
    expect(isError).toBe(true);
    expect(fake.get('tasks', 't1').sprintId).toBeUndefined();
  });

  test('sprint de outro workspace: acesso negado', async () => {
    await fake.collection('sprints').doc('sx').set({
      id: 'sx', workspaceId: 'outro', name: 'Alheia', description: '', startDate: '2026-12-01', endDate: '2026-12-31',
      creatorId: 'zeca', creatorName: 'Zeca', participantIds: [], projectIds: [], createdAt: '2026-12-01',
    });
    await newTask('t1');
    const { isError } = await call('add_tasks_to_sprint', { sprintId: 'sx', taskIds: ['t1'] });
    expect(isError).toBe(true);
    expect(fake.get('tasks', 't1').sprintId).toBeUndefined();
  });
});

describe('list_sprints', () => {
  test('lista só as do workspace, com fase, nomes dos projetos e contagem', async () => {
    await newTask('t1');
    const { data: s } = await call('create_sprint', sprintArgs({ startDate: '2020-01-01', endDate: '2020-01-10' }));
    await call('create_sprint', sprintArgs({ name: 'Futura', startDate: '2099-01-01', endDate: '2099-01-10', projectIds: ['com'] }));
    await fake.collection('sprints').doc('sx').set({ id: 'sx', workspaceId: 'outro', name: 'Alheia', projectIds: [], participantIds: [] });
    await call('add_tasks_to_sprint', { sprintId: s.sprint.id, taskIds: ['t1'] });

    const all = await call('list_sprints');
    expect(all.data.sprints.map((x: any) => x.name).sort()).toEqual(['Futura', 'Sprint 51']);
    const current = all.data.sprints.find((x: any) => x.name === 'Sprint 51');
    expect(current.phase).toBe('active');
    expect(current.projectNames).toEqual(['Marketing']);
    expect(current.taskCount).toBe(1);

    const planned = await call('list_sprints', { phase: 'planned' });
    expect(planned.data.sprints.map((x: any) => x.name)).toEqual(['Futura']);
    const byProject = await call('list_sprints', { projectId: 'com' });
    expect(byProject.data.sprints.map((x: any) => x.name)).toEqual(['Futura']);
  });
});

describe('responsável pelo nome (assigneeName)', () => {
  test('create_task encontra a pessoa pelo primeiro nome, sem diferenciar acento', async () => {
    await fake.collection('workspaceMembers').doc(`${WS}_jo`).set({ workspaceId: WS, userId: 'jo', role: 'Member', displayName: 'João Prado', email: 'joao@px.com.br' });
    const { isError, data } = await call('create_task', { projectId: 'mkt', title: 'Arte', assigneeName: 'joao' });
    expect(isError).toBe(false);
    expect(data.task.assigneeId).toBe('jo');
    expect(data.task.assigneeName).toBe('João Prado');
  });

  test('create_task pelo e-mail e pelo sobrenome', async () => {
    expect((await call('create_task', { projectId: 'mkt', title: 'A', assigneeName: 'BIA@px.com.br' })).data.task.assigneeId).toBe('bia');
    await Bun.sleep(2);
    expect((await call('create_task', { projectId: 'mkt', title: 'B', assigneeName: 'Souza' })).data.task.assigneeId).toBe('ana');
  });

  test('nome ambíguo: erro com as opções e nada é criado', async () => {
    await fake.collection('workspaceMembers').doc(`${WS}_ana2`).set({ workspaceId: WS, userId: 'ana2', role: 'Member', displayName: 'Ana Ribeiro' });
    const { isError, text } = await call('create_task', { projectId: 'mkt', title: 'X', assigneeName: 'Ana' });
    expect(isError).toBe(true);
    expect(text).toContain('Ana Souza');
    expect(text).toContain('Ana Ribeiro');
    expect(fake.docs('tasks')).toHaveLength(0);
  });

  test('nome desconhecido: erro e nada é criado', async () => {
    const { isError, text } = await call('create_task', { projectId: 'mkt', title: 'X', assigneeName: 'Fulano' });
    expect(isError).toBe(true);
    expect(text).toContain('Fulano');
    expect(fake.docs('tasks')).toHaveLength(0);
  });

  test('membro de outro workspace não é encontrado', async () => {
    await fake.collection('workspaceMembers').doc('outro_zeca').set({ workspaceId: 'outro', userId: 'zeca', role: 'Member', displayName: 'Zeca Alheio' });
    const { isError } = await call('create_task', { projectId: 'mkt', title: 'X', assigneeName: 'Zeca Alheio' });
    expect(isError).toBe(true);
  });

  test('update_task troca o responsável pelo nome; desconhecido não altera nada', async () => {
    await newTask('t1', { assigneeId: 'ana', assigneeName: 'Ana Souza' });
    const ok = await call('update_task', { taskId: 't1', assigneeName: 'Bia Lima' });
    expect(ok.isError).toBe(false);
    expect(fake.get('tasks', 't1').assigneeId).toBe('bia');
    expect(fake.get('tasks', 't1').assigneeName).toBe('Bia Lima');

    const bad = await call('update_task', { taskId: 't1', assigneeName: 'Fulano', title: 'Novo título' });
    expect(bad.isError).toBe(true);
    expect(fake.get('tasks', 't1').assigneeId).toBe('bia');
    expect(fake.get('tasks', 't1').title).toBe('Tarefa t1');
  });

  test('assigneeId tem prioridade sobre assigneeName', async () => {
    const { data } = await call('create_task', { projectId: 'mkt', title: 'X', assigneeId: 'bia', assigneeName: 'Ana Souza' });
    expect(data.task.assigneeId).toBe('bia');
  });
});
