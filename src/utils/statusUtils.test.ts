/**
 * Testes da composição/ordenação dos status de tarefa e dos papéis
 * isDone/isDefault. `bun test src/utils/statusUtils.test.ts`
 */
import { describe, test, expect } from 'bun:test';
import { StatusItem } from '../types/index.ts';
import {
  buildStatusDocId,
  getDoneStatus,
  getInitialStatus,
  getPendingStatusWrites,
  isDoneStatus,
  resolveTaskStatuses,
} from './statusUtils.ts';

const WS = 'ws_1';
const st = (id: string, name: string, extra: Partial<StatusItem> = {}): StatusItem => ({
  id,
  workspaceId: WS,
  name,
  color: '#000000',
  ...extra,
});

describe('resolveTaskStatuses — workspace legado (sem order)', () => {
  test('usa o modelo inicial com os papéis de conclusão e inicial', () => {
    const list = resolveTaskStatuses([], [], WS);
    expect(list.map((s) => s.name)).toEqual(['Backlog', 'A fazer', 'Em andamento', 'Em revisão', 'Concluído']);
    expect(getDoneStatus(list)).toBe('Concluído');
    expect(getInitialStatus(list)).toBe('A fazer');
    expect(list.map((s) => s.order)).toEqual([0, 1, 2, 3, 4]);
    expect(list[0].id).toBe(buildStatusDocId(WS, 'Backlog'));
  });

  test('mantém a composição anterior: personalizados e status em uso antes da conclusão', () => {
    const docs = [st('status_2', 'QA'), st('status_1', 'Bloqueado')];
    const list = resolveTaskStatuses(docs, [{ status: 'Aguardando cliente' }, { status: 'backlog' }], WS);
    expect(list.map((s) => s.name)).toEqual([
      'Backlog',
      'A fazer',
      'Em andamento',
      'Em revisão',
      'Bloqueado',
      'QA',
      'Aguardando cliente',
      'Concluído',
    ]);
  });

  test('todos os itens ficam pendentes de gravação', () => {
    expect(getPendingStatusWrites([], [], WS)).toHaveLength(5);
  });
});

describe('resolveTaskStatuses — workspace inicializado', () => {
  const docs = [
    st('a', 'Fazendo', { order: 2 }),
    st('b', 'Entregue', { order: 0, isDone: true }),
    st('c', 'Novo', { order: 1, isDefault: true }),
  ];

  test('ordena apenas por order, sem nomes fixos nem conclusão forçada no fim', () => {
    const list = resolveTaskStatuses(docs, [], WS);
    expect(list.map((s) => s.name)).toEqual(['Entregue', 'Novo', 'Fazendo']);
  });

  test('papéis vêm dos marcadores, não do nome', () => {
    const list = resolveTaskStatuses(docs, [{ status: 'Concluído' }], WS);
    expect(getDoneStatus(list)).toBe('Entregue');
    expect(getInitialStatus(list)).toBe('Novo');
    expect(isDoneStatus(list, 'entregue')).toBe(true);
    expect(isDoneStatus(list, 'Concluído')).toBe(false);
  });

  test('não recria status do modelo que foram excluídos', () => {
    const list = resolveTaskStatuses(docs, [], WS);
    expect(list.some((s) => s.name === 'Backlog')).toBe(false);
    expect(getPendingStatusWrites(docs, [], WS)).toHaveLength(0);
  });

  test('status usado em tarefa sem documento aparece no fim e fica pendente de registro', () => {
    const list = resolveTaskStatuses(docs, [{ status: 'Backlog' }], WS);
    expect(list.map((s) => s.name)).toEqual(['Entregue', 'Novo', 'Fazendo', 'Backlog']);
    const pending = getPendingStatusWrites(docs, [{ status: 'Backlog' }], WS);
    expect(pending.map((p) => [p.name, p.order])).toEqual([['Backlog', 3]]);
  });

  test('status inicial cai para o primeiro não concluído quando nenhum está marcado', () => {
    const list = resolveTaskStatuses([st('x', 'Feito', { order: 0, isDone: true }), st('y', 'Aberto', { order: 1 })], [], WS);
    expect(getInitialStatus(list)).toBe('Aberto');
  });
});
