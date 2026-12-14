import React, { useState, useMemo } from 'react';
import { useTaskStatuses } from '../../hooks/useTaskStatuses.ts';
import { useWorkspace } from '../../contexts/WorkspaceContext.tsx';
import { useAuth } from '../../contexts/AuthContext.tsx';
import { useNotifications } from '../../contexts/NotificationContext.tsx';
import { Project } from '../../types/index.ts';
import { Logo, LogoMark } from '../ui/Logo.tsx';
import {
  LayoutDashboard,
  FolderKanban,
  CheckSquare,
  Calendar,
  Users,
  Plus,
  ChevronDown,
  Building2,
  Sparkles,
  X,
  Hash,
  Inbox,
  IterationCw,
  Moon,
} from 'lucide-react';
import { useTheme } from '../../hooks/useTheme.ts';

export type MainNavSection = 'dashboard' | 'inbox' | 'projects' | 'sprints' | 'my-tasks' | 'calendar' | 'team';

interface SidebarProps {
  currentSection: MainNavSection;
  onSelectSection: (section: MainNavSection) => void;
  selectedProjectId: string | null;
  onSelectProject: (project: Project) => void;
  onOpenNewProjectModal: () => void;
  onOpenWorkspaceModal: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  currentSection,
  onSelectSection,
  selectedProjectId,
  onSelectProject,
  onOpenNewProjectModal,
  onOpenWorkspaceModal,
  mobileOpen,
  onCloseMobile,
}) => {
  const { workspaces, activeWorkspace, setActiveWorkspaceId, projects, tasks } = useWorkspace();
  const { theme, toggleTheme } = useTheme();
  const { isTaskDone } = useTaskStatuses();
  const { user } = useAuth();
  const { unreadCount } = useNotifications();
  const [showWorkspaceDropdown, setShowWorkspaceDropdown] = useState(false);

  const myTasksCount = tasks.filter(
    (t) => t.assigneeId === user?.uid && !isTaskDone(t)
  ).length;

  const activeProjects = useMemo(() => {
    const seen = new Set<string>();
    return projects.filter((p) => {
      if (!p?.id || p.isArchived || seen.has(p.id)) return false;
      seen.add(p.id);
      return true;
    });
  }, [projects]);

  const uniqueWorkspaces = useMemo(() => {
    const seen = new Set<string>();
    return workspaces.filter((w) => {
      if (!w?.id || seen.has(w.id)) return false;
      seen.add(w.id);
      return true;
    });
  }, [workspaces]);

  return (
    <>
      {/* Mobile Backdrop */}
      {mobileOpen && (
        <div
          className="fixed inset-0 bg-brand-950/50 backdrop-blur-xs z-40 lg:hidden"
          onClick={onCloseMobile}
        />
      )}

      <aside
        className={`fixed lg:static top-0 bottom-0 left-0 w-64 bg-white border-r border-slate-200 flex flex-col z-50 transition-transform duration-200 ease-in-out ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        {/* Brand Header */}
        <div className="h-16 px-6 border-b border-slate-200 flex items-center justify-between shrink-0">
          <Logo size="sm" wordmarkClassName="text-lg" />

          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Fechar menu"
            className="w-10 h-10 grid place-items-center text-slate-600 border border-slate-200 bg-white hover:text-slate-900 rounded-full lg:hidden"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Workspace Switcher Selector */}
        <div className="p-3 border-b border-slate-100 relative">
          <button
            type="button"
            onClick={() => setShowWorkspaceDropdown(!showWorkspaceDropdown)}
            className="w-full flex items-center justify-between h-12 px-2.5 rounded-[14px] border-[1.5px] border-slate-300 bg-white hover:border-brand-600 transition-colors text-left group"
          >
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-8 h-8 rounded-[30%] bg-brand-200 text-brand-800 flex items-center justify-center flex-shrink-0">
                <Building2 className="w-3.5 h-3.5" />
              </div>
              <span className="text-sm font-bold text-slate-900 truncate">
                {activeWorkspace?.name || 'Selecione Workspace'}
              </span>
            </div>
            <ChevronDown className="w-3.5 h-3.5 text-slate-400 group-hover:text-slate-600 transition-colors flex-shrink-0" />
          </button>

          {/* Workspace Dropdown */}
          {showWorkspaceDropdown && (
            <div className="absolute top-full left-3 right-3 mt-1 bg-white rounded-2xl shadow-xl border border-slate-200 p-2 z-50">
              <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider px-2 py-1">
                Seus Espaços de Trabalho
              </div>
              <div className="space-y-0.5 max-h-48 overflow-y-auto">
                {uniqueWorkspaces.map((ws) => (
                  <button
                    key={ws.id}
                    type="button"
                    onClick={() => {
                      setActiveWorkspaceId(ws.id);
                      setShowWorkspaceDropdown(false);
                    }}
                    className={`w-full flex items-center justify-between p-2 rounded-lg text-xs font-semibold text-left transition-colors ${
                      ws.id === activeWorkspace?.id
                        ? 'bg-brand-100 text-slate-900'
                        : 'text-slate-700 hover:bg-brand-50'
                    }`}
                  >
                    <span className="truncate">{ws.name}</span>
                    {ws.id === activeWorkspace?.id && (
                      <span className="w-1.5 h-1.5 rounded-full bg-brand-600" />
                    )}
                  </button>
                ))}
              </div>

              <div className="pt-1.5 mt-1 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    setShowWorkspaceDropdown(false);
                    onOpenWorkspaceModal();
                  }}
                  className="w-full flex items-center gap-1.5 p-2 rounded-lg text-xs font-semibold text-brand-600 hover:bg-brand-50 transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>+ Criar Workspace</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Navigation Sections */}
        <nav className="p-3 flex-1 overflow-y-auto">
          <div className="space-y-1 mb-6">
            <p className="text-[11px] font-bold text-slate-500 uppercase tracking-[0.12em] px-3.5 mb-2">
              Geral
            </p>

            <button
              type="button"
              onClick={() => {
                onSelectSection('dashboard');
                if (onCloseMobile) onCloseMobile();
              }}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-full text-sm transition-colors ${
                currentSection === 'dashboard' && !selectedProjectId
                  ? 'bg-brand-100 text-slate-900 font-bold [&_svg]:text-brand-600'
                  : 'text-slate-600 hover:bg-brand-50 hover:text-slate-900 font-medium'
              }`}
            >
              <LayoutDashboard className="w-4 h-4" />
              <span>Painel</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onSelectSection('inbox');
                if (onCloseMobile) onCloseMobile();
              }}
              className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-full text-sm transition-colors ${
                currentSection === 'inbox' && !selectedProjectId
                  ? 'bg-brand-100 text-slate-900 font-bold [&_svg]:text-brand-600'
                  : 'text-slate-600 hover:bg-brand-50 hover:text-slate-900 font-medium'
              }`}
            >
              <div className="flex items-center gap-3">
                <Inbox className="w-4 h-4" />
                <span>Caixa de Entrada</span>
              </div>
              {unreadCount > 0 && (
                <span className="min-w-[22px] text-center text-[11px] font-extrabold px-1.5 py-0.5 rounded-full bg-brand-400 text-brand-900 tabular-nums">
                  {unreadCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                onSelectSection('projects');
                if (onCloseMobile) onCloseMobile();
              }}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-full text-sm transition-colors ${
                currentSection === 'projects' && !selectedProjectId
                  ? 'bg-brand-100 text-slate-900 font-bold [&_svg]:text-brand-600'
                  : 'text-slate-600 hover:bg-brand-50 hover:text-slate-900 font-medium'
              }`}
            >
              <FolderKanban className="w-4 h-4" />
              <span>Todos os Projetos</span>
            </button>

            {/* Sprints (P-006): planejamento das demandas de todos os projetos */}
            <button
              type="button"
              onClick={() => {
                onSelectSection('sprints');
                if (onCloseMobile) onCloseMobile();
              }}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-full text-sm transition-colors ${
                currentSection === 'sprints' && !selectedProjectId
                  ? 'bg-brand-100 text-slate-900 font-bold [&_svg]:text-brand-600'
                  : 'text-slate-600 hover:bg-brand-50 hover:text-slate-900 font-medium'
              }`}
            >
              <IterationCw className="w-4 h-4" />
              <span>Sprints</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onSelectSection('my-tasks');
                if (onCloseMobile) onCloseMobile();
              }}
              className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-full text-sm transition-colors ${
                currentSection === 'my-tasks' && !selectedProjectId
                  ? 'bg-brand-100 text-slate-900 font-bold [&_svg]:text-brand-600'
                  : 'text-slate-600 hover:bg-brand-50 hover:text-slate-900 font-medium'
              }`}
            >
              <div className="flex items-center gap-3">
                <CheckSquare className="w-4 h-4" />
                <span>Minhas Tarefas</span>
              </div>
              {myTasksCount > 0 && (
                <span className="min-w-[22px] text-center text-[11px] font-extrabold px-1.5 py-0.5 rounded-full bg-brand-400 text-brand-900 tabular-nums">
                  {myTasksCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                onSelectSection('calendar');
                if (onCloseMobile) onCloseMobile();
              }}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-full text-sm transition-colors ${
                currentSection === 'calendar' && !selectedProjectId
                  ? 'bg-brand-100 text-slate-900 font-bold [&_svg]:text-brand-600'
                  : 'text-slate-600 hover:bg-brand-50 hover:text-slate-900 font-medium'
              }`}
            >
              <Calendar className="w-4 h-4" />
              <span>Calendário</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onSelectSection('team');
                if (onCloseMobile) onCloseMobile();
              }}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-full text-sm transition-colors ${
                currentSection === 'team' && !selectedProjectId
                  ? 'bg-brand-100 text-slate-900 font-bold [&_svg]:text-brand-600'
                  : 'text-slate-600 hover:bg-brand-50 hover:text-slate-900 font-medium'
              }`}
            >
              <Users className="w-4 h-4" />
              <span>Equipe e Membros</span>
            </button>
          </div>

          {/* Projects List */}
          <div className="space-y-1">
            <div className="flex items-center justify-between px-3.5 mb-2">
              <p className="text-[11px] font-bold text-slate-500 uppercase tracking-[0.12em]">
                Projetos ({activeProjects.length})
              </p>
              <button
                type="button"
                onClick={onOpenNewProjectModal}
                title="Novo Projeto"
                className="w-7 h-7 grid place-items-center rounded-full text-slate-500 hover:text-brand-600 hover:bg-brand-100 transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="space-y-0.5">
              {activeProjects.map((proj) => {
                const isSelected = selectedProjectId === proj.id;
                const projTasks = tasks.filter((t) => t.projectId === proj.id);

                return (
                  <button
                    key={proj.id}
                    type="button"
                    onClick={() => {
                      onSelectProject(proj);
                      if (onCloseMobile) onCloseMobile();
                    }}
                    className={`w-full flex items-center justify-between px-3.5 py-2 rounded-full text-sm font-medium transition-colors text-left ${
                      isSelected
                        ? 'bg-brand-100 text-slate-900 font-bold'
                        : 'text-slate-600 hover:bg-brand-50 hover:text-slate-900'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="w-2 h-2 rounded-full flex-shrink-0"
                        style={{ backgroundColor: proj.color || '#3b82f6' }}
                      />
                      <span className="truncate">{proj.name}</span>
                    </div>
                    <span className="text-[11px] font-bold text-slate-500 tabular-nums">
                      {projTasks.length}
                    </span>
                  </button>
                );
              })}

              {activeProjects.length === 0 && (
                <div className="py-4 px-3 text-center text-xs text-slate-400">
                  Nenhum projeto ainda.
                </div>
              )}
            </div>
          </div>
        </nav>

        {/* Bottom Workspace / Plan Box */}
        <div className="p-4 mt-auto border-t border-slate-100">
          <div className="bg-brand-50 rounded-2xl p-3.5 border border-slate-200">
            <div className="flex items-center gap-2 mb-2">
              <div className="w-6 h-6 bg-brand-200 flex items-center justify-center rounded-[30%] text-brand-600">
                <Sparkles className="w-3 h-3 text-brand-600" />
              </div>
              <span className="text-xs font-bold text-slate-900">Prisma</span>
            </div>
            <p className="text-[11.5px] text-slate-600 mb-2.5 leading-snug">
              Workspace: <span className="font-semibold text-slate-700">{activeWorkspace?.name || 'Geral'}</span>. IA ativa.
            </p>
            <button
              type="button"
              role="switch"
              aria-checked={theme === 'dark'}
              onClick={toggleTheme}
              className="w-full flex items-center gap-2 mb-2.5 text-xs font-semibold text-slate-700 hover:text-slate-900 transition-colors"
            >
              <Moon className="w-3.5 h-3.5 text-brand-600" />
              <span className="flex-1 text-left">Tema escuro</span>
              <span
                aria-hidden="true"
                className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${theme === 'dark' ? 'bg-brand-600' : 'bg-slate-300'}`}
              >
                <span
                  className={`absolute top-0.5 left-0 h-4 w-4 rounded-full bg-white shadow transition-transform ${theme === 'dark' ? 'translate-x-4' : 'translate-x-0.5'}`}
                />
              </span>
            </button>
            <button
              type="button"
              onClick={onOpenWorkspaceModal}
              className="w-full h-9 bg-white border-[1.5px] border-slate-300 hover:border-brand-600 text-slate-900 rounded-full text-xs font-bold transition-colors"
            >
              Gerenciar Espaço
            </button>
          </div>
        </div>
      </aside>
    </>
  );
};
