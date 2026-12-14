import React from 'react';

interface ProgressBarProps {
  progress: number;
  showText?: boolean;
  size?: 'xs' | 'sm' | 'md';
  color?: 'blue' | 'emerald' | 'amber' | 'brand';
}

export const ProgressBar: React.FC<ProgressBarProps> = ({
  progress,
  showText = false,
  size = 'sm',
  color = 'brand',
}) => {
  const safeProgress = Math.max(0, Math.min(100, Math.round(progress || 0)));

  const heightClasses = {
    xs: 'h-1.5',
    sm: 'h-2',
    md: 'h-2.5',
  }[size];

  // Barra do DS: trilho suave, preenchimento em degradê Azul → Anil; 100% em sucesso
  const barColor = safeProgress === 100
    ? 'bg-success'
    : {
        blue: 'bg-gradient-to-r from-accent to-primary',
        emerald: 'bg-success',
        amber: 'bg-warning',
        brand: 'bg-gradient-to-r from-accent to-primary',
      }[color];

  return (
    <div className="flex items-center gap-2 w-full">
      <div className={`w-full bg-primary-soft rounded-pill overflow-hidden ${heightClasses}`}>
        <div
          className={`${barColor} ${heightClasses} rounded-pill transition-all duration-300 ease-out`}
          style={{ width: `${safeProgress}%` }}
        />
      </div>
      {showText && (
        <span className="text-badge text-fg-muted tabular-nums whitespace-nowrap min-w-[2.5rem] text-right">
          {safeProgress}%
        </span>
      )}
    </div>
  );
};
