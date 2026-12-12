import React from 'react';
import { AlertTriangle, Inbox, Loader2, RefreshCw } from 'lucide-react';
import { Button } from './Button';

interface LoadingStateProps {
  label?: string;
  description?: string;
}

export function LoadingState({
  label = 'Loading content',
  description = 'Fetching the latest availability and catalog details.',
}: LoadingStateProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex flex-col items-center justify-center rounded-xl border border-border bg-surface px-6 py-16 text-center"
    >
      <Loader2 className="h-7 w-7 animate-spin text-accent" aria-hidden="true" />
      <p className="mt-4 text-base font-semibold text-ink">{label}</p>
      <p className="mt-1 max-w-md text-sm text-ink-secondary">{description}</p>
    </div>
  );
}

export function ProductGridSkeleton({ count = 3 }: { count?: number }) {
  return (
    <div
      role="status"
      aria-label="Loading products"
      className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3"
    >
      {Array.from({ length: count }).map((_, index) => (
        <div
          key={index}
          className="overflow-hidden rounded-xl border border-border bg-surface p-4"
        >
          <div className="aspect-[4/3] w-full animate-pulse rounded-lg bg-surface-muted" />
          <div className="mt-4 space-y-2.5">
            <div className="h-3 w-24 animate-pulse rounded bg-surface-muted" />
            <div className="h-5 w-3/4 animate-pulse rounded bg-surface-muted" />
            <div className="h-4 w-full animate-pulse rounded bg-surface-muted" />
            <div className="flex items-center justify-between pt-2">
              <div className="h-5 w-20 animate-pulse rounded bg-surface-muted" />
              <div className="h-10 w-28 animate-pulse rounded-lg bg-surface-muted" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

interface ErrorStateProps {
  title?: string;
  message?: string;
  description?: string;
  onRetry?: () => void;
  retryLabel?: string;
}

export function ErrorState({
  title = 'Unable to load this section',
  message,
  description,
  onRetry,
  retryLabel = 'Try again',
}: ErrorStateProps) {
  const displayMessage =
    message ??
    description ??
    'A connection or data error interrupted this request. Please try again.';

  return (
    <div
      role="alert"
      className="flex flex-col items-center justify-center rounded-xl border border-danger/25 bg-danger-soft/50 px-6 py-12 text-center"
    >
      <div className="flex h-11 w-11 items-center justify-center rounded-full bg-danger-soft text-danger">
        <AlertTriangle className="h-5 w-5" aria-hidden="true" />
      </div>
      <h3 className="mt-4 text-lg font-semibold text-ink">{title}</h3>
      <p className="mt-1.5 max-w-md text-sm text-ink-secondary">{displayMessage}</p>
      {onRetry && (
        <div className="mt-5">
          <Button
            variant="outline"
            size="sm"
            onClick={onRetry}
            leftIcon={<RefreshCw className="h-4 w-4" />}
          >
            {retryLabel}
          </Button>
        </div>
      )}
    </div>
  );
}

interface EmptyStateProps {
  icon?: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}

export function EmptyState({ icon, title, description, action }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-border bg-surface px-6 py-14 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-full bg-surface-muted text-ink-muted">
        {icon ?? <Inbox className="h-6 w-6" aria-hidden="true" />}
      </div>
      <h3 className="mt-4 text-lg font-semibold text-ink">{title}</h3>
      <p className="mt-1.5 max-w-md text-sm text-ink-secondary">{description}</p>
      {action && <div className="mt-6">{action}</div>}
    </div>
  );
}
