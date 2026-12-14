import React, { useState } from 'react';
import { Project, Task, TaskStatus, PriorityLevel } from '../../types/index.ts';
import { useProjectStatuses } from '../../hooks/useTaskStatuses.ts';
import { statusKey } from '../../utils/statusUtils.ts';
import { isCalendarDateBefore } from '../../utils/dateUtils.ts';
import { useWorkspace } from '../../contexts/WorkspaceContext.tsx';
import { useNotifications } from '../../contexts/NotificationContext.tsx';
import { useAuth } from '../../contexts/AuthContext.tsx';
import { useShowCompletedPreference } from '../../hooks/useShowCompletedPreference.ts';
import { KanbanBoard } from '../tasks/KanbanBoard.tsx';
import { TaskListView } from '../tasks/TaskListView.tsx';
import { TaskCalendarView } from '../tasks/TaskCalendarView.tsx';
import { AssigneeView } from '../tasks/AssigneeView.tsx';
import { ProjectSummaryAIModal } from './ProjectSummaryAIModal.tsx';
import { ProjectModal } from './ProjectModal.tsx';
import { ProjectWorkflowSettings } from './ProjectWorkflowSettings.tsx';
import { canManageProjectWorkflow, isWorkflowActive } from '../../utils/workflow.ts';
import { ProgressBar } from '../ui/ProgressBar.tsx';
import { StatusBadge, PriorityBadge } from '../ui/Badge.tsx';
import { Avatar } from '../ui/Avatar.tsx';
import {
  Kanban,
  List,
  Calendar,
  Sparkles,
  Plus,
  Settings,
  Trash2,
  CalendarDays,
  Users,
  CheckCircle2,
  Clock,
  AlertCircle,
  Archive,
  UsersRound,
  Workflow,
} from 'lucide-react';

interface ProjectDetailViewProps {
  project: Project;
  onSelectTask: (task: Task) => void;
  onOpenNewTaskModal: (projectId: string, defaultStatus?: TaskStatus) => void;
}

