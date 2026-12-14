import React from 'react';

/**
 * Cartão do design system: superfície do tema, borda suave, raio 24 e sombra
 * azulada. `interactive` acrescenta o hover (borda Azul + sombra de hover)
 * para cartões clicáveis.
 */
type Padding = 'none' | 'sm' | 'md' | 'lg';

const PADDING: Record<Padding, string> = {
  none: '',
  sm: 'p-3',
  md: 'p-card',
  lg: 'p-card-lg',
};

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  padding?: Padding;
  interactive?: boolean;
  /** Superfície afundada (poço, coluna), sem sombra. */
  sunken?: boolean;
}

export const Card = React.forwardRef<HTMLDivElement, CardProps>(
  ({ padding = 'md', interactive = false, sunken = false, className = '', children, ...rest }, ref) => (
    <div
      ref={ref}
      className={`rounded-card border ${
        sunken ? 'bg-surface-sunken border-transparent' : 'bg-surface border-line shadow-card'
      } ${
        interactive ? 'transition-[border-color,box-shadow] duration-150 hover:border-accent hover:shadow-hover' : ''
      } ${PADDING[padding]} ${className}`}
      {...rest}
    >
      {children}
    </div>
  )
);
Card.displayName = 'Card';
