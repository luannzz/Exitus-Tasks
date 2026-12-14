/**
 * Área de Sprints (P-006): visão geral das sprints do workspace e acesso aos
 * detalhes de cada uma. As sprints reúnem tarefas de vários projetos; os
 * números vêm sempre das tarefas reais.
 */
import React, { useMemo, useState } from 'react';
import { AlertTriangle, CalendarDays, ChevronDown, ChevronRight, IterationCw, Plus } from 'lucide-react';
import type { Sprint, SprintPhase, Task } from '../../types/index.ts';
import { useWorkspace } from '../../contexts/WorkspaceContext.tsx';
import { useTaskStatuses } from '../../hooks/useTaskStatuses.ts';
import { canCreateSprint, formatSprintPeriod, sprintMetrics, sprintPhase } from '../../utils/sprints.ts';
import { ProgressBar } from '../ui/ProgressBar.tsx';
import { EmptyState } from '../ui/EmptyState.tsx';
import { SprintFormModal } from './SprintFormModal.tsx';
import { SprintDetailView } from './SprintDetailView.tsx';
import { MemberStack, SprintPhaseBadge, primaryBtn } from './sprintUi.tsx';

interface Props {
  onSelectTask: (task: Task) => void;
  // Abre a janela de nova tarefa já vinculada à sprint.
  onNewDemand: (sprintId: string, projectId?: string) => void;
}

const SECTIONS: { phase: SprintPhase; title: string; empty: string }[] = [
  { phase: 'active', title: 'Em andamento', empty: 'Nenhuma sprint em andamento.' },
  { phase: 'planned', title: 'Planejadas', empty: 'Nenhuma sprint planejada.' },
  { phase: 'closed', title: 'Encerradas', empty: 'Nenhuma sprint encerrada.' },
];

