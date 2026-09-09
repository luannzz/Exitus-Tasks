import React, { useState, useMemo } from 'react';
import { useWorkspace } from '../../contexts/WorkspaceContext.tsx';
import { useAuth } from '../../contexts/AuthContext.tsx';
import { useNotifications } from '../../contexts/NotificationContext.tsx';
import { Project } from '../../types/index.ts';
import {
  CheckCircle2,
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
} from 'lucide-react';

export type MainNavSection = 'dashboard' | 'inbox' | 'projects' | 'my-tasks' | 'calendar' | 'team';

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
  const { user } = useAuth();
  const { unreadCount } = useNotifications();
  const [showWorkspaceDropdown, setShowWorkspaceDropdown] = useState(false);

  const myTasksCount = tasks.filter(
    (t) => t.assigneeId === user?.uid && t.status !== 'Concluído'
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
          className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-40 lg:hidden"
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
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 bg-indigo-600 rounded-lg flex items-center justify-center text-white font-bold text-xl shadow-xs">
              T
            </div>
            <span className="font-bold text-xl tracking-tight text-slate-900">TaskFlow</span>
          </div>

          <button
            type="button"
            onClick={onCloseMobile}
            className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg lg:hidden"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Workspace Switcher Selector */}
        <div className="p-3 border-b border-slate-100 relative">
          <button
            type="button"
            onClick={() => setShowWorkspaceDropdown(!showWorkspaceDropdown)}
            className="w-full flex items-center justify-between p-2 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 transition-colors text-left group"
          >
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-6 h-6 rounded-md bg-indigo-100 text-indigo-700 flex items-center justify-center flex-shrink-0">
                <Building2 className="w-3.5 h-3.5" />
              </div>
              <span className="text-xs font-bold text-slate-800 truncate">
                {activeWorkspace?.name || 'Selecione Workspace'}
              </span>
            </div>
            <ChevronDown className="w-3.5 h-3.5 text-slate-400 group-hover:text-slate-600 transition-colors flex-shrink-0" />
          </button>

          {/* Workspace Dropdown */}
          {showWorkspaceDropdown && (
            <div className="absolute top-full left-3 right-3 mt-1 bg-white rounded-xl shadow-xl border border-slate-200 p-1.5 z-50">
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
                        ? 'bg-indigo-50 text-indigo-700'
                        : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span className="truncate">{ws.name}</span>
                    {ws.id === activeWorkspace?.id && (
                      <span className="w-1.5 h-1.5 rounded-full bg-indigo-600" />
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
                  className="w-full flex items-center gap-1.5 p-2 rounded-lg text-xs font-semibold text-indigo-600 hover:bg-indigo-50 transition-colors"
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
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest px-3 mb-2">
              Geral
            </p>

            <button
              type="button"
              onClick={() => {
                onSelectSection('dashboard');
                if (onCloseMobile) onCloseMobile();
              }}
              className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm transition-colors ${
                currentSection === 'dashboard' && !selectedProjectId
                  ? 'bg-indigo-50 text-indigo-700 font-semibold'
                  : 'text-slate-600 hover:bg-slate-50 font-medium'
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
              className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-sm transition-colors ${
                currentSection === 'inbox' && !selectedProjectId
                  ? 'bg-indigo-50 text-indigo-700 font-semibold'
                  : 'text-slate-600 hover:bg-slate-50 font-medium'
              }`}
            >
              <div className="flex items-center gap-3">
                <Inbox className="w-4 h-4" />
                <span>Caixa de Entrada</span>
              </div>
              {unreadCount > 0 && (
                <span className="text-[10px] font-bold px-1.5 py-0.2 rounded-full bg-indigo-100 text-indigo-700">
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
              className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm transition-colors ${
                currentSection === 'projects' && !selectedProjectId
                  ? 'bg-indigo-50 text-indigo-700 font-semibold'
                  : 'text-slate-600 hover:bg-slate-50 font-medium'
              }`}
            >
              <FolderKanban className="w-4 h-4" />
              <span>Todos os Projetos</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onSelectSection('my-tasks');
                if (onCloseMobile) onCloseMobile();
              }}
              className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-sm transition-colors ${
                currentSection === 'my-tasks' && !selectedProjectId
                  ? 'bg-indigo-50 text-indigo-700 font-semibold'
                  : 'text-slate-600 hover:bg-slate-50 font-medium'
              }`}
            >
              <div className="flex items-center gap-3">
                <CheckSquare className="w-4 h-4" />
                <span>Minhas Tarefas</span>
              </div>
              {myTasksCount > 0 && (
                <span className="text-[10px] font-bold px-1.5 py-0.2 rounded-full bg-indigo-100 text-indigo-700">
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
              className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm transition-colors ${
                currentSection === 'calendar' && !selectedProjectId
                  ? 'bg-indigo-50 text-indigo-700 font-semibold'
                  : 'text-slate-600 hover:bg-slate-50 font-medium'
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
              className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm transition-colors ${
                currentSection === 'team' && !selectedProjectId
                  ? 'bg-indigo-50 text-indigo-700 font-semibold'
                  : 'text-slate-600 hover:bg-slate-50 font-medium'
              }`}
            >
              <Users className="w-4 h-4" />
              <span>Equipe e Membros</span>
            </button>
          </div>

          {/* Projects List */}
          <div className="space-y-1">
            <div className="flex items-center justify-between px-3 mb-2">
              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">
                Projetos ({activeProjects.length})
              </p>
              <button
                type="button"
                onClick={onOpenNewProjectModal}
                title="Novo Projeto"
                className="text-slate-400 hover:text-indigo-600 transition-colors"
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
                    className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-sm font-medium transition-colors text-left ${
                      isSelected
                        ? 'bg-indigo-50 text-indigo-700 font-semibold'
                        : 'text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="w-2 h-2 rounded-full flex-shrink-0"
                        style={{ backgroundColor: proj.color || '#3b82f6' }}
                      />
                      <span className="truncate">{proj.name}</span>
                    </div>
                    <span className="text-[10px] font-bold text-slate-400">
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
          <div className="bg-slate-50 rounded-xl p-3 border border-slate-100">
            <div className="flex items-center gap-2 mb-2">
              <div className="w-5 h-5 bg-indigo-100 flex items-center justify-center rounded text-indigo-600">
                <Sparkles className="w-3 h-3 text-indigo-600" />
              </div>
              <span className="text-[11px] font-bold text-slate-700">TaskFlow Pro</span>
            </div>
            <p className="text-[10px] text-slate-500 mb-2">
              Workspace: <span className="font-semibold text-slate-700">{activeWorkspace?.name || 'Geral'}</span>. IA ativa.
            </p>
            <button
              type="button"
              onClick={onOpenWorkspaceModal}
              className="w-full bg-white border border-slate-200 text-slate-700 py-1.5 rounded-lg text-[11px] font-bold shadow-xs hover:shadow transition-all"
            >
              Gerenciar Espaço
            </button>
          </div>
        </div>
      </aside>
    </>
  );
};
