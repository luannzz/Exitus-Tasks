import React from 'react';
import { PriorityLevel, TaskStatus, ProjectStatus, WorkspaceRole, ROLE_LABELS } from '../../types/index.ts';

interface BadgeProps {
  children: React.ReactNode;
  variant?: 'default' | 'outline' | 'blue' | 'emerald' | 'amber' | 'rose' | 'purple' | 'slate';
  size?: 'sm' | 'md';
  className?: string;
}

export const Badge: React.FC<BadgeProps> = ({
  children,
  variant = 'default',
  size = 'sm',
  className = '',
}) => {
  const sizeClasses = size === 'sm' ? 'h-[22px] px-2.5 text-[11.5px]' : 'h-[26px] px-[11px] text-[12.5px]';

  // Chips de status do DS: pílula, peso 700, fundo suave + texto escuro
  const variantClasses = {
    default: 'bg-slate-100 text-slate-600',
    outline: 'bg-white border-[1.5px] border-slate-300 text-slate-600',
    blue: 'bg-brand-100 text-brand-700',
    emerald: 'bg-emerald-50 text-emerald-600',
    amber: 'bg-amber-50 text-amber-600',
    rose: 'bg-rose-50 text-rose-600',
    purple: 'bg-brand-200 text-brand-900',
    slate: 'bg-slate-100 text-slate-600',
  }[variant];

  return (
    <span
      className={`inline-flex items-center font-bold rounded-full whitespace-nowrap ${sizeClasses} ${variantClasses} ${className}`}
    >
      {children}
    </span>
  );
};

export const PriorityBadge: React.FC<{ priority: PriorityLevel; size?: 'sm' | 'md' }> = ({
  priority,
  size = 'sm',
}) => {
  const map: Record<PriorityLevel, { variant: 'slate' | 'blue' | 'amber' | 'rose'; label: string }> = {
    Baixa: { variant: 'slate', label: 'Baixa' },
    Média: { variant: 'blue', label: 'Média' },
    Alta: { variant: 'amber', label: 'Alta' },
    Urgente: { variant: 'rose', label: 'Urgente' },
  };

  const item = map[priority] || map.Média;

  return (
    <Badge variant={item.variant} size={size}>
      {item.label}
    </Badge>
  );
};

// `color` (cor do StatusItem do workspace) tem prioridade: é assim que status de
// tarefa renomeados/personalizados mantêm sua cor. Sem ela, usa o mapa abaixo
// (também usado para status de projeto).
export const StatusBadge: React.FC<{ status: TaskStatus; size?: 'sm' | 'md'; color?: string }> = ({
  status,
  size = 'sm',
  color,
}) => {
  if (color) {
    const sizeClasses = size === 'sm' ? 'h-[22px] px-2.5 text-[11.5px]' : 'h-[26px] px-[11px] text-[12.5px]';
    return (
      <span
        className={`inline-flex items-center gap-1.5 font-bold rounded-full whitespace-nowrap bg-slate-100 text-slate-700 ${sizeClasses}`}
      >
        <span className="w-[7px] h-[7px] rounded-full flex-shrink-0" style={{ backgroundColor: color }} />
        {status}
      </span>
    );
  }

  const map: Record<string, { variant: 'slate' | 'blue' | 'purple' | 'amber' | 'emerald'; label: string }> = {
    Backlog: { variant: 'slate', label: 'Backlog' },
    'A fazer': { variant: 'blue', label: 'A Fazer' },
    'Em andamento': { variant: 'amber', label: 'Em Andamento' },
    'Em revisão': { variant: 'purple', label: 'Em Revisão' },
    Concluído: { variant: 'emerald', label: 'Concluído' },
  };

  // Status personalizados (fora dos padrões do sistema) exibem o próprio nome
  const item = map[status] || { variant: 'slate' as const, label: status };
  return (
    <Badge variant={item.variant} size={size}>
      {item.label}
    </Badge>
  );
};

export const ProjectStatusBadge: React.FC<{ status: ProjectStatus }> = ({ status }) => {
  const map: Record<ProjectStatus, { variant: 'slate' | 'blue' | 'amber' | 'emerald' | 'rose'; label: string }> = {
    Planejamento: { variant: 'blue', label: 'Planejamento' },
    'Em andamento': { variant: 'emerald', label: 'Em Andamento' },
    'Em pausa': { variant: 'amber', label: 'Em Pausa' },
    Concluído: { variant: 'slate', label: 'Concluído' },
    Cancelado: { variant: 'rose', label: 'Cancelado' },
  };

  const item = map[status] || map.Planejamento;
  return <Badge variant={item.variant}>{item.label}</Badge>;
};

export const RoleBadge: React.FC<{ role: WorkspaceRole }> = ({ role }) => {
  const map: Record<WorkspaceRole, { variant: 'purple' | 'blue' | 'emerald' | 'slate' }> = {
    Owner: { variant: 'purple' },
    Admin: { variant: 'blue' },
    Member: { variant: 'emerald' },
    Viewer: { variant: 'slate' },
  };
  return <Badge variant={map[role]?.variant || 'slate'}>{ROLE_LABELS[role] || role}</Badge>;
};