export const SprintsView: React.FC<Props> = ({ onSelectTask, onNewDemand }) => {
  const { sprints, tasks, projects, members, userRole } = useWorkspace();
  const { isTaskDone } = useTaskStatuses();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [showClosed, setShowClosed] = useState(false);

  const selected = sprints.find((sp) => sp.id === selectedId) || null;

  const byPhase = useMemo(() => {
    const groups: Record<SprintPhase, Sprint[]> = { active: [], planned: [], closed: [] };
    sprints.forEach((sp) => groups[sprintPhase(sp)].push(sp));
    groups.active.sort((a, b) => a.endDate.localeCompare(b.endDate));
    groups.planned.sort((a, b) => a.startDate.localeCompare(b.startDate));
    groups.closed.sort((a, b) => (b.closedAt || '').localeCompare(a.closedAt || ''));
    return groups;
  }, [sprints]);

  if (selected) {
    return (
      <SprintDetailView
        sprint={selected}
        onBack={() => setSelectedId(null)}
        onSelectTask={onSelectTask}
        onNewDemand={(projectId) => onNewDemand(selected.id, projectId)}
      />
    );
  }

  const canCreate = canCreateSprint(userRole);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="ex-titulo">Sprints</h1>
          <p className="text-sm text-slate-600 mt-1">Planejamento e acompanhamento das demandas de todos os projetos.</p>
        </div>
        {canCreate && (
          <button type="button" onClick={() => setCreating(true)} className={`${primaryBtn} self-start sm:self-auto`}>
            <Plus className="w-4 h-4" /> Nova sprint
          </button>
        )}
      </div>

      {sprints.length === 0 ? (
        <div className="py-10">
          <EmptyState
            icon={IterationCw}
            title="Nenhuma sprint ainda"
            description="Crie uma sprint para planejar a semana: escolha os projetos, os participantes e adicione as demandas. Cada demanda é uma tarefa real no projeto."
            actionText={canCreate ? '+ Nova sprint' : undefined}
            onAction={canCreate ? () => setCreating(true) : undefined}
          />
        </div>
      ) : (
        SECTIONS.map(({ phase, title, empty }) => {
          const list = byPhase[phase];
          const collapsible = phase === 'closed';
          const open = !collapsible || showClosed;
          if (phase !== 'active' && list.length === 0) return null;
          return (
            <section key={phase} aria-labelledby={`sprints-${phase}`}>
              <div className="flex items-center gap-2 mb-2">
                {collapsible ? (
                  <button
                    type="button"
                    onClick={() => setShowClosed((v) => !v)}
                    aria-expanded={open}
                    className="inline-flex items-center gap-1 text-[12px] font-bold uppercase tracking-[0.08em] text-slate-500 hover:text-slate-800"
                    id={`sprints-${phase}`}
                  >
                    {open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                    {title}
                  </button>
                ) : (
                  <h2 id={`sprints-${phase}`} className="text-[12px] font-bold uppercase tracking-[0.08em] text-slate-500">
                    {title}
                  </h2>
                )}
                <span className="text-[11px] font-bold text-slate-400 tabular-nums">{list.length}</span>
              </div>

              {open && (
                <div className="bg-white rounded-2xl border border-slate-200 shadow-xs divide-y divide-slate-100 overflow-hidden">
                  {list.length === 0 && <p className="px-5 py-6 text-sm text-slate-400">{empty}</p>}
                  {list.map((sp) => {
                    const own = tasks.filter((t) => t.sprintId === sp.id);
                    const m = sprintMetrics(own, isTaskDone);
                    const sprintProjects = sp.projectIds
                      .map((id) => projects.find((p) => p.id === id))
                      .filter(Boolean);
                    return (
                      <button
                        key={sp.id}
                        type="button"
                        onClick={() => setSelectedId(sp.id)}
                        className="w-full text-left px-4 sm:px-5 py-4 grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_200px_150px] gap-3 md:gap-6 md:items-center hover:bg-brand-50/50 transition-colors group"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[15px] font-bold text-slate-900 group-hover:text-brand-600 truncate">{sp.name}</span>
                            <SprintPhaseBadge sprint={sp} />
                          </div>
                          <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-500">
                            <span className="inline-flex items-center gap-1.5">
                              <CalendarDays className="w-3.5 h-3.5" /> {formatSprintPeriod(sp)}
                            </span>
                            <span className="inline-flex items-center gap-1.5 min-w-0">
                              {sprintProjects.slice(0, 4).map((p) => (
                                <span key={p!.id} className="inline-flex items-center gap-1">
                                  <span className="w-2 h-2 rounded-full" style={{ backgroundColor: p!.color || '#6366f1' }} />
                                  {p!.name}
                                </span>
                              ))}
                              {sprintProjects.length > 4 && <span>+{sprintProjects.length - 4}</span>}
                            </span>
                            <MemberStack ids={sp.participantIds} members={members} />
                          </div>
                        </div>

                        <div>
                          <div className="flex items-baseline justify-between mb-1.5 text-xs">
                            <span className="font-semibold text-slate-500 tabular-nums">
                              {m.done}/{m.total} demandas
                            </span>
                            <span className="font-extrabold text-slate-900 tabular-nums">{m.progress}%</span>
                          </div>
                          <ProgressBar progress={m.progress} size="sm" />
                        </div>

                        <div className="text-xs">
                          {m.overdue > 0 ? (
                            <span className="inline-flex items-center gap-1 font-bold text-rose-600">
                              <AlertTriangle className="w-3.5 h-3.5" /> {m.overdue} atrasada{m.overdue > 1 ? 's' : ''}
                            </span>
                          ) : (
                            <span className="text-slate-400">{m.pending > 0 ? `${m.pending} pendente${m.pending > 1 ? 's' : ''}` : m.total ? 'Tudo concluído' : 'Sem demandas'}</span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>
          );
        })
      )}

      <SprintFormModal isOpen={creating} onClose={() => setCreating(false)} onSaved={(sp) => setSelectedId(sp.id)} />
    </div>
  );
};
