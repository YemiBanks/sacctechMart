import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Lock, Mail } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useRouter } from '../context/RouterContext';
import { resendSignupConfirmation, verifyEmailOtp } from '../services/authService';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Input } from '../components/ui/Input';

export function LoginPage() {
  const { navigate, searchParams } = useRouter();
  const {
    signIn,
    isAuthenticated,
    loading: authLoading,
    isConfigured,
    sessionExpiredMessage,
    clearSessionExpiredMessage,
  } = useAuth();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [resendLoading, setResendLoading] = useState(false);
  const [resendFeedback, setResendFeedback] = useState<string | null>(null);
  const [showOtpBox, setShowOtpBox] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [verifyingOtp, setVerifyingOtp] = useState(false);

  const redirectTo = searchParams.get('redirect');
  const safeRedirect =
    redirectTo && redirectTo.startsWith('/') && !redirectTo.startsWith('//')
      ? redirectTo
      : '/profile';

  useEffect(() => {
    if (!authLoading && isAuthenticated) {
      navigate(safeRedirect);
    }
  }, [authLoading, isAuthenticated, navigate, safeRedirect]);

  const activeErrorMessage = submitError || sessionExpiredMessage;
  const showVerificationHelp = Boolean(
    activeErrorMessage &&
      (activeErrorMessage.toLowerCase().includes('verify') ||
        activeErrorMessage.toLowerCase().includes('verification link') ||
        activeErrorMessage.toLowerCase().includes('confirmation link') ||
        activeErrorMessage.toLowerCase().includes('expired')),
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    clearSessionExpiredMessage();
    setSubmitError(null);
    setResendFeedback(null);

    const nextErrors: Record<string, string> = {};
    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      nextErrors.email = 'Please enter a valid email address.';
    }
    if (!password) {
      nextErrors.password = 'Password is required.';
    }
    setFieldErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setIsSubmitting(true);
    try {
      await signIn(email, password);
      setPassword('');
      navigate(safeRedirect);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResendVerification = async () => {
    setResendFeedback(null);
    setSubmitError(null);

    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setFieldErrors((prev) => ({
        ...prev,
        email: 'Enter your email address above first so we know where to resend the link.',
      }));
      return;
    }

    setResendLoading(true);
    try {
      await resendSignupConfirmation(email);
      clearSessionExpiredMessage();
      setResendFeedback(
        `A fresh confirmation email was sent to ${email.trim().toLowerCase()}. Use only the newest email.`,
      );
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Unable to resend confirmation email.');
    } finally {
      setResendLoading(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (verifyingOtp) return;

    setResendFeedback(null);
    setSubmitError(null);

    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setFieldErrors((prev) => ({ ...prev, email: 'Enter your email address above first.' }));
      return;
    }
    if (!otpCode.trim()) {
      setSubmitError('Enter the verification code from your email.');
      return;
    }

    setVerifyingOtp(true);
    try {
      await verifyEmailOtp(email, otpCode);
      clearSessionExpiredMessage();
      setOtpCode('');
      setShowOtpBox(false);
      setResendFeedback('Email verified successfully. Signing you in...');
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Unable to verify code.');
    } finally {
      setVerifyingOtp(false);
    }
  };

  return (
    <div className="mx-auto max-w-md px-4 py-12 sm:px-6 lg:py-16">
      <Card padding="lg">
        <div className="space-y-1.5">
          <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">Account</p>
          <h1 className="text-2xl font-bold tracking-tight text-ink">Sign in to SactechMart</h1>
          <p className="text-sm text-ink-secondary">
            Access your profile, saved cart, and order history.
          </p>
        </div>

        {!isConfigured && (
          <div
            role="alert"
            className="mt-5 flex items-start gap-2.5 rounded-lg border border-warning/30 bg-warning-soft p-3 text-xs text-ink"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
            <span>
              Supabase environment keys (<code>VITE_SUPABASE_URL</code> and{' '}
              <code>VITE_SUPABASE_ANON_KEY</code>) are not configured yet.
            </span>
          </div>
        )}

        {activeErrorMessage && (
          <div
            role="alert"
            className="mt-5 space-y-3 rounded-lg border border-danger/30 bg-danger-soft p-3.5 text-xs text-ink"
          >
            <div className="flex items-start gap-2.5">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-danger" aria-hidden="true" />
              <span className="leading-relaxed">{activeErrorMessage}</span>
            </div>

            {showVerificationHelp && isConfigured && (
              <div className="flex flex-wrap items-center gap-2 border-t border-danger/20 pt-2.5">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  loading={resendLoading}
                  disabled={resendLoading}
                  onClick={() => void handleResendVerification()}
                >
                  Resend Verification Email
                </Button>
                <button
                  type="button"
                  onClick={() => setShowOtpBox((v) => !v)}
                  className="text-xs font-medium text-accent hover:underline cursor-pointer"
                >
                  {showOtpBox ? 'Hide 6-digit code' : 'Have a 6-digit code?'}
                </button>
              </div>
            )}
          </div>
        )}

        {resendFeedback && (
          <div
            role="status"
            className="mt-5 flex items-start gap-2.5 rounded-lg border border-success/30 bg-success-soft p-3 text-xs text-ink"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden="true" />
            <span>{resendFeedback}</span>
          </div>
        )}

        {showOtpBox && (
          <form
            onSubmit={handleVerifyOtp}
            className="mt-4 space-y-3 rounded-lg border border-border bg-surface-muted/50 p-3.5"
          >
            <Input
              label="6-Digit Verification Code"
              placeholder="123456"
              value={otpCode}
              onChange={(e) => setOtpCode(e.target.value)}
              disabled={verifyingOtp}
            />
            <Button
              type="submit"
              variant="primary"
              size="sm"
              fullWidth
              loading={verifyingOtp}
              disabled={verifyingOtp}
            >
              Verify Email Code
            </Button>
          </form>
        )}

        <form onSubmit={handleSubmit} noValidate className="mt-6 space-y-4">
          <Input
            label="Email Address"
            type="email"
            autoComplete="email"
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            error={fieldErrors.email}
            leftAddon={<Mail className="h-4 w-4" />}
            disabled={isSubmitting}
            required
          />

          <div className="space-y-1">
            <Input
              label="Password"
              type="password"
              autoComplete="current-password"
              placeholder="Enter your password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              error={fieldErrors.password}
              leftAddon={<Lock className="h-4 w-4" />}
              disabled={isSubmitting}
              required
            />
            <div className="flex justify-end">
              <a
                href="/forgot-password"
                onClick={(e) => {
                  e.preventDefault();
                  navigate('/forgot-password');
                }}
                className="inline-flex min-h-[36px] items-center text-xs font-medium text-accent hover:underline"
              >
                Forgot password?
              </a>
            </div>
          </div>

          <Button
            type="submit"
            variant="primary"
            size="lg"
            fullWidth
            loading={isSubmitting}
            disabled={isSubmitting || !isConfigured}
          >
            {isSubmitting ? 'Signing In...' : 'Sign In'}
          </Button>
        </form>

        <div className="mt-6 space-y-2 border-t border-border pt-5 text-center text-sm text-ink-secondary">
          <p>
            New to SactechMart?{' '}
            <a
              href="/register"
              onClick={(e) => {
                e.preventDefault();
                navigate('/register');
              }}
              className="font-medium text-accent hover:underline"
            >
              Create an account
            </a>
          </p>
          <p className="text-xs text-ink-muted">
            Prefer not to sign in? You can always complete checkout as a guest.
          </p>
        </div>
      </Card>
    </div>
  );
}
