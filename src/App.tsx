import React, { useState, useEffect } from 'react';
import { AuthProvider, useAuth } from './contexts/AuthContext.tsx';
import { NotificationProvider, useNotifications } from './contexts/NotificationContext.tsx';
import { WorkspaceProvider, useWorkspace } from './contexts/WorkspaceContext.tsx';
import { Sidebar, MainNavSection } from './components/layout/Sidebar.tsx';
import { Header } from './components/layout/Header.tsx';
import { DashboardView } from './components/dashboard/DashboardView.tsx';
import { InboxView } from './components/inbox/InboxView.tsx';
import { ProjectsOverviewView } from './components/projects/ProjectsOverviewView.tsx';
import { ProjectDetailView } from './components/projects/ProjectDetailView.tsx';
import { MyTasksView } from './components/tasks/MyTasksView.tsx';
import { TaskCalendarView } from './components/tasks/TaskCalendarView.tsx';
import { TeamView } from './components/team/TeamView.tsx';
import { SprintsView } from './components/sprints/SprintsView.tsx';
import { TaskModal } from './components/tasks/TaskModal.tsx';
import { TaskDetailModal } from './components/tasks/TaskDetailModal.tsx';
import { ProjectModal } from './components/projects/ProjectModal.tsx';
import { WorkspaceModal } from './components/workspace/WorkspaceModal.tsx';
import { GlobalSearchModal } from './components/search/GlobalSearchModal.tsx';
import { AuthModal, InvitationContextInfo } from './components/auth/AuthModal.tsx';
import { AcceptInviteModal } from './components/team/AcceptInviteModal.tsx';
import { EmptyState } from './components/ui/EmptyState.tsx';
import { LogoMark } from './components/ui/Logo.tsx';
import { FormasDeFundo } from './components/ui/Conexoes.tsx';
import { AppNotification, Project, Task, TaskStatus } from './types/index.ts';
import { invitationApiService } from './services/invitationApiService.ts';
import { Building2, Plus, Sparkles } from 'lucide-react';

