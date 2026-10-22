/**
 * Testes do status atribuído pelo MCP às tarefas criadas (create_task) e do
 * progresso calculado no servidor: ambos devem usar os marcadores
 * isDefault/isDone dos status do workspace, nunca nomes fixos.
 * `bun test server/mcp/createTaskStatus.test.ts`
 */
import { describe, test, expect, beforeEach, afterEach } from 'bun:test';
import type { Firestore } from 'firebase-admin/firestore';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createMcpServer } from './server';
import { MISSING_DEFAULT_STATUS_MESSAGE } from './tools/createTask';
import { getStatusByRole, syncSubtaskStats } from '../dataAccess';

// ---------------------------------------------------------------------------
// Firestore fake mínimo (get/set/update/where) — mesmo padrão dos testes de OAuth
// ---------------------------------------------------------------------------

class FakeDocRef {
  constructor(private readonly docs: Map<string, any>, private readonly id: string) {}
  async get() {
    const data = this.docs.get(this.id);
    return { exists: data !== undefined, id: this.id, data: () => data };
  }
  async set(data: any) {
    this.docs.set(this.id, data);
  }
  async update(partial: Record<string, any>) {
    const existing = this.docs.get(this.id);
    if (existing === undefined) throw new Error(`FakeDocRef.update: documento "${this.id}" não existe.`);
    this.docs.set(this.id, { ...existing, ...partial });
  }
}

class FakeQuery {
  constructor(private readonly docs: Map<string, any>, private readonly filters: Array<{ field: string; value: any }> = []) {}
  where(field: string, _op: string, value: any) {
    return new FakeQuery(this.docs, [...this.filters, { field, value }]);
  }
  async get() {
    const matches = [...this.docs.entries()].filter(([, data]) => this.filters.every((f) => data?.[f.field] === f.value));
    return { empty: matches.length === 0, docs: matches.map(([id, data]) => ({ id, data: () => data })) };
  }
}

class FakeCollectionRef {
  readonly docs = new Map<string, any>();
  doc(id: string) {
    return new FakeDocRef(this.docs, id);
  }
  where(field: string, op: string, value: any) {
    return new FakeQuery(this.docs).where(field, op, value);
  }
}

class FakeFirestore {
  private readonly collections = new Map<string, FakeCollectionRef>();
  collection(name: string) {
    if (!this.collections.has(name)) this.collections.set(name, new FakeCollectionRef());
    return this.collections.get(name)!;
  }
}

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const WS = 'ws_mcp_status';
const OTHER_WS = 'ws_mcp_other';
const MEMBER_UID = 'uid_member';
const VIEWER_UID = 'uid_viewer';
const PROJECT_ID = 'proj_mcp';

let fake: FakeFirestore;
let firestore: Firestore;
let client: Client;

async function addStatus(id: string, data: Record<string, any>) {
  await fake.collection('statuses').doc(id).set({ id, color: '#000000', ...data });
}

async function connectAs(uid: string) {
  const server = createMcpServer({ uid }, firestore);
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const c = new Client({ name: 'create-task-status-test', version: '1.0.0' });
  await c.connect(clientTransport);
  return c;
}

async function createTask(args: Record<string, any> = {}) {
  const result = await client.callTool({ name: 'create_task', arguments: { projectId: PROJECT_ID, title: 'Via MCP', ...args } });
  const text = (result.content as any[])[0].text as string;
  return { result, text, task: result.isError ? undefined : JSON.parse(text).task };
}

const storedTasks = () => [...fake.collection('tasks').docs.values()];

beforeEach(async () => {
  fake = new FakeFirestore();
  firestore = fake as unknown as Firestore;
  await fake.collection('workspaces').doc(WS).set({ id: WS, name: 'WS', ownerId: 'uid_owner' });
  await fake.collection('workspaceMembers').doc(`${WS}_${MEMBER_UID}`).set({ workspaceId: WS, userId: MEMBER_UID, role: 'Member' });
  await fake.collection('workspaceMembers').doc(`${WS}_${VIEWER_UID}`).set({ workspaceId: WS, userId: VIEWER_UID, role: 'Viewer' });
  await fake.collection('projects').doc(PROJECT_ID).set({ id: PROJECT_ID, workspaceId: WS, name: 'Projeto' });
  client = await connectAs(MEMBER_UID);
});

