/**
 * Peças visuais compartilhadas pelas telas de Sprints (P-006).
 */
import React from 'react';
import type { Sprint, SprintPhase, WorkspaceMember } from '../../types/index.ts';
import { SPRINT_PHASE_LABEL, isSprintPastEnd, sprintPhase } from '../../utils/sprints.ts';
import { Avatar } from '../ui/Avatar.tsx';

export const inputClass =
  'w-full text-sm border border-slate-200 rounded-lg p-2.5 bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-600';
export const labelClass = 'block text-xs font-semibold text-slate-700 mb-1';
export const primaryBtn =
  'inline-flex items-center justify-center gap-1.5 h-9 px-4 rounded-full text-xs font-bold text-white bg-brand-600 hover:bg-brand-700 shadow-sm transition-colors disabled:opacity-50 disabled:cursor-not-allowed';
export const secondaryBtn =
  'inline-flex items-center justify-center gap-1.5 h-9 px-4 rounded-full text-xs font-bold text-slate-700 bg-white border border-slate-200 hover:bg-brand-50 hover:text-brand-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed';
export const ghostBtn =
  'inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-full text-xs font-semibold text-slate-600 hover:bg-slate-100 transition-colors';

const PHASE_STYLE: Record<SprintPhase, string> = {
  active: 'bg-brand-100 text-brand-700',
  planned: 'bg-amber-50 text-amber-700',
  closed: 'bg-slate-100 text-slate-500',
};

export const SprintPhaseBadge: React.FC<{ sprint: Sprint }> = ({ sprint }) => {
  const phase = sprintPhase(sprint);
  const late = isSprintPastEnd(sprint);
  return (
    <span className="inline-flex items-center gap-1.5 flex-wrap">
      <span className={`inline-flex items-center h-[22px] px-2.5 rounded-full text-[11.5px] font-bold whitespace-nowrap ${PHASE_STYLE[phase]}`}>
        {SPRINT_PHASE_LABEL[phase]}
      </span>
      {late && (
        <span className="inline-flex items-center h-[22px] px-2.5 rounded-full text-[11.5px] font-bold whitespace-nowrap bg-rose-50 text-rose-600">
          Período terminou
        </span>
      )}
    </span>
  );
};

/** Avatares empilhados (até `max`), com o restante em "+N". */
export const MemberStack: React.FC<{ ids: string[]; members: WorkspaceMember[]; max?: number }> = ({ ids, members, max = 4 }) => {
  const list = ids
    .map((id) => members.find((m) => m.userId === id))
    .filter((m): m is WorkspaceMember => !!m);
  if (list.length === 0) return <span className="text-xs text-slate-400">Sem participantes</span>;
  const shown = list.slice(0, max);
  return (
    <span className="inline-flex items-center" title={list.map((m) => m.displayName).join(', ')}>
      {shown.map((m, i) => (
        <span key={m.userId} className={`rounded-full ring-2 ring-white ${i > 0 ? '-ml-2' : ''}`}>
          <Avatar name={m.displayName} photoURL={m.photoURL} size="xs" />
        </span>
      ))}
      {list.length > max && (
        <span className="-ml-2 w-6 h-6 rounded-full ring-2 ring-white bg-slate-100 text-slate-600 text-[10px] font-bold grid place-items-center">
          +{list.length - max}
        </span>
      )}
    </span>
  );
};
