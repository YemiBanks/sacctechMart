import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CreditCard, Lock, ShieldCheck, XCircle } from 'lucide-react';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { ErrorState, LoadingState } from '../components/ui/StateFeedback';
import { useRouter } from '../context/RouterContext';
import {
  completeSandboxPayment,
  fetchSandboxPaymentSession,
  type SandboxSessionView,
} from '../services/paymentService';
import { formatCurrency } from '../utils/format';

export function SandboxPaymentPage() {
  const { searchParams, navigate } = useRouter();
  const orderId = searchParams.get('orderId')?.trim() || '';
  const reference = searchParams.get('reference')?.trim() || '';

  const [sessionData, setSessionData] = useState<SandboxSessionView | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [submittingOutcome, setSubmittingOutcome] = useState<
    'paid' | 'failed' | 'cancelled' | null
  >(null);

  const loadSession = useCallback(async () => {
    if (!orderId || !reference) {
      setError('Missing payment session parameters.');
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const data = await fetchSandboxPaymentSession(orderId, reference);
      setSessionData(data);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to load payment gateway session.',
      );
    } finally {
      setLoading(false);
    }
  }, [orderId, reference]);

  useEffect(() => {
    void loadSession();
  }, [loadSession]);

  const handleAction = async (outcome: 'paid' | 'failed' | 'cancelled') => {
    if (!orderId || !reference || submittingOutcome) return;
    setSubmittingOutcome(outcome);
    setError(null);

    try {
      const result = await completeSandboxPayment({
        orderId,
        reference,
        outcome,
        failureReason:
          outcome === 'failed'
            ? 'Card authorization declined by issuer (simulated test failure).'
            : undefined,
      });
      navigate(result.redirectUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Payment action could not be processed.');
      setSubmittingOutcome(null);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-16 sm:px-6 lg:px-8">
        <LoadingState
          label="Connecting to payment gateway"
          description="Verifying your signed checkout session and order amount."
        />
      </div>
    );
  }

  if (error && !sessionData) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-16 sm:px-6 lg:px-8">
        <ErrorState
          title="Payment session unavailable"
          message={error}
          onRetry={() => navigate('/shop')}
          retryLabel="Return to Shop"
        />
      </div>
    );
  }

  if (!sessionData) return null;

  const { session, order } = sessionData;

  return (
    <div className="mx-auto max-w-2xl px-4 py-10 sm:px-6 lg:px-8 lg:py-16">
      <Card padding="lg">
        <div className="flex flex-col gap-3 border-b border-border pb-6 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent">
              <CreditCard className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-accent">
                Sandbox Test Payment Gateway
              </p>
              <h1 className="mt-0.5 text-2xl font-bold tracking-tight text-ink">
                Authorize Card Payment
              </h1>
              <p className="mt-1 text-sm text-ink-secondary">
                Order <span className="font-mono font-semibold text-ink">{order.orderNumber}</span>{' '}
                · {session.customerEmail}
              </p>
            </div>
          </div>

          <div className="sm:text-right">
            <p className="text-xs text-ink-muted">Amount Due</p>
            <p className="font-mono text-2xl font-bold tabular-nums text-ink">
              {formatCurrency(session.amountCents)}
            </p>
            <p className="text-xs text-ink-muted">{session.currency}</p>
          </div>
        </div>

        <dl className="mt-5 grid grid-cols-1 gap-3 rounded-xl border border-border bg-surface-muted/40 p-4 text-xs sm:grid-cols-2">
          <div>
            <dt className="text-ink-muted">Transaction Reference</dt>
            <dd className="mt-0.5 font-mono font-medium text-ink break-all">
              {session.reference}
            </dd>
          </div>
          <div>
            <dt className="text-ink-muted">Gateway Session</dt>
            <dd className="mt-0.5 font-mono font-medium text-ink break-all">
              {session.providerSessionId}
            </dd>
          </div>
        </dl>

        <div className="mt-5 flex items-start gap-2.5 rounded-lg border border-border bg-surface p-3.5 text-xs text-ink-secondary">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
          <p>
            Test mode active: selecting an outcome redirects back to SactechMart where the
            backend server verifies the transaction reference, amount, currency, and order
            status before updating your order.
          </p>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2.5 rounded-lg border border-danger/30 bg-danger-soft/60 p-3 text-sm text-ink"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-danger" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        <div className="mt-6 space-y-3 border-t border-border pt-6">
          <Button
            type="button"
            variant="primary"
            size="lg"
            fullWidth
            loading={submittingOutcome === 'paid'}
            disabled={submittingOutcome !== null}
            onClick={() => void handleAction('paid')}
            leftIcon={<Lock className="h-4 w-4" />}
          >
            {submittingOutcome === 'paid'
              ? 'Authorizing Test Payment...'
              : `Authorize & Pay ${formatCurrency(session.amountCents)}`}
          </Button>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Button
              type="button"
              variant="outline"
              size="md"
              fullWidth
              loading={submittingOutcome === 'failed'}
              disabled={submittingOutcome !== null}
              onClick={() => void handleAction('failed')}
              leftIcon={<AlertTriangle className="h-4 w-4 text-warning" />}
            >
              Simulate Card Decline
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="md"
              fullWidth
              loading={submittingOutcome === 'cancelled'}
              disabled={submittingOutcome !== null}
              onClick={() => void handleAction('cancelled')}
              leftIcon={<XCircle className="h-4 w-4" />}
            >
              Cancel & Return
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
}
