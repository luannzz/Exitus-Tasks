import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AppNotification } from '../types/index.ts';
import { dbService } from '../firebase/dbService.ts';
import { useAuth } from './AuthContext.tsx';

interface Toast {
  id: string;
  message: string;
  type: 'success' | 'error' | 'info';
}

interface NotificationContextType {
  notifications: AppNotification[];
  unreadCount: number;
  toasts: Toast[];
  markAsRead: (id: string) => Promise<void>;
  markAllAsRead: () => Promise<void>;
  deleteNotification: (id: string) => Promise<void>;
  clearNotifications: () => Promise<void>;
  showToast: (message: string, type?: 'success' | 'error' | 'info') => void;
  removeToast: (id: string) => void;
  // Usado pelo WorkspaceContext para informar quais workspaces o usuário
  // atualmente acessa, permitindo filtrar notificações órfãs (ex.: de
  // workspaces já excluídos) sem que o NotificationContext precise depender
  // do WorkspaceContext (que é montado abaixo dele na árvore).
  syncAccessibleWorkspaces: (workspaceIds: string[]) => void;
  // Usado pelo AppContent (que tem acesso à navegação real do app) para
  // registrar o que fazer quando o usuário clica em uma notificação nativa
  // do navegador — normalmente abrir a tarefa relacionada.
  registerOpenHandler: (handler: (notification: AppNotification) => void) => void;
}

const NotificationContext = createContext<NotificationContextType | undefined>(undefined);

