import React, { useEffect, useRef, useState } from 'react';
import { useAuth } from '../../contexts/AuthContext.tsx';
import { useNotifications } from '../../contexts/NotificationContext.tsx';
import { Avatar } from '../ui/Avatar.tsx';
import { AppNotification } from '../../types/index.ts';
import {
  Search,
  Bell,
  Plus,
  Check,
  Trash2,
  LogOut,
  Moon,
  ExternalLink,
  Sparkles,
  Menu,
  X,
} from 'lucide-react';
import { useTheme } from '../../hooks/useTheme.ts';

interface HeaderProps {
  onOpenGlobalSearch: () => void;
  onOpenNewTaskModal: () => void;
  onToggleMobileSidebar: () => void;
  onOpenNotification: (notification: AppNotification) => void;
}

export const Header: React.FC<HeaderProps> = ({
  onOpenGlobalSearch,
  onOpenNewTaskModal,
  onToggleMobileSidebar,
  onOpenNotification,
}) => {
  const { user, signOut } = useAuth();
  const {
    notifications,
    unreadCount,
    markAsRead,
    markAllAsRead,
    deleteNotification,
    clearNotifications,
  } = useNotifications();

  const [showNotifications, setShowNotifications] = useState(false);
  const [showUserMenu, setShowUserMenu] = useState(false);
  const { theme, toggleTheme } = useTheme();
  const notificationsRef = useRef<HTMLDivElement>(null);
  const userMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!showNotifications && !showUserMenu) return;

    const handleClickOutside = (e: MouseEvent) => {
      if (showNotifications && !notificationsRef.current?.contains(e.target as Node)) {
        setShowNotifications(false);
      }
      if (showUserMenu && !userMenuRef.current?.contains(e.target as Node)) {
        setShowUserMenu(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [showNotifications, showUserMenu]);

  return (
    <header className="h-16 bg-surface border-b border-line shadow-card flex items-center justify-between gap-3 px-4 sm:px-6 shrink-0 sticky top-0 z-30">
      {/* Left side: Mobile Toggle & Global Search trigger */}
      <div className="flex items-center gap-4 flex-1 max-w-xl">
        <button
          type="button"
          onClick={onToggleMobileSidebar}
          aria-label="Abrir menu"
          className="w-10 h-10 grid place-items-center shrink-0 text-fg-muted bg-surface border border-line hover:text-fg hover:border-brand-600 rounded-full lg:hidden"
        >
          <Menu className="w-5 h-5" />
        </button>

        <div className="relative w-full max-w-96">
          <span className="absolute left-4 top-1/2 -translate-y-1/2 text-fg-subtle pointer-events-none">
            <Search className="w-[18px] h-[18px] text-fg-subtle" />
          </span>
          <input
            type="text"
            readOnly
            onClick={onOpenGlobalSearch}
            placeholder="Buscar projetos, tarefas ou membros..."
            className="w-full h-10 bg-surface border-[1.5px] border-line-strong hover:border-brand-600 rounded-full pl-11 pr-4 sm:pr-14 text-[14.5px] text-fg focus:outline-none focus:ring-4 focus:ring-brand-600/15 transition-all cursor-pointer"
          />
          <kbd className="absolute right-3 top-1/2 -translate-y-1/2 hidden sm:inline-block px-2 py-0.5 text-[11px] font-semibold text-fg-subtle bg-brand-50 rounded-full border border-line">
            Ctrl K
          </kbd>
        </div>
      </div>

      {/* Right side: New Task CTA, Notifications bell, User Profile */}
      <div className="flex items-center gap-2 sm:gap-4 shrink-0">
        {/* Quick New Task Button */}
        <button
          type="button"
          onClick={onOpenNewTaskModal}
          className="bg-primary text-on-primary h-10 px-3 sm:px-[18px] rounded-full text-sm font-bold hover:bg-primary-hover transition-all flex items-center gap-1.5"
        >
          <Plus className="w-4 h-4" />
          <span className="hidden sm:inline">Nova Tarefa</span>
        </button>

        {/* Notifications Popover Trigger */}
        <div className="relative" ref={notificationsRef}>
          <button
            type="button"
            onClick={() => {
              setShowNotifications(!showNotifications);
              setShowUserMenu(false);
            }}
            aria-label="Notificações"
            className="relative w-10 h-10 grid place-items-center cursor-pointer text-fg-muted bg-surface border border-line hover:text-fg hover:border-brand-600 rounded-full transition-colors"
          >
            <Bell className="w-[18px] h-[18px]" />
            {unreadCount > 0 && (
              <div className="absolute top-1.5 right-2 w-2.5 h-2.5 bg-rose-600 rounded-full border-2 border-white" />
            )}
          </button>

          {/* Notifications Dropdown Panel */}
          {showNotifications && (
            <div className="fixed sm:absolute left-4 right-4 top-[72px] sm:left-auto sm:top-full sm:right-0 sm:mt-2 sm:w-96 bg-surface rounded-2xl shadow-popover border border-line overflow-hidden z-50">
              <div className="p-3.5 px-4 border-b border-line flex items-center justify-between bg-surface">
                <div className="flex items-center gap-2">
                  <h4 className="text-[15px] font-bold text-fg">Notificações</h4>
                  {unreadCount > 0 && (
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-extrabold bg-brand-400 text-brand-900">
                      {unreadCount} novas
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2 text-xs">
                  {unreadCount > 0 && (
                    <button
                      type="button"
                      onClick={markAllAsRead}
                      className="text-[11px] text-brand-600 font-semibold hover:underline"
                    >
                      Marcar lidas
                    </button>
                  )}
                  {notifications.length > 0 && (
                    <button
                      type="button"
                      onClick={clearNotifications}
                      className="text-[11px] text-fg-placeholder hover:text-danger"
                    >
                      Limpar
                    </button>
                  )}
                </div>
              </div>

              <div className="max-h-80 overflow-y-auto divide-y divide-divider">
                {notifications.length === 0 ? (
                  <div className="py-10 text-center text-xs text-fg-placeholder">
                    Nenhuma notificação no momento.
                  </div>
                ) : (
                  notifications.map((n) => (
                    <div
                      key={n.id}
                      onClick={() => {
                        if (!n.read) markAsRead(n.id);
                        setShowNotifications(false);
                        onOpenNotification(n);
                      }}
                      className={`group p-3.5 flex items-start gap-3 transition-colors cursor-pointer hover:bg-hover ${
                        !n.read ? 'bg-brand-50' : 'bg-surface'
                      }`}
                    >
                      <div
                        className={`w-2 h-2 rounded-full mt-1.5 flex-shrink-0 ${
                          !n.read ? 'bg-primary' : 'bg-transparent'
                        }`}
                      />
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-semibold text-fg leading-snug">
                          {n.title}
                        </p>
                        <p className="text-[11px] text-fg-subtle mt-0.5 leading-relaxed">
                          {n.message}
                        </p>
                        <span className="text-[10px] text-fg-placeholder mt-1 block font-mono">
                          {new Date(n.createdAt).toLocaleTimeString('pt-BR', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          deleteNotification(n.id);
                        }}
                        title="Excluir notificação"
                        className="opacity-0 group-hover:opacity-100 text-fg-placeholder hover:text-danger p-1 rounded-full transition-opacity flex-shrink-0"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        {/* User Avatar & Dropdown */}
        <div className="relative sm:border-l sm:pl-4 border-line flex items-center gap-3" ref={userMenuRef}>
          <button
            type="button"
            onClick={() => {
              setShowUserMenu(!showUserMenu);
              setShowNotifications(false);
            }}
            className="flex items-center gap-2.5 p-1 sm:pr-3.5 sm:bg-brand-100 hover:bg-brand-200 rounded-full transition-colors group text-left"
          >
            <div className="text-left hidden sm:block order-2">
              <p className="text-[13.5px] font-semibold text-fg leading-none">
                {user?.displayName || 'Alex Rivera'}
              </p>
              <p className="text-[10.5px] text-fg-muted uppercase tracking-[0.12em] font-bold mt-1">
                Proprietário
              </p>
            </div>
            <Avatar
              name={user?.displayName || 'Alex Rivera'}
              photoURL={user?.photoURL}
              size="md"
              className="order-1 !border-0"
            />
          </button>

          {showUserMenu && (
            <div className="absolute right-0 top-full mt-2 w-60 bg-surface rounded-2xl shadow-popover border border-line overflow-hidden z-50 p-2">
              <div className="px-3 py-2 border-b border-divider">
                <p className="text-xs font-bold text-fg truncate">
                  {user?.displayName || 'Usuário Prisma'}
                </p>
                <p className="text-[11px] text-fg-subtle truncate">{user?.email}</p>
              </div>

              <div className="py-1">
                <button
                  type="button"
                  role="switch"
                  aria-checked={theme === 'dark'}
                  onClick={toggleTheme}
                  className="w-full flex items-center gap-2 px-3 py-2.5 rounded-full text-sm font-semibold text-fg-muted hover:bg-hover hover:text-fg transition-colors text-left"
                >
                  <Moon className="w-4 h-4" />
                  <span className="flex-1">Tema escuro</span>
                  <span
                    aria-hidden="true"
                    className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${theme === 'dark' ? 'bg-primary' : 'bg-line-strong'}`}
                  >
                    <span
                      className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform ${theme === 'dark' ? 'translate-x-4' : 'translate-x-0.5'}`}
                    />
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    signOut();
                    setShowUserMenu(false);
                  }}
                  className="w-full flex items-center gap-2 px-3 py-2.5 rounded-full text-sm font-semibold text-danger hover:bg-danger-soft transition-colors text-left"
                >
                  <LogOut className="w-4 h-4" />
                  <span>Sair da conta</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};
