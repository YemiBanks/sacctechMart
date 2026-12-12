import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  CreditCard,
  RefreshCw,
  XCircle,
} from 'lucide-react';
import { OrderStatusLabel, PaymentStatusLabel } from '../components/orders/OrderStatusBadge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { ErrorState, LoadingState } from '../components/ui/StateFeedback';
import { useRouter } from '../context/RouterContext';
import { useStorefront } from '../context/StorefrontContext';
import {
  initializeOrderPayment,
  verifyOrderPayment,
  type VerifiedPaymentResponse,
} from '../services/paymentService';
import { formatCurrency, formatShortDate } from '../utils/format';
import { getGuestReceiptEntry, saveGuestReceiptEntry } from '../utils/orderHelpers';

function createRetryAttemptKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `retry_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  }
  return `retry_${Date.now()}`;
}

export function PaymentCallbackPage() {
  const { searchParams, navigate } = useRouter();
  const { refreshOrders } = useStorefront();

  const orderId = searchParams.get('orderId')?.trim() || '';
  const reference =
    searchParams.get('reference')?.trim() || searchParams.get('trxref')?.trim() || '';
  const sessionId = searchParams.get('session_id')?.trim() || '';
  const cancelled = searchParams.get('cancelled') === '1';

  const [verifying, setVerifying] = useState(true);
  const [verifyError, setVerifyError] = useState<string | null>(null);
  const [result, setResult] = useState<VerifiedPaymentResponse | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState<string | null>(null);

  const verifiedKeyRef = useRef<string>('');

  const runServerVerification = useCallback(async () => {
    if (!orderId || !reference) {
      setVerifyError('Missing order or transaction reference in payment callback.');
      setVerifying(false);
      return;
    }

    setVerifying(true);
    setVerifyError(null);

    try {
      const response = await verifyOrderPayment({
        orderId,
        reference,
        sessionId: sessionId || undefined,
        cancelled,
      });

      setResult(response);

      // Update cached guest order receipt status if applicable
      if (response.order.isGuest) {
        const existingGuest = getGuestReceiptEntry(response.order.id);
        if (existingGuest) {
          saveGuestReceiptEntry({
            ...existingGuest,
            order: response.order,
          });
        }
      }

      await refreshOrders();
    } catch (err) {
      setVerifyError(
        err instanceof Error ? err.message : 'Unable to verify payment status.',
      );
    } finally {
      setVerifying(false);
    }
  }, [cancelled, orderId, reference, refreshOrders, sessionId]);

  useEffect(() => {
    const key = `${orderId}:${reference}:${sessionId}:${cancelled ? '1' : '0'}`;
    if (verifiedKeyRef.current === key) return;
    verifiedKeyRef.current = key;
    void runServerVerification();
  }, [cancelled, orderId, reference, runServerVerification, sessionId]);

  const handleRetryPayment = async () => {
    if (!orderId || retrying) return;
    setRetrying(true);
    setRetryError(null);

    try {
      const init = await initializeOrderPayment({
        orderId,
        attemptKey: createRetryAttemptKey(),
      });

      if (init.checkoutUrl.startsWith('/') && !init.checkoutUrl.startsWith('//')) {
        navigate(init.checkoutUrl);
        return;
      }

      const parsed = new URL(init.checkoutUrl);
      if (
        parsed.protocol === 'https:' &&
        (parsed.hostname === 'checkout.paystack.com' || parsed.hostname.endsWith('.paystack.com'))
      ) {
        window.location.assign(parsed.toString());
        return;
      }

      throw new Error('Payment provider returned an untrusted checkout URL.');
    } catch (err) {
      setRetryError(
        err instanceof Error ? err.message : 'Unable to start a new payment session.',
      );
      setRetrying(false);
    }
  };

  if (verifying) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 sm:px-6 lg:px-8">
        <LoadingState
          label="Verifying payment with server"
          description="Confirming transaction reference, payment amount, currency, and order status."
        />
      </div>
    );
  }

  if (verifyError && !result) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 sm:px-6 lg:px-8 space-y-6">
        <ErrorState
          title="Payment verification failed"
          message={verifyError}
          onRetry={() => void runServerVerification()}
          retryLabel="Re-check Verification"
        />
        {orderId && (
          <div className="flex flex-wrap justify-center gap-3">
            <Button
              variant="primary"
              loading={retrying}
              onClick={() => void handleRetryPayment()}
              leftIcon={<CreditCard className="h-4 w-4" />}
            >
              Retry Payment
            </Button>
            <Button variant="outline" onClick={() => navigate(`/orders/${orderId}`)}>
              View Order
            </Button>
          </div>
        )}
      </div>
    );
  }

  if (!result) return null;

  const { order, transaction } = result;
  const isPaid = order.paymentStatus === 'paid';
  const isCancelled = transaction.status === 'cancelled' && !isPaid;

  return (
    <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6 lg:px-8 lg:py-14">
      <Card padding="lg">
        <div className="flex flex-col gap-4 border-b border-border pb-6 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-3.5">
            {isPaid ? (
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-success-soft text-success">
                <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
              </div>
            ) : isCancelled ? (
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-surface-muted text-ink-secondary">
                <XCircle className="h-6 w-6" aria-hidden="true" />
              </div>
            ) : (
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-danger-soft text-danger">
                <AlertTriangle className="h-6 w-6" aria-hidden="true" />
              </div>
            )}

            <div>
              <p
                className={[
                  'text-xs font-semibold uppercase tracking-wider',
                  isPaid ? 'text-success' : isCancelled ? 'text-ink-muted' : 'text-danger',
                ].join(' ')}
              >
                {isPaid
                  ? 'Payment Verified'
                  : isCancelled
                    ? 'Payment Cancelled'
                    : 'Payment Failed'}
              </p>
              <h1 className="mt-0.5 text-2xl font-bold tracking-tight text-ink sm:text-3xl">
                {isPaid
                  ? 'Order placed & payment verified'
                  : isCancelled
                    ? 'Payment was cancelled before completion'
                    : 'Payment authorization failed'}
              </h1>
              <p className="mt-1.5 text-sm text-ink-secondary">
                {isPaid ? (
                  <>
                    Thank you, {order.customerName}. Your payment for{' '}
                    <span className="font-mono font-semibold text-ink">{order.orderNumber}</span>{' '}
                    has been verified by the server and is now processing.
                  </>
                ) : (
                  <>
                    {transaction.failureReason ||
                      'Your card was not charged and this order has not been marked as paid.'}{' '}
                    You can retry payment safely below without creating a duplicate order.
                  </>
                )}
              </p>
            </div>
          </div>

          <div className="sm:text-right">
            <p className="text-xs text-ink-muted">Order Number</p>
            <p className="font-mono text-lg font-bold tabular-nums text-ink">
              {order.orderNumber}
            </p>
          </div>
        </div>

        <div className="mt-6 grid grid-cols-1 gap-4 border-b border-border pb-6 sm:grid-cols-4">
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-ink-muted">
              Order Status
            </p>
            <div className="mt-1.5">
              <OrderStatusLabel status={order.status} />
            </div>
          </div>
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-ink-muted">
              Payment Status
            </p>
            <div className="mt-1.5">
              <PaymentStatusLabel status={order.paymentStatus} />
            </div>
          </div>
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-ink-muted">
              Provider Reference
            </p>
            <p className="mt-1.5 font-mono text-xs font-medium text-ink break-all">
              {transaction.reference}
            </p>
          </div>
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-ink-muted">
              Order Total
            </p>
            <p className="mt-1 font-mono text-lg font-bold tabular-nums text-ink">
              {formatCurrency(order.totalCents)}
            </p>
          </div>
        </div>

        {retryError && (
          <div
            role="alert"
            className="mt-5 flex items-start gap-2.5 rounded-lg border border-danger/30 bg-danger-soft/60 p-3.5 text-sm text-ink"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-danger" aria-hidden="true" />
            <span>{retryError}</span>
          </div>
        )}

        <div className="mt-6 grid grid-cols-1 gap-8 md:grid-cols-12">
          <div className="md:col-span-7">
            <h2 className="text-base font-semibold text-ink">Order Summary</h2>
            <ul className="mt-3 divide-y divide-border text-sm">
              {order.items.map((item) => (
                <li key={item.id} className="flex items-start justify-between gap-4 py-3">
                  <div>
                    <p className="font-medium text-ink">{item.name}</p>
                    <p className="mt-0.5 text-xs text-ink-muted">
                      {formatCurrency(item.unitPriceCents)} × {item.quantity}
                    </p>
                  </div>
                  <span className="font-mono font-semibold tabular-nums text-ink">
                    {formatCurrency(item.unitPriceCents * item.quantity)}
                  </span>
                </li>
              ))}
            </ul>

            <dl className="mt-4 space-y-2 border-t border-border pt-4 text-sm">
              <div className="flex justify-between">
                <dt className="text-ink-secondary">Subtotal</dt>
                <dd className="font-mono tabular-nums text-ink">
                  {formatCurrency(order.subtotalCents)}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-ink-secondary">Delivery Fee</dt>
                <dd className="font-mono tabular-nums text-ink">
                  {order.shippingCents === 0 ? 'Free' : formatCurrency(order.shippingCents)}
                </dd>
              </div>
              <div className="flex justify-between border-t border-border pt-2.5 text-base font-semibold text-ink">
                <dt>Total</dt>
                <dd className="font-mono tabular-nums">{formatCurrency(order.totalCents)}</dd>
              </div>
            </dl>
          </div>

          <div className="space-y-4 md:col-span-5">
            <div className="rounded-lg border border-border bg-surface-muted/50 p-4 text-sm">
              <h3 className="font-semibold text-ink">Delivery Details</h3>
              <div className="mt-2 space-y-1 text-ink-secondary">
                <p className="font-medium text-ink">{order.customerName}</p>
                <p>{order.shippingAddress.line1}</p>
                <p>
                  {order.shippingAddress.city}, {order.shippingAddress.state}{' '}
                  {order.shippingAddress.postalCode}
                </p>
                <p>{order.shippingAddress.country}</p>
                <p className="pt-2 text-xs text-ink-muted">
                  {order.customerEmail} · {order.customerPhone}
                </p>
                <p className="text-xs text-ink-muted">
                  Placed {formatShortDate(order.placedAt)}
                </p>
              </div>
            </div>

            <div className="space-y-3">
              {!isPaid && order.status !== 'cancelled' && (
                <Button
                  variant="primary"
                  size="lg"
                  fullWidth
                  loading={retrying}
                  disabled={retrying}
                  onClick={() => void handleRetryPayment()}
                  leftIcon={<RefreshCw className="h-4 w-4" />}
                >
                  {retrying ? 'Starting New Payment Session...' : 'Retry Payment'}
                </Button>
              )}

              <Button
                variant={isPaid ? 'primary' : 'outline'}
                size="lg"
                fullWidth
                onClick={() => navigate(`/orders/${order.id}`)}
                rightIcon={<ArrowRight className="h-4 w-4" />}
              >
                View Order
              </Button>

              <Button
                variant="outline"
                size="md"
                fullWidth
                onClick={() => navigate('/shop')}
              >
                Continue Shopping
              </Button>
            </div>
          </div>
        </div>
      </Card>
    </div>
  );
}
