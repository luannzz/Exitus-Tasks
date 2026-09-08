import React from 'react';

interface ProgressBarProps {
  progress: number;
  showText?: boolean;
  size?: 'xs' | 'sm' | 'md';
  color?: 'blue' | 'emerald' | 'amber' | 'indigo';
}

export const ProgressBar: React.FC<ProgressBarProps> = ({
  progress,
  showText = false,
  size = 'sm',
  color = 'indigo',
}) => {
  const safeProgress = Math.max(0, Math.min(100, Math.round(progress || 0)));

  const heightClasses = {
    xs: 'h-1.5',
    sm: 'h-2',
    md: 'h-2.5',
  }[size];

  const barColor = safeProgress === 100
    ? 'bg-emerald-500'
    : {
        blue: 'bg-blue-600',
        emerald: 'bg-emerald-500',
        amber: 'bg-amber-500',
        indigo: 'bg-indigo-600',
      }[color];

  return (
    <div className="flex items-center gap-2 w-full">
      <div className={`w-full bg-slate-100 rounded-full overflow-hidden ${heightClasses}`}>
        <div
          className={`${barColor} ${heightClasses} rounded-full transition-all duration-300 ease-out`}
          style={{ width: `${safeProgress}%` }}
        />
      </div>
      {showText && (
        <span className="text-xs font-semibold text-slate-600 whitespace-nowrap min-w-[2.5rem] text-right">
          {safeProgress}%
        </span>
      )}
    </div>
  );
};
