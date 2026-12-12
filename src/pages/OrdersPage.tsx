import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRight, Package, RefreshCw, Search } from 'lucide-react';
import { useRouter } from '../context/RouterContext';
import { useStorefront } from '../context/StorefrontContext';
import { formatCurrency, formatShortDate } from '../utils/format';
import { OrderStatusLabel, PaymentStatusLabel } from '../components/orders/OrderStatusBadge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { EmptyState, ErrorState, LoadingState } from '../components/ui/StateFeedback';

export function OrdersPage() {
  const { navigate } = useRouter();
  const { orders, ordersLoading, ordersError, refreshOrders } = useStorefront();
  const [query, setQuery] = useState('');

  useEffect(() => {
    void refreshOrders();
  }, [refreshOrders]);

  const filteredOrders = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return orders;
    return orders.filter(
      (order) =>
        order.orderNumber.toLowerCase().includes(q) ||
        order.customerEmail.toLowerCase().includes(q),
    );
  }, [orders, query]);

  return (
    <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6 lg:px-8 lg:py-14">
      <div className="flex flex-col gap-4 border-b border-border pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">Orders</p>
          <h1 className="mt-1 text-3xl font-bold tracking-tight text-ink">Order History</h1>
          <p className="mt-1 text-sm text-ink-secondary">
            Track order status, payment status, shipping details, and itemized receipts.
          </p>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative w-full sm:w-64">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Lookup order #..."
              aria-label="Filter orders by order number"
              className="min-h-[44px] w-full rounded-lg border border-border-strong bg-surface pl-10 pr-3.5 text-sm text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none"
            />
          </div>
          <Button
            variant="outline"
            size="sm"
            loading={ordersLoading}
            onClick={() => void refreshOrders()}
            leftIcon={<RefreshCw className="h-4 w-4" />}
          >
            Refresh
          </Button>
        </div>
      </div>

      <div className="mt-8 space-y-4">
        {ordersLoading && orders.length === 0 ? (
          <LoadingState
            label="Loading your order history"
            description="Fetching orders associated with your SactechMart account."
          />
        ) : ordersError && orders.length === 0 ? (
          <ErrorState
            title="Unable to load orders"
            message={ordersError}
            onRetry={() => void refreshOrders()}
          />
        ) : orders.length === 0 ? (
          <EmptyState
            icon={<Package className="h-6 w-6" aria-hidden="true" />}
            title="You haven't placed any orders yet"
            description="Browse the SactechMart catalog to place your first hardware order."
            action={
              <Button variant="primary" onClick={() => navigate('/shop')}>
                Browse Products
              </Button>
            }
          />
        ) : filteredOrders.length === 0 ? (
          <EmptyState
            icon={<Package className="h-6 w-6" aria-hidden="true" />}
            title="No matching orders"
            description="Check the order number you entered or clear the search filter to view all orders."
            action={
              <Button variant="outline" onClick={() => setQuery('')}>
                Clear search
              </Button>
            }
          />
        ) : (
          filteredOrders.map((order) => (
            <Card key={order.id} padding="md">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="font-mono text-sm font-semibold tabular-nums text-ink">
                      {order.orderNumber}
                    </span>
                    <span className="text-xs text-ink-muted" aria-hidden="true">
                      ·
                    </span>
                    <span className="text-xs text-ink-secondary">
                      Placed {formatShortDate(order.placedAt)}
                    </span>
                  </div>
                  <p className="text-sm text-ink-secondary">
                    {order.items.length} {order.items.length === 1 ? 'item' : 'items'} ·{' '}
                    {order.shippingAddress.city}
                    {order.shippingAddress.state ? `, ${order.shippingAddress.state}` : ''}
                  </p>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-0.5">
                    <OrderStatusLabel status={order.status} />
                    <span className="text-xs text-ink-muted" aria-hidden="true">
                      ·
                    </span>
                    <PaymentStatusLabel status={order.paymentStatus} />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-4 sm:justify-end">
                  <span className="font-mono text-base font-semibold tabular-nums text-ink">
                    {formatCurrency(order.totalCents)}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => navigate(`/orders/${order.id}`)}
                    rightIcon={<ArrowRight className="h-4 w-4" />}
                  >
                    Order Details
                  </Button>
                </div>
              </div>
            </Card>
          ))
        )}
      </div>
    </div>
  );
}