export const ProjectDetailView: React.FC<ProjectDetailViewProps> = ({
  project,
  onSelectTask,
  onOpenNewTaskModal,
}) => {
  const { tasks, updateTask, updateTaskStatus, updateTaskPriority, deleteProject, updateProject, userRole, getProjectWorkflows } =
    useWorkspace();
  const { isDone, initialStatus } = useProjectStatuses(project.id);
  const { showToast } = useNotifications();
  const { user } = useAuth();
  const [showCompleted, setShowCompleted] = useShowCompletedPreference(user?.uid);

  const [activeView, setActiveView] = useState<'kanban' | 'list' | 'calendar' | 'by-assignee'>('kanban');
  const [showEditModal, setShowEditModal] = useState(false);
  const [showAISummary, setShowAISummary] = useState(false);
  const [showWorkflow, setShowWorkflow] = useState(false);
  const activeFlowCount = getProjectWorkflows(project.id).filter(isWorkflowActive).length;
  const workflowActive = activeFlowCount > 0;
  const canManageWorkflow = canManageProjectWorkflow({ role: userRole, isLead: project.leadId === user?.uid });

  // Project tasks
  const projectTasks = tasks.filter((t) => t.projectId === project.id);

  // Kanban e Lista: com "Mostrar concluídas" desligado, as tarefas no status de
  // conclusão do projeto ficam fora da tela (os dados não mudam). Métricas e
  // Calendário continuam usando todas as tarefas.
  const boardTasks = showCompleted ? projectTasks : projectTasks.filter((t) => !isDone(t.status));
  const hiddenCompletedCount = projectTasks.length - boardTasks.length;

  // Calculate real metrics
  const totalTasks = projectTasks.length;
  const completedTasks = projectTasks.filter((t) => isDone(t.status)).length;
  // Em andamento: não concluída e fora do status inicial (papéis isDone/isDefault)
  const inProgressTasks = projectTasks.filter(
    (t) => !isDone(t.status) && statusKey(t.status) !== statusKey(initialStatus)
  ).length;

  // Prazo como data de calendário local: tarefas com prazo para hoje não contam como atrasadas.
  const overdueTasks = projectTasks.filter(
    (t) => !isDone(t.status) && !!t.dueDate && isCalendarDateBefore(t.dueDate)
  ).length;

  const progressPercent =
    totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;

  const handleDeleteProject = async () => {
    if (
      confirm(
        `Tem certeza que deseja excluir o projeto "${project.name}" e todas as suas tarefas?`
      )
    ) {
      await deleteProject(project.id);
      showToast('Projeto excluído com sucesso.', 'info');
    }
  };

  const handleArchiveProject = async () => {
    await updateProject(project.id, { isArchived: !project.isArchived });
    showToast(
      project.isArchived ? 'Projeto desarquivado!' : 'Projeto arquivado!',
      'info'
    );
  };

  return (
    <div className="space-y-6">
      {/* Project Header Banner */}
      <div className="bg-surface rounded-2xl p-6 border border-line shadow-card">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-4">
            <div
              className="w-12 h-12 rounded-xl flex items-center justify-center text-white font-bold text-xl shadow-xs flex-shrink-0"
              style={{ backgroundColor: project.color || '#6366f1' }}
            >
              {project.name.charAt(0).toUpperCase()}
            </div>
            <div>
              <div className="flex items-center gap-2.5 flex-wrap">
                <h1 className="ex-titulo">
                  {project.name}
                </h1>
                <StatusBadge status={project.status} size="sm" />
                <PriorityBadge priority={project.priority} size="sm" />
                {project.isArchived && (
                  <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-slate-200 text-fg-muted">
                    Arquivado
                  </span>
                )}
              </div>
              {project.description && (
                <p className="text-xs text-fg-subtle mt-1 max-w-2xl leading-relaxed">
                  {project.description}
                </p>
              )}
            </div>
          </div>

          {/* Action buttons */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowAISummary(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-semibold bg-brand-50 border border-brand-200/70 text-brand-700 hover:bg-brand-100 transition-colors shadow-card"
            >
              <Sparkles className="w-3.5 h-3.5 text-brand-600" />
              <span>Resumo Prisma IA</span>
            </button>

            {(canManageWorkflow || workflowActive) && (
              <button
                type="button"
                onClick={() => canManageWorkflow && setShowWorkflow(true)}
                disabled={!canManageWorkflow}
                title={canManageWorkflow ? 'Configurar os fluxos de etapas' : 'Fluxos de etapas ativos (só o gerente, Admins e o Proprietário configuram)'}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-semibold border transition-colors shadow-card ${
                  workflowActive
                    ? 'bg-success-soft border-emerald-200 text-success-fg hover:bg-emerald-100'
                    : 'bg-surface border-line text-fg-muted hover:bg-hover'
                } disabled:cursor-default`}
              >
                <Workflow className="w-3.5 h-3.5" />
                <span>{workflowActive ? (activeFlowCount > 1 ? `${activeFlowCount} fluxos de etapas` : 'Fluxo de etapas ativo') : 'Fluxo de etapas'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => onOpenNewTaskModal(project.id)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-bold bg-primary hover:bg-primary-hover text-on-primary transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Nova Tarefa</span>
            </button>

            <div className="flex items-center border border-line rounded-xl bg-surface-sunken p-0.5">
              <button
                type="button"
                onClick={() => setShowEditModal(true)}
                title="Editar Configurações"
                className="p-1.5 text-fg-subtle hover:text-fg hover:bg-surface rounded-full transition-colors"
              >
                <Settings className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={handleArchiveProject}
                title={project.isArchived ? 'Desarquivar' : 'Arquivar Projeto'}
                className="p-1.5 text-fg-subtle hover:text-fg hover:bg-surface rounded-full transition-colors"
              >
                <Archive className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={handleDeleteProject}
                title="Excluir Projeto"
                className="p-1.5 text-danger hover:text-danger-fg hover:bg-danger-soft rounded-full transition-colors"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Project Metrics Summary Bar */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mt-6 pt-6 border-t border-divider">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center">
              <Clock className="w-4 h-4" />
            </div>
            <div>
              <span className="text-[11px] font-semibold text-fg-placeholder uppercase tracking-wider block">
                Total de Tarefas
              </span>
              <span className="text-base font-bold text-fg">{totalTasks}</span>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-success-soft text-success flex items-center justify-center">
              <CheckCircle2 className="w-4 h-4" />
            </div>
            <div>
              <span className="text-[11px] font-semibold text-fg-placeholder uppercase tracking-wider block">
                Concluídas
              </span>
              <span className="text-base font-bold text-success">{completedTasks}</span>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-danger-soft text-danger flex items-center justify-center">
              <AlertCircle className="w-4 h-4" />
            </div>
            <div>
              <span className="text-[11px] font-semibold text-fg-placeholder uppercase tracking-wider block">
                Atrasadas
              </span>
              <span className="text-base font-bold text-danger">{overdueTasks}</span>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between text-xs mb-1.5">
              <span className="text-[11px] font-semibold text-fg-placeholder uppercase tracking-wider">
                Progresso
              </span>
              <span className="font-bold text-brand-600">{progressPercent}%</span>
            </div>
            <ProgressBar progress={progressPercent} size="sm" color="brand" />
          </div>
        </div>
      </div>

      {/* View Switcher Tabs: Kanban, Lista, Calendário */}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-line pb-2">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveView('kanban')}
            className={`flex items-center gap-1.5 h-9 px-4 text-sm rounded-full border-[1.5px] transition-colors ${
              activeView === 'kanban'
                ? 'bg-brand-400 border-brand-400 text-brand-900 dark:text-noite font-bold'
                : 'bg-surface border-line-strong text-fg-muted font-semibold hover:border-brand-600 hover:text-fg'
            }`}
          >
            <Kanban className="w-3.5 h-3.5" />
            <span>Kanban</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveView('list')}
            className={`flex items-center gap-1.5 h-9 px-4 text-sm rounded-full border-[1.5px] transition-colors ${
              activeView === 'list'
                ? 'bg-brand-400 border-brand-400 text-brand-900 dark:text-noite font-bold'
                : 'bg-surface border-line-strong text-fg-muted font-semibold hover:border-brand-600 hover:text-fg'
            }`}
          >
            <List className="w-3.5 h-3.5" />
            <span>Lista</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveView('calendar')}
            className={`flex items-center gap-1.5 h-9 px-4 text-sm rounded-full border-[1.5px] transition-colors ${
              activeView === 'calendar'
                ? 'bg-brand-400 border-brand-400 text-brand-900 dark:text-noite font-bold'
                : 'bg-surface border-line-strong text-fg-muted font-semibold hover:border-brand-600 hover:text-fg'
            }`}
          >
            <Calendar className="w-3.5 h-3.5" />
            <span>Calendário</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveView('by-assignee')}
            className={`flex items-center gap-1.5 h-9 px-4 text-sm rounded-full border-[1.5px] transition-colors ${
              activeView === 'by-assignee'
                ? 'bg-brand-400 border-brand-400 text-brand-900 dark:text-noite font-bold'
                : 'bg-surface border-line-strong text-fg-muted font-semibold hover:border-brand-600 hover:text-fg'
            }`}
          >
            <UsersRound className="w-3.5 h-3.5" />
            <span>Por responsável</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          {(activeView === 'kanban' || activeView === 'list') && (
            <button
              type="button"
              role="switch"
              aria-checked={showCompleted}
              onClick={() => setShowCompleted(!showCompleted)}
              title={
                showCompleted
                  ? 'Ocultar as tarefas concluídas do Kanban e da Lista'
                  : 'Exibir as tarefas concluídas no Kanban e na Lista'
              }
              className="group flex items-center gap-2 h-9 px-1 rounded-full text-xs font-semibold text-fg-muted hover:text-fg focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40"
            >
              <span
                aria-hidden="true"
                className={`relative w-8 h-[18px] rounded-full transition-colors ${
                  showCompleted ? 'bg-primary' : 'bg-slate-300 group-hover:bg-slate-400'
                }`}
              >
                <span
                  className={`absolute top-0.5 left-0.5 w-3.5 h-3.5 rounded-full bg-white shadow-sm transition-transform ${
                    showCompleted ? 'translate-x-3.5' : 'translate-x-0'
                  }`}
                />
              </span>
              <span>Mostrar concluídas</span>
            </button>
          )}

          <span className="text-xs text-fg-placeholder font-medium">
            {projectTasks.length} {projectTasks.length === 1 ? 'tarefa' : 'tarefas'} no projeto
            {!showCompleted && hiddenCompletedCount > 0 && (activeView === 'kanban' || activeView === 'list') && (
              <> · {hiddenCompletedCount} {hiddenCompletedCount === 1 ? 'concluída oculta' : 'concluídas ocultas'}</>
            )}
          </span>
        </div>
      </div>

      {/* View Content */}
      {activeView === 'kanban' && (
        <KanbanBoard
          projectId={project.id}
          tasks={boardTasks}
          onSelectTask={onSelectTask}
          onUpdateTaskStatus={updateTaskStatus}
          onQuickAddTask={(colStatus) => onOpenNewTaskModal(project.id, colStatus)}
        />
      )}

      {activeView === 'list' && (
        <TaskListView
          projectId={project.id}
          tasks={boardTasks}
          onSelectTask={onSelectTask}
          onUpdateTaskStatus={updateTaskStatus}
          onUpdateTaskPriority={updateTaskPriority}
        />
      )}

      {activeView === 'calendar' && (
        <TaskCalendarView tasks={projectTasks} onSelectTask={onSelectTask} />
      )}

      {activeView === 'by-assignee' && (
        // key: ao trocar de projeto, o filtro de pessoa recomeça em "Todas".
        <AssigneeView key={project.id} projectId={project.id} tasks={projectTasks} onSelectTask={onSelectTask} />
      )}

      {/* Edit Project Modal */}
      {showEditModal && (
        <ProjectModal
          isOpen={showEditModal}
          onClose={() => setShowEditModal(false)}
          projectToEdit={project}
        />
      )}

      {showWorkflow && (
        <ProjectWorkflowSettings isOpen={showWorkflow} onClose={() => setShowWorkflow(false)} project={project} />
      )}

      {/* AI Summary Modal */}
      {showAISummary && (
        <ProjectSummaryAIModal
          isOpen={showAISummary}
          onClose={() => setShowAISummary(false)}
          project={project}
          tasks={projectTasks}
        />
      )}
    </div>
  );
};
