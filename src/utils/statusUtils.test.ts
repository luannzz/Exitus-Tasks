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
  buildInitialProjectStatuses,
  getPendingProjectStatusWrites,
  isDoneStatus,
  isProjectStatusListInitialized,
  resolveProjectStatuses,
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
  });

  test('status usado em tarefa sem documento aparece no fim', () => {
    const list = resolveTaskStatuses(docs, [{ status: 'Backlog' }], WS);
    expect(list.map((s) => s.name)).toEqual(['Entregue', 'Novo', 'Fazendo', 'Backlog']);
  });

  test('ignora documentos de projeto (a lista legada é só a do workspace)', () => {
    const list = resolveTaskStatuses([...docs, st('p', 'Só do projeto', { order: 3, projectId: 'p1' })], [], WS);
    expect(list.some((s) => s.name === 'Só do projeto')).toBe(false);
  });

  test('status inicial cai para o primeiro não concluído quando nenhum está marcado', () => {
    const list = resolveTaskStatuses([st('x', 'Feito', { order: 0, isDone: true }), st('y', 'Aberto', { order: 1 })], [], WS);
    expect(getInitialStatus(list)).toBe('Aberto');
  });
});

describe('resolveProjectStatuses — status por projeto', () => {
  const legacy = [
    st('l1', 'A fazer', { order: 0, isDefault: true }),
    st('l2', 'Aprovação jurídico', { order: 1 }),
    st('l3', 'Concluído', { order: 2, isDone: true }),
  ];
  const tasks = [
    { status: 'A fazer', projectId: 'p1' },
    { status: 'Aguardando cliente', projectId: 'p1' },
    { status: 'Status do outro projeto', projectId: 'p2' },
  ];

  test('projeto não inicializado herda a lista legada com ids do próprio projeto', () => {
    const list = resolveProjectStatuses(legacy, tasks, WS, 'p1');
    expect(list.map((s) => s.name)).toEqual(['A fazer', 'Aprovação jurídico', 'Concluído', 'Aguardando cliente']);
    expect(list.every((s) => s.projectId === 'p1')).toBe(true);
    expect(list[0].id).toBe(buildStatusDocId('p1', 'A fazer'));
    expect(getDoneStatus(list)).toBe('Concluído');
    expect(getInitialStatus(list)).toBe('A fazer');
  });

  test('status em uso em outro projeto não aparece', () => {
    const list = resolveProjectStatuses(legacy, tasks, WS, 'p1');
    expect(list.some((s) => s.name === 'Status do outro projeto')).toBe(false);
  });

  test('projeto inicializado usa só os próprios documentos, isolado dos demais', () => {
    const docs = [
      ...legacy,
      st('a', 'Briefing', { order: 0, projectId: 'p1', isDefault: true }),
      st('b', 'Publicado', { order: 1, projectId: 'p1', isDone: true }),
      st('c', 'Rascunho', { order: 0, projectId: 'p2', isDefault: true }),
    ];
    const p1 = resolveProjectStatuses(docs, [], WS, 'p1');
    expect(p1.map((s) => s.name)).toEqual(['Briefing', 'Publicado']);
    expect(isProjectStatusListInitialized(docs, 'p1')).toBe(true);
    // p3 ainda não inicializado: continua herdando a lista legada
    expect(resolveProjectStatuses(docs, [], WS, 'p3').map((s) => s.name)).toEqual(['A fazer', 'Aprovação jurídico', 'Concluído']);
  });

  test('o mesmo nome pode ter papéis diferentes em projetos diferentes', () => {
    const docs = [
      st('a', 'Entregue', { order: 0, projectId: 'p1', isDone: true }),
      st('b', 'Entregue', { order: 0, projectId: 'p2' }),
      st('c', 'Fim', { order: 1, projectId: 'p2', isDone: true }),
    ];
    expect(isDoneStatus(resolveProjectStatuses(docs, [], WS, 'p1'), 'Entregue')).toBe(true);
    expect(isDoneStatus(resolveProjectStatuses(docs, [], WS, 'p2'), 'Entregue')).toBe(false);
  });

  test('pendências de gravação: toda a lista herdada, depois só status sem documento', () => {
    expect(getPendingProjectStatusWrites(legacy, tasks, WS, 'p1')).toHaveLength(4);
    const materialized = resolveProjectStatuses(legacy, tasks, WS, 'p1');
    const docs = [...legacy, ...materialized];
    expect(getPendingProjectStatusWrites(docs, tasks, WS, 'p1')).toHaveLength(0);
    const pending = getPendingProjectStatusWrites(docs, [...tasks, { status: 'Via MCP', projectId: 'p1' }], WS, 'p1');
    expect(pending.map((p) => [p.name, p.order])).toEqual([['Via MCP', 4]]);
  });

  test('projeto novo recebe o modelo padrão, não a lista legada', () => {
    const initial = buildInitialProjectStatuses(WS, 'p9');
    expect(initial.map((s) => s.name)).toEqual(['Backlog', 'A fazer', 'Em andamento', 'Em revisão', 'Concluído']);
    expect(initial.every((s) => s.projectId === 'p9' && s.workspaceId === WS)).toBe(true);
    const list = resolveProjectStatuses([...legacy, ...initial], [], WS, 'p9');
    expect(list.map((s) => s.name)).toEqual(initial.map((s) => s.name));
  });
});