export const NotificationProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const [rawNotifications, setRawNotifications] = useState<AppNotification[]>([]);
  // `null` = ainda não sabemos os workspaces acessíveis (não filtra, para
  // evitar esconder notificações válidas durante o carregamento inicial).
  const [accessibleWorkspaceIds, setAccessibleWorkspaceIds] = useState<Set<string> | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const openHandlerRef = useRef<((notification: AppNotification) => void) | null>(null);
  const seenIdsRef = useRef<Set<string> | null>(null);
  const askedPermissionRef = useRef(false);

  useEffect(() => {
    if (!user) {
      setRawNotifications([]);
      setAccessibleWorkspaceIds(null);
      seenIdsRef.current = null;
      return;
    }

    // Pede permissão do navegador uma única vez: se já foi concedida ou
    // negada anteriormente, o próprio navegador nunca mostra o prompt de
    // novo (Notification.permission deixa de ser 'default'), então isto
    // nunca interrompe o usuário repetidamente.
    if (
      !askedPermissionRef.current &&
      typeof window !== 'undefined' &&
      'Notification' in window &&
      Notification.permission === 'default'
    ) {
      askedPermissionRef.current = true;
      Notification.requestPermission().catch(() => {});
    }

    // Assina as notificações do usuário em tempo real, então novas notificações
    // (ex.: menções em comentários) aparecem sem precisar recarregar a página.
    const unsubscribe = dbService.subscribeToNotifications(user.uid, (list) => {
      // Dispara um alerta nativo do navegador para menções que chegaram
      // DEPOIS da carga inicial desta assinatura, e só quando a aba do
      // TaskFlow está em segundo plano (o toast in-app já cobre o caso de
      // aba em primeiro plano). `seenIdsRef` começa `null` propositalmente:
      // na primeira chamada (carga inicial) apenas registramos o que já
      // existe, sem notificar — senão toda menção não lida já existente
      // dispararia um alerta a cada reload/login.
      if (seenIdsRef.current) {
        const newMentions = list.filter(
          (n) => n.type === 'mention' && !n.read && !seenIdsRef.current!.has(n.id)
        );
        if (newMentions.length > 0 && typeof document !== 'undefined' && document.hidden) {
          newMentions.forEach((n) => showBrowserNotification(n, openHandlerRef));
        }
      }
      seenIdsRef.current = new Set(list.map((n) => n.id));
      setRawNotifications(list);
    });

    return () => unsubscribe();
  }, [user]);

  // Estável (useCallback) e sem efeito quando os ids não mudam: o
  // WorkspaceContext chama isto num useEffect que depende desta função. Se ela
  // mudasse a cada render, ou se cada chamada gravasse um Set novo, os dois
  // provedores renderizariam um ao outro sem parar ("Maximum update depth").
  const syncAccessibleWorkspaces = useCallback((workspaceIds: string[]) => {
    setAccessibleWorkspaceIds((prev) =>
      prev && prev.size === workspaceIds.length && workspaceIds.every((id) => prev.has(id))
        ? prev
        : new Set(workspaceIds)
    );
  }, []);

  const registerOpenHandler = useCallback((handler: (notification: AppNotification) => void) => {
    openHandlerRef.current = handler;
  }, []);

  // Notificações são sempre atreladas a um workspace (AppNotification.workspaceId
  // é obrigatório). Uma vez que sabemos quais workspaces o usuário acessa hoje,
  // escondemos as que apontam para um workspace ao qual ele não tem mais acesso
  // (excluído, ou removido como membro) — são notificações inválidas, não dados
  // "escondidos sem motivo": o workspace/tarefa por trás delas não existe mais
  // para este usuário.
  const notifications =
    accessibleWorkspaceIds === null
      ? rawNotifications
      : rawNotifications.filter((n) => accessibleWorkspaceIds.has(n.workspaceId));

  const markAsRead = async (id: string) => {
    await dbService.markNotificationAsRead(id);
    setRawNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
  };

  const markAllAsRead = async () => {
    if (!user) return;
    await dbService.markAllNotificationsAsRead(user.uid);
    setRawNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
  };

  const deleteNotification = async (id: string) => {
    setRawNotifications((prev) => prev.filter((n) => n.id !== id));
    await dbService.deleteNotification(id);
  };

  const clearNotifications = async () => {
    if (!user) return;
    setRawNotifications([]);
    await dbService.clearNotifications(user.uid);
  };

  const showToast = (message: string, type: 'success' | 'error' | 'info' = 'success') => {
    const id = 'toast_' + Date.now() + '_' + Math.random().toString(36).substring(2, 5);
    setToasts((prev) => [...prev, { id, message, type }]);
    setTimeout(() => {
      removeToast(id);
    }, 4000);
  };

  const removeToast = (id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  };

  const unreadCount = notifications.filter((n) => !n.read).length;

  return (
    <NotificationContext.Provider
      value={{
        notifications,
        unreadCount,
        toasts,
        markAsRead,
        markAllAsRead,
        deleteNotification,
        clearNotifications,
        showToast,
        removeToast,
        syncAccessibleWorkspaces,
        registerOpenHandler,
      }}
    >
      {children}
      {/* Toast Notification Container */}
      {/* Alertas do Exitus DS: cartão branco, ícone em contêiner tonal, texto Grafite */}
      <div className="fixed bottom-4 left-4 right-4 sm:left-auto sm:bottom-5 sm:right-5 z-50 flex flex-col gap-2 pointer-events-none sm:max-w-sm sm:w-full">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            role="status"
            className="pointer-events-auto flex items-start gap-3 pl-3.5 pr-2.5 py-3 rounded-[18px] bg-white border border-slate-200 shadow-lg text-sm font-semibold text-slate-900 transition-all transform translate-y-0"
          >
            <span
              aria-hidden="true"
              className={`w-8 h-8 rounded-[10px] grid place-items-center shrink-0 text-[15px] font-extrabold ${
                toast.type === 'success'
                  ? 'bg-emerald-50 text-emerald-600'
                  : toast.type === 'error'
                  ? 'bg-rose-50 text-rose-600'
                  : 'bg-brand-100 text-brand-600'
              }`}
            >
              {toast.type === 'success' ? '✓' : toast.type === 'error' ? '!' : 'i'}
            </span>
            <span className="flex-1 self-center leading-snug">{toast.message}</span>
            <button
              onClick={() => removeToast(toast.id)}
              aria-label="Fechar aviso"
              className="w-7 h-7 grid place-items-center shrink-0 text-slate-500 hover:text-slate-900 hover:bg-slate-100 text-xs rounded-full"
            >
              ✕
            </button>
          </div>
        ))}
      </div>
    </NotificationContext.Provider>
  );
};

// Mostra um alerta nativo do navegador (Web Notifications API) para uma menção
// recebida enquanto a aba está em segundo plano. Não usa Push Notifications
// (isso exigiria service worker + backend dedicados): a notificação só existe
// enquanto esta aba/página continuar aberta, o que já atende ao pedido de
// "aba aberta mas em segundo plano".
function showBrowserNotification(
  notification: AppNotification,
  openHandlerRef: React.RefObject<((notification: AppNotification) => void) | null>
) {
  if (typeof window === 'undefined' || !('Notification' in window) || Notification.permission !== 'granted') {
    return;
  }
  try {
    const browserNotif = new Notification('Você foi mencionado em uma tarefa', {
      body: notification.message,
      tag: notification.id, // evita duplicar caso o mesmo evento dispare mais de uma vez
    });
    browserNotif.onclick = () => {
      window.focus();
      openHandlerRef.current?.(notification);
      browserNotif.close();
    };
  } catch (err) {
    console.warn('TaskFlow: Não foi possível exibir a notificação do navegador:', err);
  }
}

export const useNotifications = () => {
  const ctx = useContext(NotificationContext);
  if (!ctx) throw new Error('useNotifications must be used within NotificationProvider');
  return ctx;
};