afterEach(async () => {
  await client.close();
});

// ---------------------------------------------------------------------------

describe('create_task — status inicial (isDefault)', () => {
  test('sem status informado, usa o nome atual do status marcado como isDefault', async () => {
    await addStatus('s1', { workspaceId: WS, name: 'Backlog', order: 0 });
    await addStatus('s2', { workspaceId: WS, name: 'Triagem', order: 1, isDefault: true });
    await addStatus('s3', { workspaceId: WS, name: 'Entregue', order: 2, isDone: true });

    const { result, task } = await createTask();
    expect(result.isError).not.toBe(true);
    expect(task.status).toBe('Triagem');
    expect(storedTasks()[0].status).toBe('Triagem');
  });

  test('acompanha o rename do status inicial (nenhum nome fixo)', async () => {
    await addStatus('s1', { workspaceId: WS, name: 'A fazer', order: 0, isDefault: true });
    expect((await createTask()).task.status).toBe('A fazer');

    await fake.collection('statuses').doc('s1').update({ name: 'Próximos passos' });
    expect((await createTask()).task.status).toBe('Próximos passos');
  });

  test('ignora status isDefault de outro workspace', async () => {
    await addStatus('x1', { workspaceId: OTHER_WS, name: 'De outro workspace', order: 0, isDefault: true });
    await addStatus('s1', { workspaceId: WS, name: 'Meu inicial', order: 0, isDefault: true });
    expect((await createTask()).task.status).toBe('Meu inicial');
  });

  test('com mais de um marcado, usa o de menor order', async () => {
    await addStatus('s1', { workspaceId: WS, name: 'Segundo', order: 3, isDefault: true });
    await addStatus('s2', { workspaceId: WS, name: 'Primeiro', order: 1, isDefault: true });
    expect((await createTask()).task.status).toBe('Primeiro');
  });

  test('sem status isDefault, não cria a tarefa nem usa "Backlog"/"A fazer" como fallback', async () => {
    await addStatus('s1', { workspaceId: WS, name: 'Backlog', order: 0 });
    await addStatus('s2', { workspaceId: WS, name: 'A fazer', order: 1 });

    const { result, text } = await createTask();
    expect(result.isError).toBe(true);
    expect(text).toBe(MISSING_DEFAULT_STATUS_MESSAGE);
    expect(storedTasks()).toHaveLength(0);
    // Nenhum status é recriado implicitamente
    expect(fake.collection('statuses').docs.size).toBe(2);
  });

  test('workspace sem nenhum status cadastrado também é tratado com segurança', async () => {
    const { result } = await createTask();
    expect(result.isError).toBe(true);
    expect(storedTasks()).toHaveLength(0);
    expect(fake.collection('statuses').docs.size).toBe(0);
  });

  test('status informado explicitamente continua sendo respeitado (compatibilidade)', async () => {
    await addStatus('s1', { workspaceId: WS, name: 'Triagem', order: 0, isDefault: true });
    expect((await createTask({ status: 'Em revisão' })).task.status).toBe('Em revisão');
  });

  test('permissões inalteradas: Viewer continua sem poder criar', async () => {
    await addStatus('s1', { workspaceId: WS, name: 'Triagem', order: 0, isDefault: true });
    await client.close();
    client = await connectAs(VIEWER_UID);
    const { result } = await createTask();
    expect(result.isError).toBe(true);
    expect(storedTasks()).toHaveLength(0);
  });
});

