/**
 * Testes das operações de gerenciamento de status do dbService (inicializar,
 * renomear, excluir, reordenar e papéis isDone/isDefault) no modo de
 * armazenamento local. Os status são POR PROJETO: toda operação em P1 deve
 * deixar P2, suas tarefas e a lista legada do workspace intactos.
 * `bun test src/firebase/statusService.test.ts`
 */
import { describe, test, expect, beforeEach, mock } from 'bun:test';
import type { StatusItem, Task } from '../types/index.ts';

mock.module('./config.ts', () => ({
  app: null,
  auth: null,
  db: null,
  isFirebaseConfigured: () => false,
}));

const memory = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => (memory.has(k) ? memory.get(k)! : null),
  setItem: (k: string, v: string) => void memory.set(k, v),
  removeItem: (k: string) => void memory.delete(k),
  clear: () => memory.clear(),
};

const { dbService } = await import('./dbService.ts');
const { resolveProjectStatuses } = await import('../utils/statusUtils.ts');

const WS = 'ws_status_test';
const P1 = 'p1';
const P2 = 'p2';
const STORE_KEY = 'taskflow_data_store';

function seed(tasks: [string, string][], statuses: StatusItem[] = []) {
  const store = JSON.parse(memory.get(STORE_KEY)!);
  store.tasks = tasks.map(
    ([projectId, status], i): Partial<Task> => ({ id: `t${i}`, workspaceId: WS, projectId, title: `T${i}`, status })
  );
  store.statuses = statuses;
  memory.set(STORE_KEY, JSON.stringify(store));
}

const readStore = () => JSON.parse(memory.get(STORE_KEY)!);
const tasksOf = (projectId: string) => (readStore().tasks as Task[]).filter((t) => t.projectId === projectId);
const resolved = async (projectId = P1) =>
  resolveProjectStatuses(await dbService.getStatuses(WS), readStore().tasks, WS, projectId);
const byName = async (name: string, projectId = P1) => (await resolved(projectId)).find((s) => s.name === name)!;
const names = async (projectId: string) => (await resolved(projectId)).map((s) => s.name);

beforeEach(async () => {
  memory.clear();
  await dbService.getStatuses(WS); // cria o store local padrão
  seed([
    [P1, 'A fazer'],
    [P1, 'Concluído'],
    [P1, 'Concluído'],
    [P1, 'Legado MCP'],
    [P2, 'Concluído'],
  ]);
  await dbService.ensureProjectStatuses(WS, P1);
});

describe('ensureProjectStatuses', () => {
  test('materializa a lista herdada e os status em uso no projeto, com order e papéis', async () => {
    const docs = (await dbService.getStatuses(WS)).filter((d) => d.projectId === P1);
    expect(docs).toHaveLength(6);
    expect(docs.every((d) => typeof d.order === 'number')).toBe(true);
    expect(docs.find((d) => d.isDone)?.name).toBe('Concluído');
    expect(docs.find((d) => d.isDefault)?.name).toBe('A fazer');
  });

  test('é idempotente e não grava nada para outros projetos', async () => {
    await dbService.ensureProjectStatuses(WS, P1);
    const docs = await dbService.getStatuses(WS);
    expect(docs.filter((d) => d.projectId === P1)).toHaveLength(6);
    expect(docs.some((d) => d.projectId !== P1)).toBe(false);
    // P2 continua herdando, sem o status "Legado MCP" de P1
    expect(await names(P2)).toEqual(['Backlog', 'A fazer', 'Em andamento', 'Em revisão', 'Concluído']);
  });
});

describe('isolamento entre projetos', () => {
  test('criar status em um projeto não o mostra nos demais', async () => {
    await dbService.createStatus(WS, P1, 'Aprovação do cliente');
    expect(await names(P1)).toContain('Aprovação do cliente');
    expect(await names(P2)).not.toContain('Aprovação do cliente');
  });

  test('renomear em P1 migra só as tarefas de P1', async () => {
    const done = await byName('Concluído');
    await dbService.renameStatus(WS, P1, done.id, 'Entregue');
    expect(tasksOf(P1).filter((t) => t.status === 'Entregue')).toHaveLength(2);
    expect(tasksOf(P2).map((t) => t.status)).toEqual(['Concluído']);
    expect(await names(P2)).toContain('Concluído');
  });

  test('excluir em P1 não afeta P2', async () => {
    const backlog = await byName('Backlog');
    await dbService.deleteStatus(WS, P1, backlog.id);
    expect(await names(P1)).not.toContain('Backlog');
    expect(await names(P2)).toContain('Backlog');
  });

  test('reordenar e papéis valem só para o projeto', async () => {
    const ids = (await resolved(P1)).map((s) => s.id).reverse();
    await dbService.reorderStatuses(WS, P1, ids);
    const backlog = await byName('Backlog');
    await dbService.setStatusRole(WS, P1, backlog.id, 'isDone');
    expect((await resolved(P1)).map((s) => s.id)).toEqual(ids);
    expect((await resolved(P2)).find((s) => s.isDone)?.name).toBe('Concluído');
    expect((await names(P2))[0]).toBe('Backlog');
  });

  test('não altera a lista legada do workspace (documentos sem projectId)', async () => {
    const legacy: StatusItem = { id: 'legacy_1', workspaceId: WS, name: 'Legado', color: '#000', order: 0, isDefault: true };
    seed([[P2, 'Legado']], [legacy]);
    await dbService.createStatus(WS, P2, 'Novo em P2');
    const docs = await dbService.getStatuses(WS);
    expect(docs.find((d) => d.id === 'legacy_1')).toEqual(legacy);
    expect(docs.filter((d) => !d.projectId)).toHaveLength(1);
  });
});

