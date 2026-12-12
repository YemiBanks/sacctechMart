import React, { useId } from 'react';
import { AlertCircle } from 'lucide-react';

interface BaseFieldProps {
  label: string;
  helperText?: string;
  error?: string;
  required?: boolean;
}

interface InputProps
  extends BaseFieldProps,
    Omit<React.InputHTMLAttributes<HTMLInputElement>, 'id'> {
  id?: string;
  leftAddon?: React.ReactNode;
}

export function Input({
  label,
  helperText,
  error,
  required,
  id,
  leftAddon,
  className = '',
  ...rest
}: InputProps) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;
  const errorId = `${fieldId}-error`;
  const helperId = `${fieldId}-helper`;

  return (
    <div className="space-y-1.5">
      <label htmlFor={fieldId} className="block text-sm font-medium text-ink">
        {label}
        {required && (
          <span className="ml-1 text-danger" aria-hidden="true">
            *
          </span>
        )}
      </label>
      <div className="relative flex items-center">
        {leftAddon && (
          <span className="pointer-events-none absolute left-3.5 text-ink-muted inline-flex">
            {leftAddon}
          </span>
        )}
        <input
          id={fieldId}
          required={required}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? errorId : helperText ? helperId : undefined}
          className={[
            'w-full min-h-[44px] rounded-lg bg-surface text-sm text-ink placeholder:text-ink-muted',
            'border transition-colors duration-150',
            leftAddon ? 'pl-10 pr-3.5' : 'px-3.5',
            'py-2.5',
            error
              ? 'border-danger focus:border-danger focus:ring-2 focus:ring-danger/15'
              : 'border-border-strong hover:border-slate-400 focus:border-accent focus:ring-2 focus:ring-accent/15',
            'focus:outline-none disabled:bg-surface-muted disabled:text-ink-muted',
            className,
          ].join(' ')}
          {...rest}
        />
      </div>
      {error ? (
        <p id={errorId} role="alert" className="flex items-center gap-1.5 text-xs text-danger">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </p>
      ) : (
        helperText && (
          <p id={helperId} className="text-xs text-ink-muted">
            {helperText}
          </p>
        )
      )}
    </div>
  );
}

interface SelectProps
  extends BaseFieldProps,
    Omit<React.SelectHTMLAttributes<HTMLSelectElement>, 'id'> {
  id?: string;
}

export function Select({
  label,
  helperText,
  error,
  required,
  id,
  className = '',
  children,
  ...rest
}: SelectProps) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;
  const errorId = `${fieldId}-error`;
  const helperId = `${fieldId}-helper`;

  return (
    <div className="space-y-1.5">
      <label htmlFor={fieldId} className="block text-sm font-medium text-ink">
        {label}
        {required && (
          <span className="ml-1 text-danger" aria-hidden="true">
            *
          </span>
        )}
      </label>
      <select
        id={fieldId}
        required={required}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? errorId : helperText ? helperId : undefined}
        className={[
          'w-full min-h-[44px] rounded-lg bg-surface px-3.5 py-2.5 text-sm text-ink',
          'border transition-colors duration-150',
          error
            ? 'border-danger focus:border-danger'
            : 'border-border-strong hover:border-slate-400 focus:border-accent',
          'focus:outline-none',
          className,
        ].join(' ')}
        {...rest}
      >
        {children}
      </select>
      {error ? (
        <p id={errorId} role="alert" className="flex items-center gap-1.5 text-xs text-danger">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </p>
      ) : (
        helperText && (
          <p id={helperId} className="text-xs text-ink-muted">
            {helperText}
          </p>
        )
      )}
    </div>
  );
}

interface TextareaProps
  extends BaseFieldProps,
    Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, 'id'> {
  id?: string;
}

export function Textarea({
  label,
  helperText,
  error,
  required,
  id,
  className = '',
  rows = 4,
  ...rest
}: TextareaProps) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;
  const errorId = `${fieldId}-error`;
  const helperId = `${fieldId}-helper`;

  return (
    <div className="space-y-1.5">
      <label htmlFor={fieldId} className="block text-sm font-medium text-ink">
        {label}
        {required && (
          <span className="ml-1 text-danger" aria-hidden="true">
            *
          </span>
        )}
      </label>
      <textarea
        id={fieldId}
        rows={rows}
        required={required}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? errorId : helperText ? helperId : undefined}
        className={[
          'w-full rounded-lg bg-surface px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-muted',
          'border transition-colors duration-150',
          error
            ? 'border-danger focus:border-danger'
            : 'border-border-strong hover:border-slate-400 focus:border-accent',
          'focus:outline-none',
          className,
        ].join(' ')}
        {...rest}
      />
      {error ? (
        <p id={errorId} role="alert" className="flex items-center gap-1.5 text-xs text-danger">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </p>
      ) : (
        helperText && (
          <p id={helperId} className="text-xs text-ink-muted">
            {helperText}
          </p>
        )
      )}
    </div>
  );
}
