/**
 * Regras das sprints (P-006). `bun test src/utils/sprints.test.ts`
 */
import { describe, test, expect } from 'bun:test';
import type { Sprint, Task } from '../types/index.ts';
import {
  canManageSprint,
  checkSprintLifecycle,
  formatSprintPeriod,
  isSprintPastEnd,
  planLinkTasks,
  planTransferTasks,
  planUnlinkTask,
  sprintMetrics,
  sprintPhase,
  todayKey,
  validateSprintInput,
  type SprintActor,
} from './sprints.ts';

const sprint = (over: Partial<Sprint> = {}): Sprint => ({
  id: 'sp1',
  workspaceId: 'ws',
  name: 'Sprint 50',
  description: '',
  startDate: '2026-12-07',
  endDate: '2026-12-11',
  creatorId: 'ana',
  creatorName: 'Ana',
  participantIds: ['bia'],
  projectIds: ['mkt'],
  closedAt: null,
  createdAt: '2026-12-01T00:00:00Z',
  ...over,
});
const task = (over: Partial<Task> = {}): Task => ({
  id: 't1', workspaceId: 'ws', projectId: 'mkt', title: 'Post', description: '', creatorId: 'ana',
  collaboratorIds: [], status: 'A fazer', priority: 'Média', createdAt: '', tags: [],
  subtasksCount: 0, completedSubtasksCount: 0, progress: 0, ...over,
});
const actor = (uid: string, role: SprintActor['role'] = 'Member'): SprintActor => ({ uid, name: uid.toUpperCase(), role });
const isDone = (t: Task) => t.status === 'Concluído';

describe('fase e período (S7)', () => {
  test('planejada antes do início, em andamento a partir dele, encerrada com closedAt', () => {
    expect(sprintPhase(sprint(), '2026-12-06')).toBe('planned');
    expect(sprintPhase(sprint(), '2026-12-07')).toBe('active');
    expect(sprintPhase(sprint(), '2026-12-20')).toBe('active');
    expect(sprintPhase(sprint({ closedAt: '2026-12-11T18:00:00Z' }), '2026-12-08')).toBe('closed');
  });

  test('passou do fim sem encerrar', () => {
    expect(isSprintPastEnd(sprint(), '2026-12-11')).toBe(false);
    expect(isSprintPastEnd(sprint(), '2026-12-12')).toBe(true);
    expect(isSprintPastEnd(sprint({ closedAt: 'x' }), '2026-12-12')).toBe(false);
  });

  test('todayKey usa o dia local', () => {
    expect(todayKey(new Date(2026, 11, 11, 23, 30))).toBe('2026-12-11');
  });

  test('período legível', () => {
    expect(formatSprintPeriod(sprint())).toBe('07/12 – 11/12');
    expect(formatSprintPeriod(sprint({ startDate: '2026-12-28', endDate: '2027-01-02' }))).toBe('28/12/2026 – 02/01/2027');
  });
});

describe('permissões (S3)', () => {
  test('criador, Admin e Owner organizam; participante, outro membro e Viewer não', () => {
    expect(canManageSprint(sprint(), actor('ana'))).toBe(true);
    expect(canManageSprint(sprint(), actor('adm', 'Admin'))).toBe(true);
    expect(canManageSprint(sprint(), actor('own', 'Owner'))).toBe(true);
    expect(canManageSprint(sprint(), actor('bia'))).toBe(false);
    expect(canManageSprint(sprint(), actor('caio'))).toBe(false);
    expect(canManageSprint(sprint(), actor('ana', 'Viewer'))).toBe(false);
  });

  test('encerrar duas vezes ou reabrir sprint aberta é conflito', () => {
    expect(checkSprintLifecycle(sprint({ closedAt: 'x' }), actor('ana'), 'close')?.code).toBe('conflict');
    expect(checkSprintLifecycle(sprint(), actor('ana'), 'reopen')?.code).toBe('conflict');
    expect(checkSprintLifecycle(sprint(), actor('bia'), 'close')?.code).toBe('forbidden');
    expect(checkSprintLifecycle(sprint(), actor('ana'), 'close')).toBeNull();
  });
});

