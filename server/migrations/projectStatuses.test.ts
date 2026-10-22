/**
 * Testes do plano da migração para status por projeto: só adiciona documentos
 * de projetos ainda não inicializados, preservando a lista que cada um exibe.
 * `bun test server/migrations/projectStatuses.test.ts`
 */
import { describe, test, expect } from 'bun:test';
import type { Project, StatusItem, Task } from '../../src/types';
import { resolveProjectStatuses, resolveTaskStatuses } from '../../src/utils/statusUtils';
import { planProjectStatusMigration } from './projectStatuses';

const WS = 'ws_mig';
const project = (id: string): Project =>
  ({ id, workspaceId: WS, name: id, description: '', color: '#000', leadId: 'u', memberIds: [], status: 'Planejamento', priority: 'Média', createdAt: '' }) as Project;
const task = (id: string, projectId: string, status: string): Task => ({ id, workspaceId: WS, projectId, status }) as Task;
const legacy: StatusItem[] = [
  { id: 'l1', workspaceId: WS, name: 'A fazer', color: '#1', order: 0, isDefault: true },
  { id: 'l2', workspaceId: WS, name: 'Personalizado', color: '#2', order: 1 },
  { id: 'l3', workspaceId: WS, name: 'Concluído', color: '#3', order: 2, isDone: true },
];

describe('planProjectStatusMigration', () => {
  test('copia para cada projeto exatamente a lista que ele já exibe (legado + status das próprias tarefas)', () => {
    const tasks = [task('t1', 'p1', 'Aguardando'), task('t2', 'p2', 'Concluído')];
    const [p1, p2] = planProjectStatusMigration([project('p1'), project('p2')], legacy, tasks);

    // O que o quadro mostrava antes da separação por projeto, filtrado ao projeto
    const before = resolveTaskStatuses(legacy, tasks, WS).map((s) => s.name);
    expect(before).toContain('Aguardando');
    expect(p1.writes.map((w) => w.name)).toEqual(['A fazer', 'Personalizado', 'Concluído', 'Aguardando']);
    expect(p2.writes.map((w) => w.name)).toEqual(['A fazer', 'Personalizado', 'Concluído']);
    expect(p1.writes.every((w) => w.projectId === 'p1' && w.workspaceId === WS)).toBe(true);
    expect(p1.writes.find((w) => w.isDone)?.name).toBe('Concluído');
    expect(p1.writes.find((w) => w.isDefault)?.name).toBe('A fazer');
  });

  test('após aplicar, a lista resolvida do projeto não muda', () => {
    const tasks = [task('t1', 'p1', 'Aguardando')];
    const [plan] = planProjectStatusMigration([project('p1')], legacy, tasks);
    const before = resolveProjectStatuses(legacy, tasks, WS, 'p1');
    const after = resolveProjectStatuses([...legacy, ...plan.writes], tasks, WS, 'p1');
    expect(after).toEqual(before);
  });

  test('ignora projetos já inicializados e nunca planeja escrita na lista legada', () => {
    const own: StatusItem = { id: 'o1', workspaceId: WS, projectId: 'p1', name: 'Meu', color: '#0', order: 0 };
    const [p1, p2] = planProjectStatusMigration([project('p1'), project('p2')], [...legacy, own], []);
    expect(p1.alreadyInitialized).toBe(true);
    expect(p1.writes).toHaveLength(0);
    expect(p2.writes.every((w) => w.projectId === 'p2' && !legacy.some((l) => l.id === w.id))).toBe(true);
  });
});
