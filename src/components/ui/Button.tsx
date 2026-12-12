import React from 'react';
import { Loader2 } from 'lucide-react';

export type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  fullWidth?: boolean;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-accent text-white hover:bg-accent-hover border border-transparent shadow-xs disabled:bg-accent/50',
  secondary:
    'bg-ink text-white hover:bg-slate-800 border border-transparent shadow-xs disabled:bg-slate-400',
  outline:
    'bg-surface text-ink border border-border-strong hover:bg-surface-muted hover:border-slate-400 disabled:text-ink-muted',
  ghost:
    'bg-transparent text-ink-secondary hover:bg-surface-muted hover:text-ink border border-transparent',
  danger:
    'bg-danger text-white hover:bg-red-800 border border-transparent shadow-xs disabled:bg-red-300',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'min-h-[40px] px-4 py-2 text-xs font-medium rounded-lg gap-1.5',
  md: 'min-h-[44px] px-5 py-2.5 text-sm font-medium rounded-lg gap-2',
  lg: 'min-h-[48px] px-6 py-3 text-base font-medium rounded-lg gap-2.5',
};

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  fullWidth = false,
  leftIcon,
  rightIcon,
  className = '',
  children,
  disabled,
  type = 'button',
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={[
        'inline-flex items-center justify-center whitespace-nowrap shrink-0 cursor-pointer select-none',
        'transition-colors duration-150 ease-out disabled:cursor-not-allowed',
        VARIANT_CLASSES[variant],
        SIZE_CLASSES[size],
        fullWidth ? 'w-full' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      {...rest}
    >
      {loading ? (
        <Loader2 className="h-4 w-4 animate-spin shrink-0" aria-hidden="true" />
      ) : (
        leftIcon && <span className="shrink-0 inline-flex">{leftIcon}</span>
      )}
      <span>{children}</span>
      {!loading && rightIcon && <span className="shrink-0 inline-flex">{rightIcon}</span>}
    </button>
  );
}
