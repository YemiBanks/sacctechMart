import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Lock, Mail } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useRouter } from '../context/RouterContext';
import { resendSignupConfirmation, verifyEmailOtp } from '../services/authService';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Input } from '../components/ui/Input';

export function RegisterPage() {
  const { navigate } = useRouter();
  const { signUp, isAuthenticated, loading: authLoading, isConfigured } = useAuth();

  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [confirmationEmail, setConfirmationEmail] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [resendLoading, setResendLoading] = useState(false);
  const [resendMessage, setResendMessage] = useState<string | null>(null);
  const [otpCode, setOtpCode] = useState('');
  const [verifyingOtp, setVerifyingOtp] = useState(false);

  useEffect(() => {
    if (!authLoading && isAuthenticated) {
      navigate('/profile');
    }
  }, [authLoading, isAuthenticated, navigate]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    setSubmitError(null);
    setConfirmationEmail(null);
    setResendMessage(null);

    const nextErrors: Record<string, string> = {};
    if (!firstName.trim()) {
      nextErrors.firstName = 'First name is required.';
    }
    if (!lastName.trim()) {
      nextErrors.lastName = 'Last name is required.';
    }
    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      nextErrors.email = 'Please enter a valid email address.';
    }
    if (password.length < 8) {
      nextErrors.password = 'Password must be at least 8 characters.';
    }
    if (password !== confirmPassword) {
      nextErrors.confirmPassword = 'Passwords do not match.';
    }

    setFieldErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setIsSubmitting(true);
    try {
      const result = await signUp({
        firstName,
        lastName,
        email,
        password,
      });

      setPassword('');
      setConfirmPassword('');

      if (result.requiresEmailConfirmation) {
        setConfirmationEmail(email.trim().toLowerCase());
      } else {
        navigate('/profile');
      }
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Unable to create your account.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResend = async () => {
    if (!confirmationEmail || resendLoading) return;
    setSubmitError(null);
    setResendMessage(null);
    setResendLoading(true);
    try {
      await resendSignupConfirmation(confirmationEmail);
      setResendMessage(
        `Sent a new confirmation email to ${confirmationEmail}. Please open only the newest email.`,
      );
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Unable to resend confirmation email.');
    } finally {
      setResendLoading(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!confirmationEmail || verifyingOtp) return;
    setSubmitError(null);
    setResendMessage(null);
    if (!otpCode.trim()) {
      setSubmitError('Please enter the 6-digit code from your confirmation email.');
      return;
    }
    setVerifyingOtp(true);
    try {
      const res = await verifyEmailOtp(confirmationEmail, otpCode);
      if (!res.session) {
        navigate('/login');
      }
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Invalid or expired verification code.');
    } finally {
      setVerifyingOtp(false);
    }
  };

  return (
    <div className="mx-auto max-w-md px-4 py-12 sm:px-6 lg:py-16">
      <Card padding="lg">
        <div className="space-y-1.5">
          <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
            Create Account
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-ink">Join SactechMart</h1>
          <p className="text-sm text-ink-secondary">
            Save your profile, synchronize your cart, and track your orders.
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

        {submitError && (
          <div
            role="alert"
            className="mt-5 flex items-start gap-2.5 rounded-lg border border-danger/30 bg-danger-soft p-3 text-xs text-ink"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-danger" aria-hidden="true" />
            <span>{submitError}</span>
          </div>
        )}

        {confirmationEmail ? (
          <div className="mt-6 space-y-4">
            <div
              role="status"
              className="space-y-3 rounded-xl border border-success/30 bg-success-soft p-4 text-sm text-ink"
            >
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-success" aria-hidden="true" />
                <div className="space-y-1">
                  <p className="font-semibold">Check your inbox to verify your email</p>
                  <p className="text-xs leading-relaxed text-ink-secondary">
                    We sent a confirmation link to <strong>{confirmationEmail}</strong>. Confirm
                    your email address, then sign in to access your profile.
                  </p>
                </div>
              </div>
              {resendMessage && (
                <p className="rounded-lg border border-success/30 bg-surface px-3 py-2 text-xs text-ink">
                  {resendMessage}
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                <Button variant="primary" size="sm" onClick={() => navigate('/login')}>
                  Go to Sign In
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  loading={resendLoading}
                  disabled={resendLoading}
                  onClick={() => void handleResend()}
                >
                  Resend Confirmation Email
                </Button>
              </div>
            </div>

            <form
              onSubmit={handleVerifyOtp}
              className="space-y-3 rounded-xl border border-border bg-surface-muted/40 p-4"
            >
              <p className="text-xs text-ink-secondary">
                If your email includes a 6-digit verification code (or if an email scanner blocked
                the link), enter it below:
              </p>
              <Input
                label="6-Digit Verification Code"
                placeholder="123456"
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value)}
                disabled={verifyingOtp}
              />
              <Button
                type="submit"
                variant="outline"
                size="sm"
                fullWidth
                loading={verifyingOtp}
                disabled={verifyingOtp}
              >
                Verify Code
              </Button>
            </form>
          </div>
        ) : (
          <form onSubmit={handleSubmit} noValidate className="mt-6 space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Input
                label="First Name"
                autoComplete="given-name"
                placeholder="Alex"
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                error={fieldErrors.firstName}
                disabled={isSubmitting}
                required
              />
              <Input
                label="Last Name"
                autoComplete="family-name"
                placeholder="Rivera"
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                error={fieldErrors.lastName}
                disabled={isSubmitting}
                required
              />
            </div>

            <Input
              label="Email Address"
              type="email"
              autoComplete="email"
              placeholder="alex@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              error={fieldErrors.email}
              leftAddon={<Mail className="h-4 w-4" />}
              disabled={isSubmitting}
              required
            />

            <Input
              label="Password"
              type="password"
              autoComplete="new-password"
              placeholder="Minimum 8 characters"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              error={fieldErrors.password}
              leftAddon={<Lock className="h-4 w-4" />}
              helperText="Use at least 8 characters."
              disabled={isSubmitting}
              required
            />

            <Input
              label="Confirm Password"
              type="password"
              autoComplete="new-password"
              placeholder="Re-enter password"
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
              disabled={isSubmitting || !isConfigured}
            >
              {isSubmitting ? 'Creating Account...' : 'Create Account'}
            </Button>
          </form>
        )}

        <div className="mt-6 border-t border-border pt-5 text-center text-sm text-ink-secondary">
          Already have an account?{' '}
          <a
            href="/login"
            onClick={(e) => {
              e.preventDefault();
              navigate('/login');
            }}
            className="font-medium text-accent hover:underline"
          >
            Sign in
          </a>
        </div>
      </Card>
    </div>
  );
}