const AppContent: React.FC = () => {
  const { user, loading: authLoading } = useAuth();
  const {
    workspaces,
    activeWorkspace,
    projects,
    tasks,
    loading: wsLoading,
    refreshData,
    setActiveWorkspaceId,
  } = useWorkspace();
  const { showToast, registerOpenHandler } = useNotifications();

  // Invite Token Handling
  const [pendingInviteToken, setPendingInviteToken] = useState<string | null>(null);
  const [invitationContext, setInvitationContext] = useState<InvitationContextInfo | null>(null);

  // Capture inviteToken from URL on initial load and persist in sessionStorage
  useEffect(() => {
    try {
      const urlParams = new URLSearchParams(window.location.search);
      const urlInviteToken = urlParams.get('inviteToken');

      if (urlInviteToken && urlInviteToken.trim()) {
        const cleanToken = urlInviteToken.trim();
        sessionStorage.setItem('pending_invite_token', cleanToken);
        setPendingInviteToken(cleanToken);

        // Remove inviteToken parameter from URL safely without reload
        urlParams.delete('inviteToken');
        const newSearch = urlParams.toString();
        const newUrl =
          window.location.pathname +
          (newSearch ? `?${newSearch}` : '') +
          window.location.hash;
        window.history.replaceState({}, document.title, newUrl);
      } else {
        const storedToken = sessionStorage.getItem('pending_invite_token');
        if (storedToken && storedToken.trim()) {
          setPendingInviteToken(storedToken.trim());
        }
      }
    } catch (err) {
      console.warn('Notice reading invite token from storage:', err);
    }
  }, []);

  // Fetch invitation contextual info when a pending token exists
  useEffect(() => {
    if (!pendingInviteToken) {
      setInvitationContext(null);
      return;
    }

    let isMounted = true;
    invitationApiService
      .validateInvitation(pendingInviteToken)
      .then((res) => {
        if (!isMounted) return;
        if (res.valid) {
          setInvitationContext({
            workspaceName: res.workspaceName,
            inviterName: res.inviterName,
            role: res.role,
            email: res.email,
          });
        } else {
          setInvitationContext(null);
        }
      })
      .catch(() => {
        if (isMounted) setInvitationContext(null);
      });

    return () => {
      isMounted = false;
    };
  }, [pendingInviteToken]);

  // Navigation and active project
  const [currentSection, setCurrentSection] = useState<MainNavSection>('dashboard');
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);

  // Modals state
  const [isTaskModalOpen, setIsTaskModalOpen] = useState(false);
  const [taskModalDefaultProject, setTaskModalDefaultProject] = useState<string | undefined>();
  // undefined = TaskModal usa o status inicial (isDefault) do workspace
  const [taskModalDefaultStatus, setTaskModalDefaultStatus] = useState<TaskStatus | undefined>(undefined);
  // Sprint (P-006) à qual a nova tarefa será vinculada ("Nova demanda").
  const [taskModalSprintId, setTaskModalSprintId] = useState<string | undefined>(undefined);
  const [sprintsViewKey, setSprintsViewKey] = useState(0);

  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [isTaskDetailOpen, setIsTaskDetailOpen] = useState(false);
  const [taskDetailInitialTab, setTaskDetailInitialTab] = useState<
    'subtasks' | 'comments' | 'attachments' | 'history'
  >('subtasks');

  // Link direto para uma tarefa (?task=&workspace=), usado pelo resumo diário
  // por e-mail (server/dailyDigest/template.ts). Os parâmetros ficam na URL até
  // o login e o carregamento dos workspaces. Não concede acesso: só troca para
  // um workspace do qual o usuário já é membro, e o TaskDetailModal só exibe
  // tarefas presentes na lista carregada para ele.
  const [deepLink, setDeepLink] = useState<{ taskId: string; workspaceId: string | null } | null>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const taskId = params.get('task')?.trim();
      return taskId ? { taskId, workspaceId: params.get('workspace')?.trim() || null } : null;
    } catch {
      return null;
    }
  });

  useEffect(() => {
    if (!deepLink || !user || wsLoading) return;
    const params = new URLSearchParams(window.location.search);
    params.delete('task');
    params.delete('workspace');
    const newSearch = params.toString();
    window.history.replaceState(
      {},
      document.title,
      window.location.pathname + (newSearch ? `?${newSearch}` : '') + window.location.hash
    );
    setDeepLink(null);

    if (deepLink.workspaceId && !workspaces.some((w) => w.id === deepLink.workspaceId)) return;
    if (deepLink.workspaceId && deepLink.workspaceId !== activeWorkspace?.id) {
      setActiveWorkspaceId(deepLink.workspaceId);
    }
    setSelectedProjectId(null);
    setTaskDetailInitialTab('subtasks');
    setSelectedTaskId(deepLink.taskId);
    setIsTaskDetailOpen(true);
  }, [deepLink, user, wsLoading, workspaces, activeWorkspace?.id]);

  const [isProjectModalOpen, setIsProjectModalOpen] = useState(false);
  const [isWorkspaceModalOpen, setIsWorkspaceModalOpen] = useState(false);
  const [isSearchModalOpen, setIsSearchModalOpen] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);

  // Global Keyboard shortcuts (Ctrl+K / Cmd+K)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsSearchModalOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Abre a tarefa relacionada a uma notificação (ex.: menção em comentário
  // abre direto na aba Comentários), trocando de workspace se necessário.
  const handleOpenNotification = (notification: AppNotification) => {
    if (!notification.taskId) return;

    if (notification.workspaceId && notification.workspaceId !== activeWorkspace?.id) {
      setActiveWorkspaceId(notification.workspaceId);
    }
    setSelectedProjectId(null);

    const initialTab = notification.type === 'mention' || notification.type === 'comment'
      ? 'comments'
      : 'subtasks';
    setTaskDetailInitialTab(initialTab);
    setSelectedTaskId(notification.taskId);
    setIsTaskDetailOpen(true);
  };

  // Permite que um clique em uma notificação nativa do navegador (disparada
  // pelo NotificationContext quando a aba está em segundo plano) traga esta
  // aba para o foco e abra a mesma tarefa que um clique na Caixa de Entrada abriria.
  // Precisa ficar ANTES dos returns condicionais abaixo (loading / não
  // autenticado): um Hook posicionado depois deles seria pulado nessas
  // renderizações e chamado nas demais, violando as Regras de Hooks (React
  // exige o mesmo número de Hooks, na mesma ordem, em toda renderização).
  useEffect(() => {
    registerOpenHandler(handleOpenNotification);
  });

  // Show loading spinner during initial boot
  if (authLoading || (user && wsLoading)) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center">
        <LogoMark size="lg" rounded="2xl" className="shadow-[0_10px_15px_-3px_var(--color-prisma-200),0_4px_6px_-4px_var(--color-prisma-200)] animate-pulse mb-4" />
        <div className="w-8 h-8 rounded-full border-3 border-brand-100 border-t-brand-600 animate-spin" />
        <p className="text-sm text-slate-600 font-medium mt-3">
          Carregando o Prisma...
        </p>
      </div>
    );
  }

  // Not authenticated -> show login modal
  if (!user) {
    return (
      <div className="relative min-h-screen flex items-center justify-center p-4">
        <FormasDeFundo />
        <AuthModal isOpen={true} invitationContext={invitationContext} />
      </div>
    );
  }

  // Active Project object if one is currently selected
  const activeProject = projects.find((p) => p.id === selectedProjectId) || null;

  // Handlers
  const handleSelectProject = (project: Project) => {
    setSelectedProjectId(project.id);
  };

  const handleSelectTask = (task: Task) => {
    setTaskDetailInitialTab('subtasks');
    setSelectedTaskId(task.id);
    setIsTaskDetailOpen(true);
  };

  const handleOpenNewTask = (projectId?: string, status?: TaskStatus, sprintId?: string) => {
    setTaskModalDefaultProject(projectId || selectedProjectId || undefined);
    setTaskModalDefaultStatus(status || undefined);
    setTaskModalSprintId(sprintId);
    setIsTaskModalOpen(true);
  };

  return (
    <div className="relative min-h-screen flex font-sans">
      {/* Formas de fundo da marca (acima da grade de pontos, abaixo de tudo) */}
      <FormasDeFundo />

      {/* Sidebar Navigation */}
      <Sidebar
        currentSection={currentSection}
        onSelectSection={(sec) => {
          setCurrentSection(sec);
          setSelectedProjectId(null);
          // Clicar em "Sprints" no menu sempre volta para a lista de sprints.
          if (sec === 'sprints') setSprintsViewKey((k) => k + 1);
        }}
        selectedProjectId={selectedProjectId}
        onSelectProject={handleSelectProject}
        onOpenNewProjectModal={() => setIsProjectModalOpen(true)}
        onOpenWorkspaceModal={() => setIsWorkspaceModalOpen(true)}
        mobileOpen={mobileSidebarOpen}
        onCloseMobile={() => setMobileSidebarOpen(false)}
      />

      {/* Main Content Area */}
      <div className="relative z-10 flex-1 flex flex-col min-w-0">
        {/* Top Header */}
        <Header
          onOpenGlobalSearch={() => setIsSearchModalOpen(true)}
          onOpenNewTaskModal={() => handleOpenNewTask()}
          onToggleMobileSidebar={() => setMobileSidebarOpen(!mobileSidebarOpen)}
          onOpenNotification={handleOpenNotification}
        />

        {/* Dynamic Viewport */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          {workspaces.length === 0 ? (
            <div className="py-20">
              <EmptyState
                icon={Building2}
                title="Comece criando seu primeiro Workspace"
                description="Os espaços de trabalho reúnem seus projetos, tarefas, membros e integrações em um ambiente seguro e colaborativo."
                actionText="+ Criar Workspace"
                onAction={() => setIsWorkspaceModalOpen(true)}
              />
            </div>
          ) : activeProject ? (
            <ProjectDetailView
              project={activeProject}
              onSelectTask={handleSelectTask}
              onOpenNewTaskModal={handleOpenNewTask}
            />
          ) : (
            <>
              {currentSection === 'dashboard' && (
                <DashboardView
                  onSelectTask={handleSelectTask}
                  onSelectProject={handleSelectProject}
                  onOpenNewTaskModal={() => handleOpenNewTask()}
                />
              )}

              {currentSection === 'inbox' && (
                <InboxView onOpenNotification={handleOpenNotification} />
              )}

              {currentSection === 'projects' && (
                <ProjectsOverviewView
                  onSelectProject={handleSelectProject}
                  onOpenNewProjectModal={() => setIsProjectModalOpen(true)}
                />
              )}

              {currentSection === 'my-tasks' && (
                <MyTasksView
                  onSelectTask={handleSelectTask}
                  onOpenNewTaskModal={() => handleOpenNewTask()}
                />
              )}

              {currentSection === 'calendar' && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h1 className="ex-titulo">
                        Calendário Global de Tarefas
                      </h1>
                      <p className="text-sm text-slate-600 mt-1">
                        Cronograma geral de prazos e datas de entrega em todos os projetos.
                      </p>
                    </div>
                  </div>
                  <TaskCalendarView tasks={tasks} onSelectTask={handleSelectTask} />
                </div>
              )}

              {currentSection === 'sprints' && (
                <SprintsView
                  key={sprintsViewKey}
                  onSelectTask={handleSelectTask}
                  onNewDemand={(sprintId, projectId) => handleOpenNewTask(projectId, undefined, sprintId)}
                />
              )}

              {currentSection === 'team' && <TeamView />}
            </>
          )}
        </main>
      </div>

      {/* Global Modals */}
      <TaskModal
        isOpen={isTaskModalOpen}
        onClose={() => {
          setIsTaskModalOpen(false);
          setTaskModalSprintId(undefined);
        }}
        defaultProjectId={taskModalDefaultProject}
        defaultStatus={taskModalDefaultStatus}
        sprintId={taskModalSprintId}
      />

      <TaskDetailModal
        taskId={selectedTaskId}
        isOpen={isTaskDetailOpen}
        initialTab={taskDetailInitialTab}
        onClose={() => {
          setIsTaskDetailOpen(false);
          setSelectedTaskId(null);
        }}
      />

      <ProjectModal
        isOpen={isProjectModalOpen}
        onClose={() => setIsProjectModalOpen(false)}
      />

      <WorkspaceModal
        isOpen={isWorkspaceModalOpen}
        onClose={() => setIsWorkspaceModalOpen(false)}
      />

      <GlobalSearchModal
        isOpen={isSearchModalOpen}
        onClose={() => setIsSearchModalOpen(false)}
        onSelectTask={handleSelectTask}
        onSelectProject={handleSelectProject}
      />

      {/* Accept Invitation Modal for authenticated user */}
      {user && pendingInviteToken && (
        <AcceptInviteModal
          token={pendingInviteToken}
          onAccepted={async (wsId, wsName) => {
            try {
              sessionStorage.removeItem('pending_invite_token');
            } catch {}
            setPendingInviteToken(null);
            setInvitationContext(null);

            await refreshData(wsId);
            if (wsId) {
              setActiveWorkspaceId(wsId);
            }
            showToast(`Convite aceito com sucesso! Bem-vindo ao workspace ${wsName || ''}.`, 'success');
          }}
          onDismiss={() => {
            try {
              sessionStorage.removeItem('pending_invite_token');
            } catch {}
            setPendingInviteToken(null);
            setInvitationContext(null);
          }}
        />
      )}
    </div>
  );
};

export function App() {
  return (
    <AuthProvider>
      <NotificationProvider>
        <WorkspaceProvider>
          <AppContent />
        </WorkspaceProvider>
      </NotificationProvider>
    </AuthProvider>
  );
}

export default App;