describe('renameStatus', () => {
  test('renomeia qualquer status (inclusive o de conclusão) e migra as tarefas', async () => {
    const done = await byName('Concluído');
    await dbService.renameStatus(WS, P1, done.id, 'Entregue');
    const renamed = await byName('Entregue');
    expect(renamed.id).toBe(done.id);
    expect(renamed.isDone).toBe(true);
    expect(tasksOf(P1).some((t) => t.status === 'Concluído')).toBe(false);
    // O nome antigo não volta a ser criado
    await dbService.ensureProjectStatuses(WS, P1);
    expect(await names(P1)).not.toContain('Concluído');
  });

  test('bloqueia nome duplicado no projeto (case-insensitive)', async () => {
    const backlog = await byName('Backlog');
    await expect(dbService.renameStatus(WS, P1, backlog.id, 'em ANDAMENTO')).rejects.toThrow();
  });
});

describe('deleteStatus', () => {
  test('exige destino quando há tarefas e nunca exclui tarefas', async () => {
    const done = await byName('Concluído');
    const review = await byName('Em revisão');
    await expect(dbService.deleteStatus(WS, P1, done.id)).rejects.toThrow();
    await dbService.deleteStatus(WS, P1, done.id, { moveTasksToId: review.id, newDoneStatusId: review.id });
    expect(readStore().tasks).toHaveLength(5);
    expect(tasksOf(P1).filter((t) => t.status === 'Em revisão')).toHaveLength(2);
    const list = await resolved();
    expect(list.some((s) => s.name === 'Concluído')).toBe(false);
    expect(list.find((s) => s.isDone)?.name).toBe('Em revisão');
  });

  test('status inicial exige escolher o novo isDefault', async () => {
    const todo = await byName('A fazer');
    const backlog = await byName('Backlog');
    await expect(dbService.deleteStatus(WS, P1, todo.id, { moveTasksToId: backlog.id })).rejects.toThrow();
    await dbService.deleteStatus(WS, P1, todo.id, { moveTasksToId: backlog.id, newDefaultStatusId: backlog.id });
    expect((await resolved()).find((s) => s.isDefault)?.name).toBe('Backlog');
  });

  test('exclui sem destino quando não há tarefas; bloqueia o último status', async () => {
    seed([]);
    await dbService.ensureProjectStatuses(WS, P1);
    let list = await resolved();
    while (list.length > 1) {
      const s = list[0];
      const others = list.filter((o) => o.id !== s.id);
      await dbService.deleteStatus(WS, P1, s.id, {
        newDefaultStatusId: s.isDefault ? others[0].id : undefined,
        newDoneStatusId: s.isDone ? null : undefined,
      });
      list = await resolved();
    }
    expect(list).toHaveLength(1);
    await expect(dbService.deleteStatus(WS, P1, list[0].id)).rejects.toThrow();
  });
});

describe('createStatus', () => {
  test('cria no fim da ordem e não duplica', async () => {
    const created = await dbService.createStatus(WS, P1, 'Bloqueado');
    const list = await resolved();
    expect(list[list.length - 1].name).toBe('Bloqueado');
    expect(created.projectId).toBe(P1);
    expect((await dbService.createStatus(WS, P1, 'bloqueado')).id).toBe(created.id);
  });

  test('recria um status do modelo excluído como status normal', async () => {
    const backlog = await byName('Backlog');
    await dbService.deleteStatus(WS, P1, backlog.id);
    const recreated = await dbService.createStatus(WS, P1, 'Backlog');
    expect(recreated.id).not.toBe(backlog.id);
    expect(await names(P1)).toContain('Backlog');
  });
});

describe('createProject', () => {
  test('projeto novo nasce com o conjunto padrão de status próprio', async () => {
    const proj = await dbService.createProject({
      workspaceId: WS,
      name: 'Novo',
      description: '',
      color: '#000',
      leadId: 'u1',
      memberIds: [],
      status: 'Planejamento',
      priority: 'Média',
    });
    const docs = (await dbService.getStatuses(WS)).filter((d) => d.projectId === proj.id);
    expect(docs.map((d) => d.name)).toEqual(['Backlog', 'A fazer', 'Em andamento', 'Em revisão', 'Concluído']);
    expect(docs.find((d) => d.isDefault)?.name).toBe('A fazer');
    expect(docs.find((d) => d.isDone)?.name).toBe('Concluído');
  });
});
