import React from 'react';
import { useNotifications } from '../../contexts/NotificationContext.tsx';
import { AppNotification } from '../../types/index.ts';
import {
  AlertTriangle,
  AtSign,
  Bell,
  Check,
  Clock,
  Inbox as InboxIcon,
  MessageSquare,
  Trash2,
  UserPlus,
  Workflow,
} from 'lucide-react';

interface InboxViewProps {
  onOpenNotification: (notification: AppNotification) => void;
}

// Ícone e cor por tipo de notificação (mesmos tipos do sistema de notificações existente)
const TYPE_META: Record<
  string,
  { icon: React.ComponentType<{ className?: string }>; iconBg: string; label: string }
> = {
  mention: { icon: AtSign, iconBg: 'bg-brand-600', label: 'Menção' },
  comment: { icon: MessageSquare, iconBg: 'bg-blue-500', label: 'Comentário' },
  assignment: { icon: UserPlus, iconBg: 'bg-emerald-500', label: 'Atribuição' },
  project_added: { icon: UserPlus, iconBg: 'bg-emerald-500', label: 'Projeto' },
  deadline_near: { icon: Clock, iconBg: 'bg-amber-500', label: 'Prazo próximo' },
  overdue: { icon: AlertTriangle, iconBg: 'bg-rose-500', label: 'Atrasada' },
  task_completed: { icon: Check, iconBg: 'bg-emerald-500', label: 'Concluída' },
  workflow: { icon: Workflow, iconBg: 'bg-brand-600', label: 'Fluxo de etapas' },
};

export const InboxView: React.FC<InboxViewProps> = ({ onOpenNotification }) => {
  const { notifications, unreadCount, markAsRead, markAllAsRead, deleteNotification, clearNotifications } =
    useNotifications();

  const unread = notifications.filter((n) => !n.read);
  const read = notifications.filter((n) => n.read);

  const renderItem = (n: AppNotification) => {
    const meta = TYPE_META[n.type] || { icon: Bell, iconBg: 'bg-slate-400', label: n.type };
    const Icon = meta.icon;
    const isMention = n.type === 'mention';

    return (
      <div
        key={n.id}
        onClick={() => {
          if (!n.read) markAsRead(n.id);
          onOpenNotification(n);
        }}
        className={`group flex items-start gap-3 p-4 rounded-xl border transition-colors cursor-pointer ${
          isMention
            ? 'border-brand-200 bg-brand-50/60 hover:bg-brand-50'
            : !n.read
            ? 'border-line bg-surface hover:bg-hover'
            : 'border-divider bg-surface-sunken/60 hover:bg-hover'
        }`}
      >
        <span
          className={`w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0 ${meta.iconBg}`}
        >
          <Icon className="w-4 h-4 text-white" />
        </span>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <p
              className={`text-sm leading-snug ${
                !n.read ? 'font-bold text-fg' : 'font-medium text-fg-muted'
              }`}
            >
              {n.title}
            </p>
            {isMention && (
              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-brand-100 text-brand-700 flex-shrink-0">
                Menção
              </span>
            )}
            {!n.read && <span className="w-2 h-2 rounded-full bg-brand-600 flex-shrink-0" />}
          </div>
          <p className="text-xs text-fg-subtle mt-0.5 leading-relaxed">{n.message}</p>
          <span className="text-[11px] text-fg-placeholder mt-1.5 block font-mono">
            {new Date(n.createdAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}
          </span>
        </div>

        <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity flex-shrink-0">
          {!n.read && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                markAsRead(n.id);
              }}
              title="Marcar como lida"
              className="p-1.5 text-fg-placeholder hover:text-brand-600 hover:bg-brand-100/60 rounded-full transition-colors"
            >
              <Check className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              deleteNotification(n.id);
            }}
            title="Excluir notificação"
            className="p-1.5 text-fg-placeholder hover:text-danger hover:bg-danger-soft rounded-full transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-6 max-w-3xl">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="ex-titulo flex items-center gap-2">
            <InboxIcon className="w-6 h-6 text-brand-600" />
            Caixa de Entrada
            {unreadCount > 0 && (
              <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-brand-100 text-brand-700">
                {unreadCount} não {unreadCount === 1 ? 'lida' : 'lidas'}
              </span>
            )}
          </h1>
          <p className="text-sm text-fg-muted mt-1">
            Notificações destinadas a você — menções, comentários e atualizações de tarefas.
          </p>
        </div>

        <div className="flex items-center gap-3 text-xs">
          {unreadCount > 0 && (
            <button
              type="button"
              onClick={markAllAsRead}
              className="font-semibold text-brand-600 hover:underline"
            >
              Marcar todas como lidas
            </button>
          )}
          {notifications.length > 0 && (
            <button
              type="button"
              onClick={clearNotifications}
              className="font-semibold text-fg-placeholder hover:text-danger"
            >
              Limpar tudo
            </button>
          )}
        </div>
      </div>

      {notifications.length === 0 ? (
        <div className="py-20 flex flex-col items-center justify-center text-center bg-surface border border-line rounded-2xl">
          <Bell className="w-10 h-10 text-slate-300 mb-3" />
          <p className="text-sm font-semibold text-fg-muted">Nenhuma notificação por aqui</p>
          <p className="text-xs text-fg-placeholder mt-1 max-w-xs">
            Você será avisado aqui quando alguém mencionar você ou atualizar tarefas relevantes.
          </p>
        </div>
      ) : (
        <>
          {/* Unread section */}
          <section className="space-y-3">
            <div className="flex items-center gap-2">
              <h2 className="text-xs font-bold text-fg-subtle uppercase tracking-wider">
                Não lidas
              </h2>
              <span className="text-[10px] font-bold px-1.5 py-0.2 rounded-full bg-brand-100 text-brand-700">
                {unread.length}
              </span>
            </div>
            {unread.length === 0 ? (
              <p className="text-xs text-fg-placeholder py-2">Tudo em dia por aqui!</p>
            ) : (
              <div className="space-y-2">{unread.map(renderItem)}</div>
            )}
          </section>

          {/* Read section */}
          <section className="space-y-3">
            <h2 className="text-xs font-bold text-fg-subtle uppercase tracking-wider">Lidas</h2>
            {read.length === 0 ? (
              <p className="text-xs text-fg-placeholder py-2">Nenhuma notificação lida ainda.</p>
            ) : (
              <div className="space-y-2">{read.map(renderItem)}</div>
            )}
          </section>
        </>
      )}
    </div>
  );
};
