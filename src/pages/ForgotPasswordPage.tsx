import React, { useState } from 'react';
import { AlertCircle, ArrowLeft, CheckCircle2, Mail } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useRouter } from '../context/RouterContext';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Input } from '../components/ui/Input';

export function ForgotPasswordPage() {
  const { navigate } = useRouter();
  const { requestPasswordReset, isConfigured } = useAuth();

  const [email, setEmail] = useState('');
  const [fieldError, setFieldError] = useState<string | undefined>();
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [sentToEmail, setSentToEmail] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    setSubmitError(null);
    setFieldError(undefined);

    const trimmed = email.trim();
    if (!trimmed || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setFieldError('Please enter a valid email address.');
      return;
    }

    setIsSubmitting(true);
    try {
      await requestPasswordReset(trimmed);
      setSentToEmail(trimmed.toLowerCase());
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : 'Unable to send password reset instructions.',
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-md px-4 py-12 sm:px-6 lg:py-16">
      <Card padding="lg">
        <button
          type="button"
          onClick={() => navigate('/login')}
          className="inline-flex min-h-[40px] items-center gap-1.5 text-sm font-medium text-ink-secondary hover:text-ink cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Back to Sign In</span>
        </button>

        <div className="mt-4 space-y-1.5">
          <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
            Password Recovery
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-ink">Reset your password</h1>
          <p className="text-sm text-ink-secondary">
            Enter your account email and we will send a secure link to choose a new password.
          </p>
        </div>

        {!isConfigured && (
          <div
            role="alert"
            className="mt-5 flex items-start gap-2.5 rounded-lg border border-warning/30 bg-warning-soft p-3 text-xs text-ink"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
            <span>Supabase Authentication environment variables are not configured.</span>
          </div>
        )}

        {submitError && (
          <div
            role="alert"
            className="mt-5 flex items-start gap-2.5 rounded-lg border border-danger/30 bg-danger-soft p-3 text-xs text-ink"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-danger" aria-hidden="true" />
            <span>{submitError}</span>
          </div>
        )}

        {sentToEmail ? (
          <div
            role="status"
            className="mt-6 space-y-4 rounded-xl border border-success/30 bg-success-soft p-4 text-sm text-ink"
          >
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-success" aria-hidden="true" />
              <div className="space-y-1">
                <p className="font-semibold">Reset link requested</p>
                <p className="text-xs leading-relaxed text-ink-secondary">
                  If an account matches <strong>{sentToEmail}</strong>, a password reset link has
                  been sent. Open the link from your inbox to set a new password.
                </p>
              </div>
            </div>
            <Button variant="outline" size="md" fullWidth onClick={() => navigate('/login')}>
              Return to Sign In
            </Button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} noValidate className="mt-6 space-y-4">
            <Input
              label="Email Address"
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              error={fieldError}
              leftAddon={<Mail className="h-4 w-4" />}
              disabled={isSubmitting}
              required
            />

            <Button
              type="submit"
              variant="primary"
              size="lg"
              fullWidth
              loading={isSubmitting}
              disabled={isSubmitting || !isConfigured}
            >
              {isSubmitting ? 'Sending Reset Link...' : 'Send Reset Link'}
            </Button>
          </form>
        )}
      </Card>
    </div>
  );
}
