import React, { useState, useMemo } from 'react';
import { Project, ProjectStatus } from '../../types/index.ts';
import { useTaskStatuses } from '../../hooks/useTaskStatuses.ts';
import { useWorkspace } from '../../contexts/WorkspaceContext.tsx';
import { resolveMemberName } from '../../utils/memberName.ts';
import { StatusBadge, PriorityBadge } from '../ui/Badge.tsx';
import { ProgressBar } from '../ui/ProgressBar.tsx';
import { Plus, Search, Filter, FolderKanban, Users, Clock, AlertCircle } from 'lucide-react';

interface ProjectsOverviewViewProps {
  onSelectProject: (project: Project) => void;
  onOpenNewProjectModal: () => void;
}

export const ProjectsOverviewView: React.FC<ProjectsOverviewViewProps> = ({
  onSelectProject,
  onOpenNewProjectModal,
}) => {
  const { projects, tasks, members } = useWorkspace();
  const { isTaskDone } = useTaskStatuses();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [showArchived, setShowArchived] = useState(false);

  const filteredProjects = useMemo(() => {
    const seen = new Set<string>();
    return projects.filter((p) => {
      if (!p?.id || seen.has(p.id)) return false;
      seen.add(p.id);

      if (!showArchived && p.isArchived) return false;
      if (showArchived && !p.isArchived) return false;

      if (
        search &&
        !p.name.toLowerCase().includes(search.toLowerCase()) &&
        !(p.description && p.description.toLowerCase().includes(search.toLowerCase()))
      ) {
        return false;
      }

      if (statusFilter !== 'ALL' && p.status !== statusFilter) return false;

      return true;
    });
  }, [projects, search, statusFilter, showArchived]);

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="ex-titulo">
            {showArchived ? 'Projetos Arquivados' : 'Todos os Projetos'}
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Gerencie o ciclo de vida, status e metas estratégicas de cada projeto.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowArchived(!showArchived)}
            className={`px-3 py-2 rounded-full text-xs font-bold border transition-colors ${
              showArchived
                ? 'bg-slate-800 text-white border-slate-800'
                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
            }`}
          >
            {showArchived ? 'Ver Projetos Ativos' : 'Ver Arquivados'}
          </button>

          <button
            type="button"
            onClick={onOpenNewProjectModal}
            className="inline-flex items-center gap-2 px-4 py-2 bg-brand-600 hover:bg-brand-700 text-white rounded-full text-xs font-bold shadow-xs transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>Novo Projeto</span>
          </button>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-3.5 rounded-2xl border border-slate-200 shadow-sm">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por nome ou objetivo do projeto..."
            className="w-full pl-9 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500/20"
          />
        </div>

        <div className="flex items-center gap-2">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="text-xs bg-white border border-slate-200 rounded-lg p-2 text-slate-800 font-medium"
          >
            <option value="ALL">Todos os status</option>
            <option value="Planejamento">Planejamento</option>
            <option value="Em andamento">Em andamento</option>
            <option value="Em pausa">Em pausa</option>
            <option value="Concluído">Concluído</option>
            <option value="Cancelado">Cancelado</option>
          </select>
        </div>
      </div>

      {/* Projects Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {filteredProjects.map((project) => {
          const projectTasks = tasks.filter((t) => t.projectId === project.id);
          const completedTasks = projectTasks.filter((t) => isTaskDone(t)).length;
          const pct =
            projectTasks.length > 0
              ? Math.round((completedTasks / projectTasks.length) * 100)
              : 0;

          return (
            <div
              key={project.id}
              onClick={() => onSelectProject(project)}
              className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-2xs hover:shadow-md hover:border-brand-300 transition-all cursor-pointer flex flex-col justify-between group"
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <span
                      className="w-3.5 h-3.5 rounded-full flex-shrink-0"
                      style={{ backgroundColor: project.color || '#6366f1' }}
                    />
                    <h3 className="text-base font-bold text-slate-900 group-hover:text-brand-600 transition-colors">
                      {project.name}
                    </h3>
                  </div>
                  <StatusBadge status={project.status} size="sm" />
                </div>

                {project.description && (
                  <p className="text-xs text-slate-500 mt-2.5 line-clamp-2 leading-relaxed">
                    {project.description}
                  </p>
                )}

                <div className="flex items-center gap-2 mt-4">
                  <PriorityBadge priority={project.priority} size="sm" />
                  {resolveMemberName(members, project.leadId, project.leadName) && (
                    <span className="text-[11px] text-slate-400">Responsável: {resolveMemberName(members, project.leadId, project.leadName)}</span>
                  )}
                </div>
              </div>

              <div className="mt-6 pt-4 border-t border-slate-100 space-y-2">
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span>
                    {completedTasks} de {projectTasks.length} tarefas concluídas
                  </span>
                  <span className="font-bold text-slate-700">{pct}%</span>
                </div>
                <ProgressBar progress={pct} size="xs" color="brand" />
              </div>
            </div>
          );
        })}

        {filteredProjects.length === 0 && (
          <div className="col-span-full py-16 text-center text-slate-400 text-xs bg-white rounded-2xl border border-dashed border-slate-200">
            Nenhum projeto encontrado.
          </div>
        )}
      </div>
    </div>
  );
};
