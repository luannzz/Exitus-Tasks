import type { WorkspaceMember } from '../types';

/**
 * Nome atual de um membro do workspace. Tarefas, subtarefas e projetos guardam
 * uma cópia do nome (assigneeName, creatorName, leadName) do momento em que
 * foram salvos; para refletir renomeações, exibe o nome atual do membro e só
 * usa a cópia salva quando o membro não está mais no workspace.
 */
export function resolveMemberName(
  members: WorkspaceMember[],
  userId: string | undefined,
  storedName: string | undefined
): string | undefined {
  const current = userId ? members.find((m) => m.userId === userId)?.displayName?.trim() : undefined;
  return current || storedName;
}
