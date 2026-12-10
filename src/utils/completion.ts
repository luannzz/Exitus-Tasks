import type { ActivityLog, Task } from '../types/index.ts';
import { statusKey } from './statusUtils.ts';

type CompletionFields = Pick<Task, 'completedAt' | 'completedById' | 'completedByName'>;

/**
 * Campos de conclusão a gravar junto com uma mudança de status.
 * - Entrou no status de conclusão: registra data e autor.
 * - Saiu do status de conclusão (reaberta): limpa os campos (null), tirando a
 *   tarefa do histórico até ser concluída de novo.
 * - Sem mudança de "concluída": nada a gravar.
 */
export function completionPatch(
  wasDone: boolean,
  willBeDone: boolean,
  author: { uid: string; displayName: string } | null | undefined,
  now: string = new Date().toISOString()
): CompletionFields {
  if (!wasDone && willBeDone) {
    return {
      completedAt: now,
      completedById: author?.uid ?? null,
      completedByName: author?.displayName ?? null,
    };
  }
  if (wasDone && !willBeDone) {
    return { completedAt: null, completedById: null, completedByName: null };
  }
  return {};
}

export interface ResolvedCompletion {
  completedAt: string | null;
  completedById: string | null;
  completedByName: string | null;
  // 'task': gravado na própria tarefa; 'log': inferido do log de atividades
  // (tarefas concluídas antes do registro existir); 'none': sem informação.
  source: 'task' | 'log' | 'none';
}

// Extrai o status de destino do detalhe gravado por _describeTaskChanges:
// `De "<anterior>" para "<novo>"`.
export function parseStatusChangeTarget(details: string | undefined): string | null {
  const match = /para "([^"]*)"\s*$/.exec(details || '');
  return match ? match[1] : null;
}

/**
 * Data/autor da conclusão de uma tarefa concluída. Usa os campos gravados na
 * tarefa e, na ausência deles, a mudança de status mais recente para o status
 * atual registrada no log de atividades. Não altera dados.
 *
 * `logsNewestFirst` deve conter os logs da tarefa (ou do workspace) ordenados
 * do mais recente para o mais antigo.
 */
export function resolveCompletion(task: Task, logsNewestFirst: ActivityLog[] = []): ResolvedCompletion {
  if (task.completedAt) {
    return {
      completedAt: task.completedAt,
      completedById: task.completedById ?? null,
      completedByName: task.completedByName ?? null,
      source: 'task',
    };
  }

  const current = statusKey(task.status);
  const log = logsNewestFirst.find(
    (l) =>
      l.taskId === task.id &&
      l.action === 'Alterou status' &&
      statusKey(parseStatusChangeTarget(l.details)) === current
  );
  if (log) {
    return {
      completedAt: log.createdAt,
      completedById: log.userId || null,
      completedByName: log.userName || null,
      source: 'log',
    };
  }

  return { completedAt: null, completedById: null, completedByName: null, source: 'none' };
}
