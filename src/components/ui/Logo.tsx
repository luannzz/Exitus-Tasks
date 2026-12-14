import React from 'react';

/**
 * Original PRISMA glyph: a faceted diamond built from four overlapping
 * triangles at varying opacities, evoking light refracting through a prism.
 * Renders in `currentColor`, so it inherits color from its container
 * (typically white text on a brand-colored square).
 */
export const PrismaGlyph: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path d="M12 2L4 8.5L12 22L20 8.5L12 2Z" fill="currentColor" fillOpacity="0.25" />
    <path d="M12 2L4 8.5H20L12 2Z" fill="currentColor" />
    <path d="M4 8.5L12 22L8 8.5H4Z" fill="currentColor" fillOpacity="0.55" />
    <path d="M20 8.5L12 22L16 8.5H20Z" fill="currentColor" fillOpacity="0.8" />
  </svg>
);

interface LogoMarkProps {
  size?: 'sm' | 'md' | 'lg';
  rounded?: 'lg' | 'xl' | '2xl';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<LogoMarkProps['size']>, { box: string; icon: string }> = {
  sm: { box: 'w-8 h-8', icon: 'w-4.5 h-4.5' },
  md: { box: 'w-11 h-11', icon: 'w-6 h-6' },
  lg: { box: 'w-12 h-12', icon: 'w-7 h-7' },
};

/**
 * The PRISMA mark: brand-colored square containing the prism glyph.
 * Uses the frozen `prisma-*` tokens so the Exitus palette remap in
 * index.css never alters the logo.
 */
export const LogoMark: React.FC<LogoMarkProps> = ({ size = 'sm', rounded = 'lg', className = '' }) => {
  const { box, icon } = SIZE_CLASSES[size];
  // Raios originais em px: o tema remapeia rounded-lg/xl/2xl, o logo não muda.
  const roundedClass = rounded === '2xl' ? 'rounded-[16px]' : rounded === 'xl' ? 'rounded-[12px]' : 'rounded-[8px]';
  return (
    <div
      className={`${box} ${roundedClass} bg-gradient-to-br from-prisma-500 to-prisma-700 text-white flex items-center justify-center shrink-0 ${className}`}
    >
      <PrismaGlyph className={icon} />
    </div>
  );
};

interface LogoProps {
  size?: LogoMarkProps['size'];
  rounded?: LogoMarkProps['rounded'];
  markClassName?: string;
  wordmarkClassName?: string;
}

/** Full PRISMA lockup: mark + uppercase wordmark, for headers and brand surfaces. */
export const Logo: React.FC<LogoProps> = ({
  size = 'sm',
  rounded = 'lg',
  markClassName = '',
  wordmarkClassName = 'text-xl',
}) => (
  <div className="flex items-center gap-2">
    <LogoMark size={size} rounded={rounded} className={markClassName} />
    <span className={`font-prisma font-extrabold tracking-tight text-prisma-ink ${wordmarkClassName}`}>PRISMA</span>
  </div>
);
