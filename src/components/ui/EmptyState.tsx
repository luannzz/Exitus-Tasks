import React from 'react';
import { LucideIcon } from 'lucide-react';
import { Conexoes } from './Conexoes.tsx';
import { Button } from './Button.tsx';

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
          colors={{ 1: '#E9EFFD', 2: '#F4F7FC' }}
          className="absolute inset-0 w-full h-full"
        />
        <div className="relative w-[72px] h-[72px] rounded-tile bg-surface border border-line shadow-card flex items-center justify-center text-primary">
          <Icon className="w-8 h-8 stroke-[1.75]" />
        </div>
      </div>
      <h3 className="text-section text-fg">{title}</h3>
      {description && <p className="text-body-sm text-fg-muted mt-2">{description}</p>}
      {(actionText || secondaryActionText) && (
        <div className="mt-6 flex flex-wrap items-center justify-center gap-inline">
          {actionText && onAction && (
            <Button size="lg" onClick={onAction}>
              {actionText}
            </Button>
          )}
          {secondaryActionText && onSecondaryAction && (
            <Button size="lg" variant="soft" onClick={onSecondaryAction}>
              {secondaryActionText}
            </Button>
          )}
        </div>
      )}
    </div>
  );
};
