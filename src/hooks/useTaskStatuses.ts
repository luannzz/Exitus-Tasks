import { useMemo } from 'react';
import { useWorkspace } from '../contexts/WorkspaceContext.tsx';
import { StatusItem } from '../types/index.ts';
import {
  findStatus,
  getDoneStatus,
  getInitialStatus,
  resolveProjectStatuses,
  statusKey,
} from '../utils/statusUtils.ts';

type TaskLike = { status: string; projectId?: string };

function scopeOf(list: StatusItem[]) {
  return {
    list,
    names: list.map((s) => s.name),
    doneStatus: getDoneStatus(list),
    initialStatus: getInitialStatus(list),
    isDone: (status: string | undefined | null) => !!findStatus(list, status)?.isDone,
    colorOf: (status: string | undefined | null) => findStatus(list, status)?.color,
  };
}

export type ProjectStatusScope = ReturnType<typeof scopeOf>;

// Fonte única dos status de tarefa na UI. Os status são POR PROJETO: ordem das
// colunas e papéis especiais (conclusão/inicial) vêm da lista do projeto da
// tarefa, derivados dos marcadores isDone/isDefault — nunca do nome.
//
// Visão do workspace (telas com vários projetos: dashboard, minhas tarefas,
// busca...): `names` é a união dos nomes de todos os projetos (para filtros);
// decisões por tarefa usam isTaskDone/taskColor/forProject, que resolvem cada
// tarefa na lista do próprio projeto.
export function useTaskStatuses() {
  const { statuses, tasks, projects, activeWorkspace } = useWorkspace();
  const workspaceId = activeWorkspace?.id || '';

  return useMemo(() => {
    const cache = new Map<string, ProjectStatusScope>();
    const forProject = (projectId: string | undefined): ProjectStatusScope => {
      const key = projectId || '';
      let scope = cache.get(key);
      if (!scope) {
        scope = scopeOf(resolveProjectStatuses(statuses, tasks, workspaceId, key));
        cache.set(key, scope);
      }
      return scope;
    };

    const projectIds = Array.from(new Set([...projects.map((p) => p.id), ...tasks.map((t) => t.projectId)]));
    const seen = new Set<string>();
    const union: StatusItem[] = [];
    projectIds.forEach((pid) =>
      forProject(pid).list.forEach((s) => {
        const k = statusKey(s.name);
        if (seen.has(k)) return;
        seen.add(k);
        union.push(s);
      })
    );

    return {
      names: union.map((s) => s.name),
      forProject,
      isTaskDone: (task: TaskLike | undefined | null) => !!task && forProject(task.projectId).isDone(task.status),
      taskColor: (task: TaskLike | undefined | null) => (task ? forProject(task.projectId).colorOf(task.status) : undefined),
    };
  }, [statuses, tasks, projects, workspaceId]);
}

// Status de UM projeto (Kanban, formulários, seletor de status...).
export function useProjectStatuses(projectId: string | undefined): ProjectStatusScope {
  const { forProject } = useTaskStatuses();
  return useMemo(() => forProject(projectId), [forProject, projectId]);
}
