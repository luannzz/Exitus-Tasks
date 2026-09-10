import { DEFAULT_TASK_STATUSES, TaskStatus } from '../types/index.ts';

// Último status padrão do sistema: deve permanecer sempre como a última coluna/opção.
const DONE_STATUS = DEFAULT_TASK_STATUSES[DEFAULT_TASK_STATUSES.length - 1];

/**
 * Compõe a lista de status disponíveis (colunas do Kanban, filtro da Lista, opções do
 * StatusSelect), combinando, nesta ordem e sem duplicados (comparação case-insensitive):
 *  1. status padrão do sistema, exceto o status final ("Concluído"), que é fixado por último;
 *  2. status personalizados cadastrados no workspace, na ordem em que foram criados;
 *  3. status já usados em tarefas mas ainda sem registro no workspace (fallback).
 */
export function composeTaskStatuses(
  customStatuses: { name: string }[],
  tasks: { status: TaskStatus }[] = []
): TaskStatus[] {
  const seen = new Set<string>();
  const ordered: TaskStatus[] = [];

  const add = (name: string | undefined | null) => {
    const trimmed = name?.trim();
    if (!trimmed) return;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    ordered.push(trimmed);
  };

  DEFAULT_TASK_STATUSES.forEach((s) => {
    if (s.toLowerCase() !== DONE_STATUS.toLowerCase()) add(s);
  });
  customStatuses.forEach((s) => add(s.name));
  tasks.forEach((t) => add(t.status));

  const doneIndex = ordered.findIndex((s) => s.toLowerCase() === DONE_STATUS.toLowerCase());
  if (doneIndex !== -1) ordered.splice(doneIndex, 1);
  ordered.push(DONE_STATUS);

  return ordered;
}