describe('progresso no servidor — status de conclusão (isDone)', () => {
  async function addTask(id: string, status: string) {
    await fake.collection('tasks').doc(id).set({ id, workspaceId: WS, projectId: PROJECT_ID, status, progress: 0 });
  }

  test('tarefa sem subtarefas no status isDone (renomeado) fica com 100%', async () => {
    await addStatus('s1', { workspaceId: WS, name: 'Entregue', order: 0, isDone: true });
    await addTask('t1', 'Entregue');
    await syncSubtaskStats(firestore, 't1');
    expect(fake.collection('tasks').docs.get('t1').progress).toBe(100);
  });

  test('o nome "Concluído" sem o marcador isDone não conta como concluído', async () => {
    await addStatus('s1', { workspaceId: WS, name: 'Concluído', order: 0 });
    await addStatus('s2', { workspaceId: WS, name: 'Entregue', order: 1, isDone: true });
    await addTask('t1', 'Concluído');
    await syncSubtaskStats(firestore, 't1');
    expect(fake.collection('tasks').docs.get('t1').progress).toBe(0);
  });

  test('com subtarefas, o progresso continua vindo das subtarefas', async () => {
    await addStatus('s1', { workspaceId: WS, name: 'Entregue', order: 0, isDone: true });
    await addTask('t1', 'Entregue');
    await fake.collection('subtasks').doc('a').set({ id: 'a', taskId: 't1', status: 'Concluído' });
    await fake.collection('subtasks').doc('b').set({ id: 'b', taskId: 't1', status: 'Pendente' });
    await syncSubtaskStats(firestore, 't1');
    const task = fake.collection('tasks').docs.get('t1');
    expect(task.progress).toBe(50);
    expect(task.completedSubtasksCount).toBe(1);
  });

  test('getStatusByRole retorna undefined quando nenhum status tem o marcador', async () => {
    await addStatus('s1', { workspaceId: WS, name: 'Concluído', order: 0 });
    expect(await getStatusByRole(firestore, WS, PROJECT_ID, 'isDone')).toBeUndefined();
  });

  test('usa o isDone do projeto da tarefa, não o da lista legada nem o de outro projeto', async () => {
    await addStatus('l1', { workspaceId: WS, name: 'Entregue', order: 0, isDone: true });
    await addStatus('o1', { workspaceId: WS, projectId: 'proj_outro', name: 'Publicado', order: 0, isDone: true });
    await addStatus('p1', { workspaceId: WS, projectId: PROJECT_ID, name: 'Entregue', order: 0 });
    await addStatus('p2', { workspaceId: WS, projectId: PROJECT_ID, name: 'Publicado', order: 1, isDone: true });
    await addTask('t1', 'Entregue');
    await addTask('t2', 'Publicado');
    await syncSubtaskStats(firestore, 't1');
    await syncSubtaskStats(firestore, 't2');
    expect(fake.collection('tasks').docs.get('t1').progress).toBe(0);
    expect(fake.collection('tasks').docs.get('t2').progress).toBe(100);
  });
});

describe('create_task — status por projeto', () => {
  test('projeto com status próprios usa o próprio isDefault, não o da lista legada', async () => {
    await addStatus('l1', { workspaceId: WS, name: 'Legado inicial', order: 0, isDefault: true });
    await addStatus('p1', { workspaceId: WS, projectId: PROJECT_ID, name: 'Briefing', order: 0, isDefault: true });
    expect((await createTask()).task.status).toBe('Briefing');
  });

  test('ignora o isDefault de outro projeto do mesmo workspace', async () => {
    await addStatus('o1', { workspaceId: WS, projectId: 'proj_outro', name: 'Do outro projeto', order: 0, isDefault: true });
    await addStatus('p1', { workspaceId: WS, projectId: PROJECT_ID, name: 'Meu inicial', order: 0, isDefault: true });
    expect((await createTask()).task.status).toBe('Meu inicial');
  });

  test('projeto ainda não personalizado herda o isDefault da lista legada', async () => {
    await addStatus('o1', { workspaceId: WS, projectId: 'proj_outro', name: 'Do outro projeto', order: 0, isDefault: true });
    await addStatus('l1', { workspaceId: WS, name: 'Legado inicial', order: 0, isDefault: true });
    expect((await createTask()).task.status).toBe('Legado inicial');
  });

  test('projeto personalizado sem isDefault não cai para a lista legada', async () => {
    await addStatus('l1', { workspaceId: WS, name: 'Legado inicial', order: 0, isDefault: true });
    await addStatus('p1', { workspaceId: WS, projectId: PROJECT_ID, name: 'Sem papel', order: 0 });
    const { result, text } = await createTask();
    expect(result.isError).toBe(true);
    expect(text).toBe(MISSING_DEFAULT_STATUS_MESSAGE);
  });
});