describe('validação dos campos', () => {
  const ctx = { memberIds: new Set(['ana', 'bia']), projectIds: new Set(['mkt', 'com']) };
  const base = { name: ' Sprint 51 ', startDate: '2026-12-14', endDate: '2026-12-18', participantIds: ['bia', 'bia'], projectIds: ['mkt'] };

  test('normaliza nome e remove duplicados', () => {
    const r = validateSprintInput(base, ctx);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value).toMatchObject({ name: 'Sprint 51', participantIds: ['bia'], projectIds: ['mkt'], description: '' });
  });

  test('recusa sem nome, datas invertidas, sem projeto e ids de fora do workspace', () => {
    expect(validateSprintInput({ ...base, name: ' ' }, ctx).ok).toBe(false);
    expect(validateSprintInput({ ...base, endDate: '2026-12-13' }, ctx).ok).toBe(false);
    expect(validateSprintInput({ ...base, projectIds: [] }, ctx).ok).toBe(false);
    expect(validateSprintInput({ ...base, participantIds: ['intruso'] }, ctx).ok).toBe(false);
    expect(validateSprintInput({ ...base, projectIds: ['outro_ws'] }, ctx).ok).toBe(false);
    expect(validateSprintInput({ ...base, startDate: '14/12/2026' }, ctx).ok).toBe(false);
  });
});

describe('vínculos (S1, S2, S4, S5, S6)', () => {
  test('adicionar grava o vínculo, registra no histórico e inclui projeto novo', () => {
    const plan = planLinkTasks(sprint(), [task(), task({ id: 't2', projectId: 'com' })], actor('ana'), { today: '2026-12-08' });
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan).toMatchObject({ taskIds: ['t1', 't2'], sprintId: 'sp1', addProjectIds: ['com'] });
    expect(plan.logs[0]).toMatchObject({ taskId: 't1', action: 'Adicionou à sprint' });
  });

  test('tarefa já nesta sprint é ignorada (idempotente); em outra sprint é conflito', () => {
    const same = planLinkTasks(sprint(), [task({ sprintId: 'sp1' })], actor('ana'));
    expect(same.ok && same.taskIds).toEqual([]);
    const other = planLinkTasks(sprint(), [task({ sprintId: 'sp0' })], actor('ana'), { sprintNameOf: () => 'Sprint 49' });
    expect(other.ok).toBe(false);
    if (other.ok === false) {
      expect(other.code).toBe('conflict');
      expect(other.message).toContain('Sprint 49');
    }
  });

  test('não adiciona em sprint encerrada, de outro workspace ou sem permissão', () => {
    expect(planLinkTasks(sprint({ closedAt: 'x' }), [task()], actor('ana')).ok).toBe(false);
    expect(planLinkTasks(sprint(), [task({ workspaceId: 'outro' })], actor('ana')).ok).toBe(false);
    expect(planLinkTasks(sprint(), [task()], actor('bia')).ok).toBe(false);
  });

  test('remover só limpa o vínculo da tarefa daquela sprint', () => {
    const plan = planUnlinkTask(sprint(), task({ sprintId: 'sp1' }), actor('ana'));
    expect(plan.ok && plan).toMatchObject({ taskIds: ['t1'], sprintId: null });
    expect(planUnlinkTask(sprint(), task({ sprintId: 'sp0' }), actor('ana')).ok).toBe(false);
  });

  test('transferir move só pendências, para sprint aberta, com permissão nas duas', () => {
    const from = sprint();
    const to = sprint({ id: 'sp2', name: 'Sprint 51', projectIds: [] });
    const t = task({ sprintId: 'sp1' });
    const plan = planTransferTasks(from, to, [t], actor('ana'), isDone, { today: '2026-12-11' });
    expect(plan.ok && plan).toMatchObject({ taskIds: ['t1'], sprintId: 'sp2', addProjectIds: ['mkt'] });

    expect(planTransferTasks(from, to, [task({ sprintId: 'sp1', status: 'Concluído' })], actor('ana'), isDone).ok).toBe(false);
    expect(planTransferTasks(from, sprint({ id: 'sp2', closedAt: 'x' }), [t], actor('ana'), isDone).ok).toBe(false);
    expect(planTransferTasks(from, from, [t], actor('ana'), isDone).ok).toBe(false);
    expect(planTransferTasks(from, sprint({ id: 'sp2', creatorId: 'caio' }), [t], actor('ana'), isDone).ok).toBe(false);
    expect(planTransferTasks(from, to, [task({ sprintId: 'sp9' })], actor('ana'), isDone).ok).toBe(false);
  });
});

describe('indicadores', () => {
  test('progresso, pendentes e atrasadas vêm das tarefas reais', () => {
    const tasks = [
      task({ status: 'Concluído' }),
      task({ id: 't2', dueDate: '2026-12-10' }),
      task({ id: 't3', dueDate: '2026-12-11' }),
      task({ id: 't4' }),
    ];
    expect(sprintMetrics(tasks, isDone, new Date(2026, 11, 11, 15))).toEqual({
      total: 4, done: 1, pending: 3, overdue: 1, progress: 25,
    });
    expect(sprintMetrics([], isDone).progress).toBe(0);
  });
});
