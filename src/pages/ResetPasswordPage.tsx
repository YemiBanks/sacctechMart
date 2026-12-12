import React, { useState } from 'react';
import { AlertCircle, CheckCircle2, Lock } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useRouter } from '../context/RouterContext';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Input } from '../components/ui/Input';
import { LoadingState } from '../components/ui/StateFeedback';

export function ResetPasswordPage() {
  const { navigate } = useRouter();
  const { completePasswordReset, isAuthenticated, loading: authLoading } = useAuth();

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [updated, setUpdated] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  if (authLoading) {
    return (
      <div className="mx-auto max-w-md px-4 py-14 sm:px-6">
        <LoadingState
          label="Verifying recovery link"
          description="Validating your password reset session."
        />
      </div>
    );
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    setSubmitError(null);
    const nextErrors: Record<string, string> = {};
    if (password.length < 8) {
      nextErrors.password = 'New password must be at least 8 characters.';
    }
    if (password !== confirmPassword) {
      nextErrors.confirmPassword = 'Passwords do not match.';
    }
    setFieldErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setIsSubmitting(true);
    try {
      await completePasswordReset(password);
      setPassword('');
      setConfirmPassword('');
      setUpdated(true);
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : 'Unable to update your password.',
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-md px-4 py-12 sm:px-6 lg:py-16">
      <Card padding="lg">
        <div className="space-y-1.5">
          <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
            Password Recovery
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-ink">Choose a new password</h1>
          <p className="text-sm text-ink-secondary">
            Set a strong password of at least 8 characters for your SactechMart account.
          </p>
        </div>

        {!isAuthenticated && !updated ? (
          <div className="mt-6 space-y-4">
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-lg border border-warning/30 bg-warning-soft p-3 text-xs text-ink"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
              <span>
                No active password recovery session was found. Your reset link may have expired or
                already been used.
              </span>
            </div>
            <Button
              variant="primary"
              size="md"
              fullWidth
              onClick={() => navigate('/forgot-password')}
            >
              Request a New Reset Link
            </Button>
          </div>
        ) : updated ? (
          <div
            role="status"
            className="mt-6 space-y-4 rounded-xl border border-success/30 bg-success-soft p-4 text-sm text-ink"
          >
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-success" aria-hidden="true" />
              <div className="space-y-1">
                <p className="font-semibold">Password updated</p>
                <p className="text-xs text-ink-secondary">
                  Your new password has been saved and your session is active.
                </p>
              </div>
            </div>
            <Button variant="primary" size="md" fullWidth onClick={() => navigate('/profile')}>
              Continue to Profile
            </Button>
          </div>
        ) : (
          <>
            {submitError && (
              <div
                role="alert"
                className="mt-5 flex items-start gap-2.5 rounded-lg border border-danger/30 bg-danger-soft p-3 text-xs text-ink"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-danger" aria-hidden="true" />
                <span>{submitError}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} noValidate className="mt-6 space-y-4">
              <Input
                label="New Password"
                type="password"
                autoComplete="new-password"
                placeholder="Minimum 8 characters"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                error={fieldErrors.password}
                leftAddon={<Lock className="h-4 w-4" />}
                disabled={isSubmitting}
                required
              />

              <Input
                label="Confirm New Password"
                type="password"
                autoComplete="new-password"
                placeholder="Re-enter new password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                error={fieldErrors.confirmPassword}
                leftAddon={<Lock className="h-4 w-4" />}
                disabled={isSubmitting}
                required
              />

              <Button
                type="submit"
                variant="primary"
                size="lg"
                fullWidth
                loading={isSubmitting}
                disabled={isSubmitting}
              >
                {isSubmitting ? 'Updating Password...' : 'Update Password'}
              </Button>
            </form>
          </>
        )}
      </Card>
    </div>
  );
}
