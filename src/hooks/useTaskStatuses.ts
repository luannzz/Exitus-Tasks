import { useMemo } from 'react';
import { useWorkspace } from '../contexts/WorkspaceContext.tsx';
import { findStatus, getDoneStatus, getInitialStatus, resolveTaskStatuses } from '../utils/statusUtils.ts';

// Fonte única dos status de tarefa na UI: ordem das colunas e papéis especiais
// (conclusão/inicial) derivados dos marcadores isDone/isDefault — nunca do nome.
export function useTaskStatuses() {
  const { statuses, tasks, activeWorkspace } = useWorkspace();

  return useMemo(() => {
    const list = resolveTaskStatuses(statuses, tasks, activeWorkspace?.id || '');
    return {
      list,
      names: list.map((s) => s.name),
      doneStatus: getDoneStatus(list),
      initialStatus: getInitialStatus(list),
      isDone: (status: string | undefined | null) => !!findStatus(list, status)?.isDone,
      colorOf: (status: string | undefined | null) => findStatus(list, status)?.color,
    };
  }, [statuses, tasks, activeWorkspace?.id]);
}
