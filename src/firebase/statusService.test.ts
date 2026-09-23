/**
 * Testes das operações de gerenciamento de status do dbService (inicializar,
 * renomear, excluir, reordenar e papéis isDone/isDefault) no modo de
 * armazenamento local. `bun test src/firebase/statusService.test.ts`
 */
import { describe, test, expect, beforeEach, mock } from 'bun:test';
import type { Task } from '../types/index.ts';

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
const { resolveTaskStatuses } = await import('../utils/statusUtils.ts');

const WS = 'ws_status_test';
const STORE_KEY = 'taskflow_data_store';

function seedTasks(statuses: string[]) {
  const store = JSON.parse(memory.get(STORE_KEY)!);
  store.tasks = statuses.map(
    (status, i): Partial<Task> => ({ id: `t${i}`, workspaceId: WS, projectId: 'p1', title: `T${i}`, status })
  );
  store.statuses = [];
  memory.set(STORE_KEY, JSON.stringify(store));
}

const readStore = () => JSON.parse(memory.get(STORE_KEY)!);
const resolved = async () => resolveTaskStatuses(await dbService.getStatuses(WS), readStore().tasks, WS);
const byName = async (name: string) => (await resolved()).find((s) => s.name === name)!;

beforeEach(async () => {
  memory.clear();
  await dbService.getStatuses(WS); // cria o store local padrão
  seedTasks(['A fazer', 'Concluído', 'Concluído', 'Legado MCP']);
  await dbService.ensureWorkspaceStatuses(WS);
});

describe('ensureWorkspaceStatuses', () => {
  test('materializa o modelo e os status em uso, com order e papéis', async () => {
    const docs = await dbService.getStatuses(WS);
    expect(docs).toHaveLength(6);
    expect(docs.every((d) => typeof d.order === 'number')).toBe(true);
    expect(docs.find((d) => d.isDone)?.name).toBe('Concluído');
    expect(docs.find((d) => d.isDefault)?.name).toBe('A fazer');
  });

  test('é idempotente', async () => {
    await dbService.ensureWorkspaceStatuses(WS);
    expect(await dbService.getStatuses(WS)).toHaveLength(6);
  });
});

describe('renameStatus', () => {
  test('renomeia qualquer status (inclusive o de conclusão) e migra as tarefas', async () => {
    const done = await byName('Concluído');
    await dbService.renameStatus(WS, done.id, 'Entregue');
    const tasks = readStore().tasks as Task[];
    expect(tasks.filter((t) => t.status === 'Entregue')).toHaveLength(2);
    expect(tasks.some((t) => t.status === 'Concluído')).toBe(false);
    const renamed = await byName('Entregue');
    expect(renamed.id).toBe(done.id);
    expect(renamed.isDone).toBe(true);
    // O nome antigo não volta a ser criado
    await dbService.ensureWorkspaceStatuses(WS);
    expect((await resolved()).some((s) => s.name === 'Concluído')).toBe(false);
  });

  test('bloqueia nome duplicado (case-insensitive)', async () => {
    const backlog = await byName('Backlog');
    await expect(dbService.renameStatus(WS, backlog.id, 'em ANDAMENTO')).rejects.toThrow();
  });
});

describe('deleteStatus', () => {
  test('exige destino quando há tarefas e nunca exclui tarefas', async () => {
    const done = await byName('Concluído');
    const review = await byName('Em revisão');
    await expect(dbService.deleteStatus(WS, done.id)).rejects.toThrow();
    await dbService.deleteStatus(WS, done.id, { moveTasksToId: review.id, newDoneStatusId: review.id });
    const tasks = readStore().tasks as Task[];
    expect(tasks).toHaveLength(4);
    expect(tasks.filter((t) => t.status === 'Em revisão')).toHaveLength(2);
    const list = await resolved();
    expect(list.some((s) => s.name === 'Concluído')).toBe(false);
    expect(list.find((s) => s.isDone)?.name).toBe('Em revisão');
  });

  test('status inicial exige escolher o novo isDefault', async () => {
    const todo = await byName('A fazer');
    const backlog = await byName('Backlog');
    await expect(dbService.deleteStatus(WS, todo.id, { moveTasksToId: backlog.id })).rejects.toThrow();
    await dbService.deleteStatus(WS, todo.id, { moveTasksToId: backlog.id, newDefaultStatusId: backlog.id });
    expect((await resolved()).find((s) => s.isDefault)?.name).toBe('Backlog');
  });

  test('exclui sem destino quando não há tarefas; bloqueia o último status', async () => {
    seedTasks([]);
    await dbService.ensureWorkspaceStatuses(WS);
    let list = await resolved();
    while (list.length > 1) {
      const s = list[0];
      const others = list.filter((o) => o.id !== s.id);
      await dbService.deleteStatus(WS, s.id, {
        newDefaultStatusId: s.isDefault ? others[0].id : undefined,
        newDoneStatusId: s.isDone ? null : undefined,
      });
      list = await resolved();
    }
    expect(list).toHaveLength(1);
    await expect(dbService.deleteStatus(WS, list[0].id)).rejects.toThrow();
  });
});

describe('reorderStatuses / setStatusRole', () => {
  test('persiste a nova ordem', async () => {
    const ids = (await resolved()).map((s) => s.id).reverse();
    await dbService.reorderStatuses(WS, ids);
    expect((await resolved()).map((s) => s.id)).toEqual(ids);
  });

  test('papel é exclusivo e independe da ordem', async () => {
    const backlog = await byName('Backlog');
    await dbService.setStatusRole(WS, backlog.id, 'isDone');
    const list = await resolved();
    expect(list.filter((s) => s.isDone).map((s) => s.name)).toEqual(['Backlog']);
    expect(list.find((s) => s.isDefault)?.name).toBe('A fazer');
  });
});

describe('createStatus', () => {
  test('cria no fim da ordem e não duplica', async () => {
    const created = await dbService.createStatus(WS, 'Bloqueado');
    const list = await resolved();
    expect(list[list.length - 1].name).toBe('Bloqueado');
    expect((await dbService.createStatus(WS, 'bloqueado')).id).toBe(created.id);
  });

  test('recria um status do modelo excluído como status normal', async () => {
    const backlog = await byName('Backlog');
    await dbService.deleteStatus(WS, backlog.id);
    const recreated = await dbService.createStatus(WS, 'Backlog');
    expect(recreated.id).not.toBe(backlog.id);
    expect((await resolved()).some((s) => s.name === 'Backlog')).toBe(true);
  });
});
