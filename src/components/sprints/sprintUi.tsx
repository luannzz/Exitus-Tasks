/**
 * Peças visuais compartilhadas pelas telas de Sprints (P-006).
 */
import React from 'react';
import type { Sprint, SprintPhase, WorkspaceMember } from '../../types/index.ts';
import { SPRINT_PHASE_LABEL, isSprintPastEnd, sprintPhase } from '../../utils/sprints.ts';
import { Avatar } from '../ui/Avatar.tsx';

// Campos e botões do módulo, com as classes do design system (index.css e ui/Button).
export const inputClass = 'ds-input';
export const labelClass = 'ds-label';
const btnBase =
  'inline-flex items-center justify-center gap-1.5 h-9 rounded-pill text-label transition-colors disabled:opacity-40 disabled:cursor-not-allowed';
export const primaryBtn = `${btnBase} px-4 bg-primary text-on-primary hover:bg-primary-hover`;
export const secondaryBtn = `${btnBase} px-4 bg-secondary text-secondary-fg border border-secondary-border hover:bg-secondary-hover hover:border-line-strong`;
export const ghostBtn = `${btnBase} px-3 text-fg-muted hover:bg-hover hover:text-fg`;

const PHASE_STYLE: Record<SprintPhase, string> = {
  active: 'bg-brand-100 text-brand-700',
  planned: 'bg-warning-soft text-warning-fg',
  closed: 'bg-surface-sunken text-fg-subtle',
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
        <span className="inline-flex items-center h-[22px] px-2.5 rounded-full text-[11.5px] font-bold whitespace-nowrap bg-danger-soft text-danger">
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
  if (list.length === 0) return <span className="text-xs text-fg-placeholder">Sem participantes</span>;
  const shown = list.slice(0, max);
  return (
    <span className="inline-flex items-center" title={list.map((m) => m.displayName).join(', ')}>
      {shown.map((m, i) => (
        <span key={m.userId} className={`rounded-full ring-2 ring-white ${i > 0 ? '-ml-2' : ''}`}>
          <Avatar name={m.displayName} photoURL={m.photoURL} size="xs" />
        </span>
      ))}
      {list.length > max && (
        <span className="-ml-2 w-6 h-6 rounded-full ring-2 ring-white bg-surface-sunken text-fg-muted text-[10px] font-bold grid place-items-center">
          +{list.length - max}
        </span>
      )}
    </span>
  );
};
