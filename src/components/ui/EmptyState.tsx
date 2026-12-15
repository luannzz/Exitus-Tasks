import React from 'react';
import { LucideIcon } from 'lucide-react';
import { Conexoes } from './Conexoes.tsx';

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description?: string;
  actionText?: string;
  onAction?: () => void;
  secondaryActionText?: string;
  onSecondaryAction?: () => void;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  icon: Icon,
  title,
  description,
  actionText,
  onAction,
  secondaryActionText,
  onSecondaryAction,
}) => {
  return (
    <div className="flex flex-col items-center justify-center py-16 px-4 text-center max-w-md mx-auto">
      {/* Estado vazio: conexão clarinha ao fundo + ícone num contêiner de cantos 30% */}
      <div className="relative w-40 h-28 mb-5 flex items-center justify-center">
        <Conexoes
          size={40}
          cols={4}
          rows={3}
          tone1={[[2, 0], [1, 1]]}
          tone2={[[3, 1], [0, 2]]}
          colors={{ 1: 'var(--conex-vazio-1)', 2: 'var(--conex-vazio-2)' }}
          className="absolute inset-0 w-full h-full"
        />
        <div className="relative w-[72px] h-[72px] rounded-[30%] bg-white border border-slate-200 shadow-sm flex items-center justify-center text-brand-600">
          <Icon className="w-8 h-8 stroke-[1.75]" />
        </div>
      </div>
      <h3 className="text-xl font-bold text-slate-900 leading-snug tracking-[-0.01em]">{title}</h3>
      {description && <p className="text-[15px] text-slate-600 mt-2 leading-relaxed">{description}</p>}
      {(actionText || secondaryActionText) && (
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          {actionText && onAction && (
            <button
              onClick={onAction}
              className="inline-flex items-center gap-2 h-[46px] px-[22px] bg-brand-600 hover:bg-brand-700 text-white text-[15px] font-bold rounded-full shadow-acao hover:-translate-y-px transition-all"
            >
              {actionText}
            </button>
          )}
          {secondaryActionText && onSecondaryAction && (
            <button
              onClick={onSecondaryAction}
              className="inline-flex items-center gap-2 h-[46px] px-[22px] bg-brand-100 hover:bg-brand-200 border-[1.5px] border-brand-200 text-brand-700 text-[15px] font-bold rounded-full transition-colors"
            >
              {secondaryActionText}
            </button>
          )}
        </div>
      )}
    </div>
  );
};
