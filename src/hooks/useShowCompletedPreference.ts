import { useCallback, useEffect, useState } from 'react';

// Preferência "Mostrar concluídas" do Kanban e da Lista (P-003).
// Só controla a exibição: nenhuma tarefa é alterada, arquivada ou removida.
// Individual por usuário (chave inclui o uid) e lembrada entre acessos no
// mesmo navegador. Padrão: ativada.
const STORAGE_PREFIX = 'prisma_show_completed_';

export function showCompletedStorageKey(uid: string | null | undefined): string {
  return STORAGE_PREFIX + (uid || 'anon');
}

export function readShowCompleted(uid: string | null | undefined): boolean {
  try {
    return localStorage.getItem(showCompletedStorageKey(uid)) !== 'false';
  } catch {
    return true;
  }
}

export function useShowCompletedPreference(uid: string | null | undefined): [boolean, (value: boolean) => void] {
  const [showCompleted, setShowCompletedState] = useState<boolean>(() => readShowCompleted(uid));

  // Troca de usuário na mesma sessão: carrega a preferência do novo usuário.
  useEffect(() => {
    setShowCompletedState(readShowCompleted(uid));
  }, [uid]);

  const setShowCompleted = useCallback(
    (value: boolean) => {
      setShowCompletedState(value);
      try {
        localStorage.setItem(showCompletedStorageKey(uid), String(value));
      } catch {
        // Sem armazenamento disponível: a preferência vale só nesta sessão.
      }
    },
    [uid]
  );

  return [showCompleted, setShowCompleted];
}
