import { describe, expect, test } from 'bun:test';
import { completionPatch, parseStatusChangeTarget, resolveCompletion } from './completion.ts';
import type { ActivityLog, Task } from '../types/index.ts';

const author = { uid: 'u1', displayName: 'Ana' };
const NOW = '2026-12-09T12:00:00.000Z';

const baseTask = (over: Partial<Task> = {}): Task => ({
  id: 't1',
  workspaceId: 'w1',
  projectId: 'p1',
  title: 'Tarefa',
  description: '',
  creatorId: 'u0',
  collaboratorIds: [],
  status: 'Concluído',
  priority: 'Média',
  createdAt: '2026-01-01T00:00:00.000Z',
  tags: [],
  subtasksCount: 0,
  completedSubtasksCount: 0,
  progress: 100,
  ...over,
});

const log = (over: Partial<ActivityLog>): ActivityLog => ({
  id: Math.random().toString(36),
  taskId: 't1',
  workspaceId: 'w1',
  userId: 'u2',
  userName: 'Bruno',
  action: 'Alterou status',
  details: 'De "Em andamento" para "Concluído"',
  createdAt: '2026-05-01T10:00:00.000Z',
  ...over,
});

describe('completionPatch', () => {
  test('registra data e autor ao concluir', () => {
    expect(completionPatch(false, true, author, NOW)).toEqual({
      completedAt: NOW,
      completedById: 'u1',
      completedByName: 'Ana',
    });
  });

  test('limpa os campos ao reabrir', () => {
    expect(completionPatch(true, false, author, NOW)).toEqual({
      completedAt: null,
      completedById: null,
      completedByName: null,
    });
  });

  test('não altera nada quando a conclusão não muda', () => {
    expect(completionPatch(false, false, author, NOW)).toEqual({});
    // Ex.: mover entre duas colunas não concluídas, ou reafirmar o status concluído:
    // a data original da conclusão é preservada.
    expect(completionPatch(true, true, author, NOW)).toEqual({});
  });
});

describe('parseStatusChangeTarget', () => {
  test('extrai o status de destino do detalhe do log', () => {
    expect(parseStatusChangeTarget('De "A fazer" para "Concluído"')).toBe('Concluído');
    expect(parseStatusChangeTarget('texto qualquer')).toBeNull();
    expect(parseStatusChangeTarget(undefined)).toBeNull();
  });
});

describe('resolveCompletion', () => {
  test('usa os campos gravados na tarefa', () => {
    const r = resolveCompletion(
      baseTask({ completedAt: NOW, completedById: 'u1', completedByName: 'Ana' }),
      [log({})]
    );
    expect(r).toEqual({ completedAt: NOW, completedById: 'u1', completedByName: 'Ana', source: 'task' });
  });

  test('tarefa legada: usa a mudança mais recente para o status atual no log', () => {
    const logs = [
      log({ createdAt: '2026-06-01T00:00:00.000Z', userId: 'u3', userName: 'Caio' }), // mais recente
      log({ createdAt: '2026-05-01T00:00:00.000Z' }),
      log({ taskId: 'outra', createdAt: '2026-07-01T00:00:00.000Z' }),
    ];
    const r = resolveCompletion(baseTask(), logs);
    expect(r).toEqual({
      completedAt: '2026-06-01T00:00:00.000Z',
      completedById: 'u3',
      completedByName: 'Caio',
      source: 'log',
    });
  });

  test('ignora logs de mudança para outro status e de outras ações', () => {
    const logs = [
      log({ details: 'De "Concluído" para "Em andamento"' }),
      log({ action: 'Alterou prioridade', details: 'De "Baixa" para "Concluído"' }),
    ];
    expect(resolveCompletion(baseTask(), logs).source).toBe('none');
  });

  test('comparação de status ignora maiúsculas/espaços', () => {
    const r = resolveCompletion(baseTask({ status: 'concluído ' }), [log({})]);
    expect(r.source).toBe('log');
  });

  test('campos nulos (tarefa reaberta e concluída de novo sem registro) caem no log', () => {
    const r = resolveCompletion(baseTask({ completedAt: null, completedById: null }), [log({})]);
    expect(r.source).toBe('log');
  });
});
