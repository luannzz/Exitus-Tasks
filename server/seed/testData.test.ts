import { describe, expect, test } from 'bun:test';
import { buildSeedData, SEED_USERS, SEED_WORKSPACE_ID } from './testData';
import { isAllowedEmail } from '../../src/utils/emailDomain';
import { isDoneStatus } from '../../src/utils/statusUtils';
import { validateWorkflowConfig } from '../../src/utils/workflow';

const uids = Object.fromEntries(SEED_USERS.map((u) => [u.key, `uid_${u.key}`]));
const NOW = new Date('2026-12-10T12:00:00.000Z');
const data = buildSeedData(uids, NOW);

describe('dados de teste (seed)', () => {
  test('usuários fictícios no domínio permitido, com todos os papéis do workspace', () => {
    expect(SEED_USERS.every((u) => isAllowedEmail(u.email))).toBe(true);
    expect(new Set(SEED_USERS.map((u) => u.role))).toEqual(new Set(['Owner', 'Admin', 'Member', 'Viewer']));
  });

  test('membros seguem o id `${workspaceId}_${uid}` exigido pelas regras do Firestore', () => {
    data.members.forEach((m) => expect(m.id).toBe(`${SEED_WORKSPACE_ID}_${m.userId}`));
    expect(data.workspace.ownerId).toBe('uid_ana');
  });

  test('cada tarefa usa um status existente do próprio projeto', () => {
    data.tasks.forEach((t) => {
      const names = data.statuses.filter((s) => s.projectId === t.projectId).map((s) => s.name);
      expect(names).toContain(t.status);
    });
  });

  test('concluídas têm registro de conclusão; abertas não', () => {
    data.tasks.forEach((t) => {
      const done = isDoneStatus(
        data.statuses.filter((s) => s.projectId === t.projectId),
        t.status
      );
      if (done) {
        expect(t.completedAt).toBeTruthy();
        expect(t.completedById).toBeTruthy();
      } else {
        expect(t.completedAt).toBeUndefined();
      }
    });
    expect(data.tasks.some((t) => t.status === 'Concluído')).toBe(true);
  });

  test('contadores de subtarefas e progresso batem com as subtarefas geradas', () => {
    data.tasks.forEach((t) => {
      const subs = data.subtasks.filter((s) => s.taskId === t.id);
      expect(t.subtasksCount).toBe(subs.length);
      expect(t.completedSubtasksCount).toBe(subs.filter((s) => s.status === 'Concluído').length);
    });
  });

  test('cobre os casos usados nos testes: sem responsável, atrasada e vários projetos', () => {
    expect(data.tasks.some((t) => !t.assigneeId)).toBe(true);
    expect(data.tasks.some((t) => t.dueDate && t.dueDate < '2026-12-10' && t.status !== 'Concluído')).toBe(true);
    expect(data.projects.map((p) => p.name)).toEqual(['Marketing', 'Comercial', 'Tráfego']);
  });

  test('IDs únicos (rodar de novo sobrescreve os mesmos documentos)', () => {
    const ids = [...data.tasks, ...data.subtasks, ...data.statuses, ...data.comments, ...data.activityLogs].map(
      (d) => d.id
    );
    expect(new Set(ids).size).toBe(ids.length);
    expect(buildSeedData(uids, NOW)).toEqual(data);
  });

  test('todos os documentos pertencem ao workspace de teste', () => {
    [...data.members, ...data.projects, ...data.statuses, ...data.tasks, ...data.subtasks].forEach((d) =>
      expect(d.workspaceId).toBe(SEED_WORKSPACE_ID)
    );
  });

  test('fluxos de etapas do Marketing são válidos e usa só quem pode editar', () => {
    expect(data.projectWorkflows).toHaveLength(2);
    const writerIds = new Set(data.members.filter((m) => m.role !== 'Viewer').map((m) => m.userId));
    for (const wf of data.projectWorkflows) {
      expect(wf.workspaceId).toBe(SEED_WORKSPACE_ID);
      expect(validateWorkflowConfig(wf, { writerIds, hasDoneStatus: true })).toEqual([]);
    }
  });
});
