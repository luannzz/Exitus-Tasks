import React from 'react';
import { Loader2 } from 'lucide-react';

/**
 * Botão do design system (Clay.ton): pílula, Outfit 600, só tokens semânticos.
 * - primary: a ação da área (uma por área), Anil.
 * - secondary: superfície com borda e texto Anil.
 * - soft: fundo Céu, para ações de apoio destacadas.
 * - ghost: só texto, para ações discretas (Cancelar em barras, links de ação).
 * - danger: ação destrutiva confirmada (Excluir).
 */
export type ButtonVariant = 'primary' | 'secondary' | 'soft' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

const VARIANTS: Record<ButtonVariant, string> = {
  primary: 'bg-primary text-on-primary hover:bg-primary-hover',
  secondary: 'bg-secondary text-secondary-fg border border-secondary-border hover:bg-secondary-hover hover:border-line-strong',
  soft: 'bg-primary-soft text-primary-soft-fg hover:bg-selected',
  ghost: 'bg-transparent text-fg-muted hover:bg-hover hover:text-fg',
  danger: 'bg-danger text-on-primary hover:brightness-95',
};

const SIZES: Record<ButtonSize, string> = {
  sm: 'h-8 px-3.5 gap-1.5 text-label',
  md: 'h-10 px-5 gap-2 text-button',
  lg: 'h-12 px-6 gap-2 text-subtitle',
};

const ICON_SIZES: Record<ButtonSize, string> = {
  sm: 'w-8 h-8',
  md: 'w-10 h-10',
  lg: 'w-12 h-12',
};

const BASE =
  'inline-flex items-center justify-center shrink-0 rounded-pill whitespace-nowrap select-none ' +
  'transition-[background-color,border-color,color,filter] duration-150 ' +
  'disabled:opacity-40 disabled:pointer-events-none';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Mostra um indicador de carregamento e desabilita o botão. */
  loading?: boolean;
  /** Ocupa a largura toda do contêiner. */
  block?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ variant = 'primary', size = 'md', loading = false, block = false, type = 'button', disabled, className = '', children, ...rest }, ref) => (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={`${BASE} ${VARIANTS[variant]} ${SIZES[size]} ${block ? 'w-full' : ''} ${className}`}
      {...rest}
    >
      {loading && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
      {children}
    </button>
  )
);
Button.displayName = 'Button';

export interface IconButtonProps extends Omit<ButtonProps, 'block' | 'children'> {
  /** Obrigatório: o botão só tem ícone, então o nome vem daqui. */
  'aria-label': string;
  children: React.ReactNode;
}

/** Botão redondo só com ícone (fechar, anterior/próximo, ações de linha). */
export const IconButton = React.forwardRef<HTMLButtonElement, IconButtonProps>(
  ({ variant = 'secondary', size = 'md', loading = false, type = 'button', disabled, className = '', children, ...rest }, ref) => (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      title={rest.title ?? rest['aria-label']}
      className={`${BASE} ${VARIANTS[variant]} ${ICON_SIZES[size]} ${className}`}
      {...rest}
    >
      {loading ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : children}
    </button>
  )
);
IconButton.displayName = 'IconButton';
