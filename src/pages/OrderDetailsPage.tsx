import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, ArrowLeft, CreditCard } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useRouter } from '../context/RouterContext';
import { fetchOrderById } from '../services/orderService';
import { initializeOrderPayment } from '../services/paymentService';
import type { OrderRecord } from '../types/store';
import { formatCurrency, formatShortDate } from '../utils/format';
import { OrderStatusLabel, PaymentStatusLabel } from '../components/orders/OrderStatusBadge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { ErrorState, LoadingState } from '../components/ui/StateFeedback';

export function OrderDetailsPage({ orderId }: { orderId: string }) {
  const { navigate } = useRouter();
  const { user, isAuthenticated, loading: authLoading } = useAuth();

  const [order, setOrder] = useState<OrderRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [initiatingPayment, setInitiatingPayment] = useState(false);
  const [paymentError, setPaymentError] = useState<string | null>(null);

  const loadOrder = useCallback(async () => {
    if (authLoading) return;
    setLoading(true);
    setError(null);
    try {
      const found = await fetchOrderById(orderId, isAuthenticated && user ? user.id : null);
      setOrder(found);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load order details.');
    } finally {
      setLoading(false);
    }
  }, [authLoading, isAuthenticated, orderId, user]);

  useEffect(() => {
    void loadOrder();
  }, [loadOrder]);

  const handlePayNow = async () => {
    if (!order || initiatingPayment) return;
    setInitiatingPayment(true);
    setPaymentError(null);
    try {
      const init = await initializeOrderPayment({
        orderId: order.id,
        attemptKey: `order_detail_${Date.now()}`,
      });
      if (init.checkoutUrl.startsWith('/')) {
        navigate(init.checkoutUrl);
      } else {
        window.location.assign(init.checkoutUrl);
      }
    } catch (err) {
      setPaymentError(
        err instanceof Error ? err.message : 'Unable to start payment session.',
      );
      setInitiatingPayment(false);
    }
  };

  if (loading || authLoading) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-14 sm:px-6 lg:px-8">
        <LoadingState
          label="Loading order details"
          description="Verifying order authorization and retrieving your itemized receipt."
        />
      </div>
    );
  }

  if (error) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 sm:px-6 lg:px-8">
        <ErrorState
          title="Unable to load order"
          message={error}
          onRetry={() => void loadOrder()}
        />
      </div>
    );
  }

  if (!order) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 sm:px-6 lg:px-8 space-y-6">
        <ErrorState
          title="Order not found or access restricted"
          message={
            isAuthenticated
              ? 'We could not locate an order matching that identifier under your account.'
              : 'Guest order receipts are only available in the session where the order was placed. Sign in to view orders tied to your account.'
          }
          onRetry={() => navigate(isAuthenticated ? '/orders' : '/shop')}
          retryLabel={isAuthenticated ? 'Back to Orders' : 'Continue Shopping'}
        />
        {!isAuthenticated && (
          <div className="flex justify-center">
            <Button
              variant="primary"
              onClick={() => navigate(`/login?redirect=${encodeURIComponent(`/orders/${orderId}`)}`)}
            >
              Sign In to View Account Orders
            </Button>
          </div>
        )}
      </div>
    );
  }

  const paymentMethodLabel =
    order.paymentMethod === 'cash_on_delivery'
      ? 'Pay on Delivery'
      : 'Online Card Checkout';

  const canPayOnlineNow =
    order.paymentMethod !== 'cash_on_delivery' &&
    order.status !== 'cancelled' &&
    (order.paymentStatus === 'pending' || order.paymentStatus === 'failed');

  return (
    <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6 lg:px-8 lg:py-14">
      <button
        type="button"
        onClick={() => navigate(isAuthenticated ? '/orders' : '/shop')}
        className="inline-flex min-h-[44px] items-center gap-2 text-sm font-medium text-ink-secondary hover:text-ink cursor-pointer"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        <span>{isAuthenticated ? 'Back to Orders' : 'Continue Shopping'}</span>
      </button>

      <div className="mt-4 flex flex-col gap-4 border-b border-border pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
            Order Receipt
          </p>
          <h1 className="mt-1 font-mono text-2xl font-bold tracking-tight tabular-nums text-ink sm:text-3xl">
            {order.orderNumber}
          </h1>
          <p className="mt-1 text-sm text-ink-secondary">
            Placed on {formatShortDate(order.placedAt)}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <div className="flex flex-col sm:items-end">
            <span className="text-[11px] font-medium uppercase tracking-wider text-ink-muted">
              Order Status
            </span>
            <OrderStatusLabel status={order.status} />
          </div>
          <div className="h-8 w-px bg-border hidden sm:block" aria-hidden="true" />
          <div className="flex flex-col sm:items-end">
            <span className="text-[11px] font-medium uppercase tracking-wider text-ink-muted">
              Payment Status
            </span>
            <PaymentStatusLabel status={order.paymentStatus} />
          </div>
        </div>
      </div>

      <div className="mt-8 grid grid-cols-1 gap-6 md:grid-cols-12">
        <div className="md:col-span-7">
          <Card padding="md">
            <h2 className="text-base font-semibold text-ink">Items Ordered</h2>
            <ul className="mt-4 divide-y divide-border text-sm">
              {order.items.map((item) => (
                <li key={item.id} className="flex items-start justify-between gap-4 py-3.5">
                  <div>
                    {item.productSlug ? (
                      <a
                        href={`/product/${item.productSlug}`}
                        onClick={(e) => {
                          e.preventDefault();
                          navigate(`/product/${item.productSlug}`);
                        }}
                        className="font-medium text-ink hover:text-accent transition-colors"
                      >
                        {item.name}
                      </a>
                    ) : (
                      <span className="font-medium text-ink">{item.name}</span>
                    )}
                    <p className="mt-0.5 text-xs text-ink-muted">
                      {formatCurrency(item.unitPriceCents)} each · Qty {item.quantity}
                    </p>
                  </div>
                  <span className="font-mono font-semibold tabular-nums text-ink">
                    {formatCurrency(item.unitPriceCents * item.quantity)}
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        </div>

        <div className="space-y-6 md:col-span-5">
          <Card padding="md">
            <h2 className="text-base font-semibold text-ink">Shipping Destination</h2>
            <div className="mt-3 space-y-1 text-sm text-ink-secondary">
              <p className="font-medium text-ink">{order.customerName}</p>
              <p>{order.shippingAddress.line1}</p>
              <p>
                {order.shippingAddress.city}
                {order.shippingAddress.state ? `, ${order.shippingAddress.state}` : ''}{' '}
                {order.shippingAddress.postalCode}
              </p>
              <p>{order.shippingAddress.country}</p>
              <p className="pt-2 text-xs text-ink-muted">
                {order.customerEmail}
                {order.customerPhone ? ` · ${order.customerPhone}` : ''}
              </p>
            </div>
          </Card>

          <Card padding="md">
            <h2 className="text-base font-semibold text-ink">Payment Summary</h2>
            <dl className="mt-3 space-y-2.5 text-sm">
              <div className="flex justify-between">
                <dt className="text-ink-secondary">Payment Method</dt>
                <dd className="font-medium text-ink">{paymentMethodLabel}</dd>
              </div>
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
              <div className="flex justify-between border-t border-border pt-3 text-base font-semibold text-ink">
                <dt>Total</dt>
                <dd className="font-mono tabular-nums">{formatCurrency(order.totalCents)}</dd>
              </div>
            </dl>

            {paymentError && (
              <div
                role="alert"
                className="mt-4 flex items-start gap-2 rounded-lg border border-danger/30 bg-danger-soft/60 p-3 text-xs text-ink"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-danger" aria-hidden="true" />
                <span>{paymentError}</span>
              </div>
            )}

            {canPayOnlineNow && (
              <div className="mt-4 border-t border-border pt-4">
                <Button
                  variant="primary"
                  size="md"
                  fullWidth
                  loading={initiatingPayment}
                  disabled={initiatingPayment}
                  onClick={() => void handlePayNow()}
                  leftIcon={<CreditCard className="h-4 w-4" />}
                >
                  {order.paymentStatus === 'failed' ? 'Retry Payment' : 'Complete Payment'}
                </Button>
              </div>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
