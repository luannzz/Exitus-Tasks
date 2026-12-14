import React, { useState, useMemo } from 'react';
import { Search, FolderKanban, CheckSquare, ListTree, Users, Tag, ArrowRight } from 'lucide-react';
import { Modal } from '../ui/Modal.tsx';
import { useWorkspace } from '../../contexts/WorkspaceContext.tsx';
import { Task, Project, ROLE_LABELS } from '../../types/index.ts';
import { PriorityBadge, StatusBadge } from '../ui/Badge.tsx';
import { useTaskStatuses } from '../../hooks/useTaskStatuses.ts';
import { resolveMemberName } from '../../utils/memberName.ts';

interface GlobalSearchModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectTask: (task: Task) => void;
  onSelectProject: (project: Project) => void;
}

export const GlobalSearchModal: React.FC<GlobalSearchModalProps> = ({
  isOpen,
  onClose,
  onSelectTask,
  onSelectProject,
}) => {
  const { projects, tasks, members, tags } = useWorkspace();
  const { taskColor } = useTaskStatuses();
  const [query, setQuery] = useState('');

  const filteredResults = useMemo(() => {
    if (!query.trim()) return null;
    const q = query.toLowerCase().trim();

    const matchedProjects = projects.filter(
      (p) => p.name.toLowerCase().includes(q) || p.description.toLowerCase().includes(q)
    );

    const matchedTasks = tasks.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        (t.description && t.description.toLowerCase().includes(q))
    );

    const matchedMembers = members.filter(
      (m) =>
        m.displayName.toLowerCase().includes(q) ||
        m.email.toLowerCase().includes(q)
    );

    const matchedTags = tags.filter((tg) => tg.name.toLowerCase().includes(q));

    return {
      projects: matchedProjects,
      tasks: matchedTasks,
      members: matchedMembers,
      tags: matchedTags,
      totalCount:
        matchedProjects.length +
        matchedTasks.length +
        matchedMembers.length +
        matchedTags.length,
    };
  }, [query, projects, tasks, members, tags]);

  return (
    <Modal isOpen={isOpen} onClose={onClose} maxWidth="2xl">
      <div className="-mt-2">
        {/* Search input bar */}
        <div className="relative">
          <Search className="w-5 h-5 text-fg-placeholder absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Pesquisar projetos, tarefas, membros ou tags..."
            className="w-full pl-11 pr-4 py-3 bg-surface-sunken border border-line rounded-xl text-sm text-fg focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500 transition-all"
          />
        </div>

        {/* Results Container */}
        <div className="mt-4 max-h-[60vh] overflow-y-auto divide-y divide-divider">
          {!query.trim() ? (
            <div className="py-12 text-center text-fg-placeholder text-xs">
              Digite para buscar em todos os projetos, tarefas, membros e tags do workspace ativo.
            </div>
          ) : filteredResults && filteredResults.totalCount === 0 ? (
            <div className="py-12 text-center text-fg-subtle text-xs">
              Nenhum resultado encontrado para "{query}".
            </div>
          ) : (
            <>
              {/* Projects */}
              {filteredResults && filteredResults.projects.length > 0 && (
                <div className="py-3">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-fg-placeholder px-2 mb-1.5 flex items-center gap-1.5">
                    <FolderKanban className="w-3.5 h-3.5 text-brand-500" />
                    Projetos ({filteredResults.projects.length})
                  </span>
                  <div className="space-y-1 mt-1">
                    {filteredResults.projects.map((proj) => (
                      <button
                        key={proj.id}
                        onClick={() => {
                          onSelectProject(proj);
                          onClose();
                        }}
                        className="w-full flex items-center justify-between p-2.5 rounded-lg hover:bg-brand-50/60 text-left transition-colors group"
                      >
                        <div className="flex items-center gap-3">
                          <span
                            className="w-3 h-3 rounded-full flex-shrink-0"
                            style={{ backgroundColor: proj.color || '#6366f1' }}
                          />
                          <div>
                            <p className="text-sm font-medium text-fg group-hover:text-brand-600">
                              {proj.name}
                            </p>
                            {proj.description && (
                              <p className="text-xs text-fg-subtle line-clamp-1">{proj.description}</p>
                            )}
                          </div>
                        </div>
                        <ArrowRight className="w-4 h-4 text-fg-placeholder group-hover:text-brand-600 opacity-0 group-hover:opacity-100 transition-all" />
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Tasks */}
              {filteredResults && filteredResults.tasks.length > 0 && (
                <div className="py-3">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-fg-placeholder px-2 mb-1.5 flex items-center gap-1.5">
                    <CheckSquare className="w-3.5 h-3.5 text-blue-500" />
                    Tarefas ({filteredResults.tasks.length})
                  </span>
                  <div className="space-y-1 mt-1">
                    {filteredResults.tasks.map((task) => (
                      <button
                        key={task.id}
                        onClick={() => {
                          onSelectTask(task);
                          onClose();
                        }}
                        className="w-full flex items-center justify-between p-2.5 rounded-lg hover:bg-brand-50/60 text-left transition-colors group"
                      >
                        <div className="flex items-center gap-3 min-w-0 pr-2">
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-fg group-hover:text-brand-600 truncate">
                              {task.title}
                            </p>
                            <div className="flex items-center gap-2 mt-1">
                              <StatusBadge status={task.status} color={taskColor(task)} size="sm" />
                              <PriorityBadge priority={task.priority} size="sm" />
                              {resolveMemberName(members, task.assigneeId, task.assigneeName) && (
                                <span className="text-xs text-fg-placeholder">
                                  Resp: {resolveMemberName(members, task.assigneeId, task.assigneeName)}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                        <ArrowRight className="w-4 h-4 text-fg-placeholder group-hover:text-brand-600 opacity-0 group-hover:opacity-100 transition-all flex-shrink-0" />
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Members */}
              {filteredResults && filteredResults.members.length > 0 && (
                <div className="py-3">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-fg-placeholder px-2 mb-1.5 flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5 text-success" />
                    Membros ({filteredResults.members.length})
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 mt-1">
                    {filteredResults.members.map((m) => (
                      <div
                        key={m.id}
                        className="flex items-center gap-2.5 p-2 rounded-lg bg-surface-sunken border border-divider"
                      >
                        <div className="w-7 h-7 rounded-full bg-slate-200 text-fg-muted flex items-center justify-center font-bold text-xs">
                          {m.displayName.charAt(0).toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-fg truncate">
                            {m.displayName}
                          </p>
                          <p className="text-[11px] text-fg-subtle truncate">{m.email}</p>
                        </div>
                        <span className="ml-auto text-[10px] px-1.5 py-0.5 rounded bg-slate-200 text-fg-muted font-medium">
                          {ROLE_LABELS[m.role] || m.role}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Tags */}
              {filteredResults && filteredResults.tags.length > 0 && (
                <div className="py-3">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-fg-placeholder px-2 mb-1.5 flex items-center gap-1.5">
                    <Tag className="w-3.5 h-3.5 text-warning" />
                    Tags ({filteredResults.tags.length})
                  </span>
                  <div className="flex flex-wrap gap-2 mt-1.5 px-2">
                    {filteredResults.tags.map((tg) => (
                      <span
                        key={tg.id}
                        className="px-2.5 py-1 rounded-full text-xs font-medium text-white shadow-xs"
                        style={{ backgroundColor: tg.color }}
                      >
                        {tg.name}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </Modal>
  );
};
