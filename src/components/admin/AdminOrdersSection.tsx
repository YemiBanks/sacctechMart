import { useEffect, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, Eye, Search, X } from 'lucide-react';
import {
  fetchAdminOrders,
  updateAdminOrderStatusRequest,
} from '../../services/adminService';
import type { OrderRecord, OrderStatus, PaymentStatus } from '../../types/store';
import { formatCurrencyCents, formatShortDate } from '../../utils/format';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { Select } from '../ui/Input';
import { EmptyState, ErrorState, LoadingState } from '../ui/StateFeedback';

const PAGE_SIZE = 10;

const ORDER_STATUS_OPTIONS: Array<{ value: OrderStatus; label: string }> = [
  { value: 'pending', label: 'Pending' },
  { value: 'confirmed', label: 'Confirmed' },
  { value: 'processing', label: 'Processing' },
  { value: 'shipped', label: 'Shipped' },
  { value: 'delivered', label: 'Delivered' },
  { value: 'cancelled', label: 'Cancelled' },
];

export function AdminOrdersSection() {
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );

  const [search, setSearch] = useState('');
  const [orderStatusFilter, setOrderStatusFilter] = useState<'all' | OrderStatus>('all');
  const [paymentStatusFilter, setPaymentStatusFilter] = useState<'all' | PaymentStatus>('all');
  const [page, setPage] = useState(1);

  const [selectedOrder, setSelectedOrder] = useState<OrderRecord | null>(null);
  const [statusDraft, setStatusDraft] = useState<OrderStatus>('pending');
  const [savingStatus, setSavingStatus] = useState(false);

  const loadOrders = async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await fetchAdminOrders();
      setOrders(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load orders.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadOrders();
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orders.filter((o) => {
      if (orderStatusFilter !== 'all' && o.status !== orderStatusFilter) return false;
      if (paymentStatusFilter !== 'all' && o.paymentStatus !== paymentStatusFilter) return false;
      if (q) {
        const hay = `${o.orderNumber} ${o.customerName} ${o.customerEmail} ${o.customerPhone}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [orders, search, orderStatusFilter, paymentStatusFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  useEffect(() => {
    setPage(1);
  }, [search, orderStatusFilter, paymentStatusFilter]);

  const openOrderDetail = (order: OrderRecord) => {
    setSelectedOrder(order);
    setStatusDraft(order.status);
  };

  const handleUpdateStatus = async () => {
    if (!selectedOrder || savingStatus) return;
    setSavingStatus(true);
    setFeedback(null);
    try {
      const updated = await updateAdminOrderStatusRequest(selectedOrder.id, statusDraft);
      setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
      setSelectedOrder(updated);
      setFeedback({
        type: 'success',
        text: `Updated order ${updated.orderNumber} fulfillment status to "${updated.status}".`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to update order status.',
      });
    } finally {
      setSavingStatus(false);
    }
  };

  if (loading && orders.length === 0) {
    return <LoadingState label="Loading store orders" />;
  }

  if (error && orders.length === 0) {
    return <ErrorState title="Unable to load orders" description={error} onRetry={loadOrders} />;
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold text-ink">Order Management</h2>
        <p className="text-sm text-ink-secondary">
          Review customer purchases, shipping destinations, line items, and update fulfillment stages.
        </p>
      </div>

      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`flex items-start justify-between gap-3 rounded-lg border p-3.5 text-sm ${
            feedback.type === 'error'
              ? 'border-danger/30 bg-danger-soft text-ink'
              : 'border-success/30 bg-success-soft text-ink'
          }`}
        >
          <div className="flex items-start gap-2.5">
            {feedback.type === 'error' ? (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-danger" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden="true" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-ink-muted hover:text-ink cursor-pointer"
            aria-label="Dismiss notification"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      <Card padding="sm">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
          <div className="relative md:col-span-6">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search order number, customer name, or email..."
              aria-label="Search orders"
              className="min-h-[44px] w-full rounded-lg border border-border-strong bg-surface pl-10 pr-3.5 text-sm text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none"
            />
          </div>

          <div className="md:col-span-3">
            <select
              aria-label="Filter by order status"
              value={orderStatusFilter}
              onChange={(e) => setOrderStatusFilter(e.target.value as typeof orderStatusFilter)}
              className="min-h-[44px] w-full rounded-lg border border-border-strong bg-surface px-3 text-sm text-ink focus:border-accent focus:outline-none"
            >
              <option value="all">All Order Statuses</option>
              {ORDER_STATUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-3">
            <select
              aria-label="Filter by payment status"
              value={paymentStatusFilter}
              onChange={(e) => setPaymentStatusFilter(e.target.value as typeof paymentStatusFilter)}
              className="min-h-[44px] w-full rounded-lg border border-border-strong bg-surface px-3 text-sm text-ink focus:border-accent focus:outline-none"
            >
              <option value="all">All Payment Statuses</option>
              <option value="pending">Pending</option>
              <option value="paid">Paid</option>
              <option value="failed">Failed</option>
              <option value="refunded">Refunded</option>
            </select>
          </div>
        </div>
      </Card>

      {filtered.length === 0 ? (
        <EmptyState
          title="No orders match your filters"
          description="Customer orders appear here automatically as checkouts are completed."
        />
      ) : (
        <Card padding="none">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-border bg-surface-muted/50 text-xs font-medium text-ink-muted">
                  <th className="py-3 pl-5 pr-4">Order #</th>
                  <th className="py-3 pr-4">Date</th>
                  <th className="py-3 pr-4">Customer</th>
                  <th className="py-3 pr-4 text-right">Items</th>
                  <th className="py-3 pr-4 text-right">Total</th>
                  <th className="py-3 pr-4">Payment</th>
                  <th className="py-3 pr-4">Fulfillment</th>
                  <th className="py-3 pl-2 pr-5 text-right">Inspect</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {pageItems.map((order) => {
                  const unitCount = order.items.reduce((s, item) => s + item.quantity, 0);
                  return (
                    <tr key={order.id} className="hover:bg-canvas/60">
                      <td className="py-3 pl-5 pr-4 font-mono text-xs font-semibold text-ink">
                        {order.orderNumber}
                      </td>
                      <td className="py-3 pr-4 text-xs text-ink-muted whitespace-nowrap">
                        {formatShortDate(order.placedAt)}
                      </td>
                      <td className="py-3 pr-4">
                        <p className="font-medium text-ink">{order.customerName}</p>
                        <p className="text-xs text-ink-muted">
                          {order.customerEmail} · {order.isGuest ? 'Guest' : 'Account'}
                        </p>
                      </td>
                      <td className="py-3 pr-4 text-right font-mono tabular-nums text-ink-secondary">
                        {unitCount}
                      </td>
                      <td className="py-3 pr-4 text-right font-mono tabular-nums font-medium text-ink">
                        {formatCurrencyCents(order.totalCents)}
                      </td>
                      <td className="py-3 pr-4 text-xs capitalize">
                        <span
                          className={
                            order.paymentStatus === 'paid'
                              ? 'font-semibold text-success'
                              : order.paymentStatus === 'failed'
                                ? 'font-semibold text-danger'
                                : 'text-ink-secondary'
                          }
                        >
                          {order.paymentStatus}
                        </span>
                      </td>
                      <td className="py-3 pr-4 text-xs font-medium capitalize text-ink">
                        {order.status}
                      </td>
                      <td className="py-3 pl-2 pr-5 text-right">
                        <Button
                          variant="outline"
                          size="sm"
                          leftIcon={<Eye className="h-3.5 w-3.5" />}
                          onClick={() => openOrderDetail(order)}
                        >
                          Details
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {totalPages > 1 && (
            <div className="flex items-center justify-between border-t border-border px-5 py-3 text-xs text-ink-secondary">
              <span className="tabular-nums">
                Showing {(safePage - 1) * PAGE_SIZE + 1}–
                {Math.min(safePage * PAGE_SIZE, filtered.length)} of {filtered.length} orders
              </span>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </Button>
                <span className="font-mono tabular-nums">
                  {safePage} / {totalPages}
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  Next
                </Button>
              </div>
            </div>
          )}
        </Card>
      )}

      {/* Order Detail Drawer / Modal */}
      {selectedOrder && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="order-detail-title"
        >
          <div
            className="fixed inset-0 bg-slate-900/50 backdrop-blur-[2px]"
            onClick={() => !savingStatus && setSelectedOrder(null)}
            aria-hidden="true"
          />

          <div className="relative z-10 max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-border bg-surface p-6 shadow-xl">
            <div className="flex items-start justify-between gap-4 border-b border-border pb-4">
              <div>
                <p className="font-mono text-xs text-ink-muted">
                  Placed {formatShortDate(selectedOrder.placedAt)} ·{' '}
                  {selectedOrder.isGuest ? 'Guest Checkout' : 'Registered Customer'}
                </p>
                <h3 id="order-detail-title" className="mt-1 text-xl font-bold text-ink">
                  Order {selectedOrder.orderNumber}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => !savingStatus && setSelectedOrder(null)}
                aria-label="Close order details"
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-ink-muted hover:bg-surface-muted hover:text-ink cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="mt-5 grid grid-cols-1 gap-6 sm:grid-cols-2">
              <div className="space-y-1.5 text-sm">
                <p className="text-xs font-medium text-ink-muted">Customer Contact</p>
                <p className="font-semibold text-ink">{selectedOrder.customerName}</p>
                <p className="text-ink-secondary">{selectedOrder.customerEmail}</p>
                <p className="text-ink-secondary">{selectedOrder.customerPhone}</p>
              </div>

              <div className="space-y-1.5 text-sm">
                <p className="text-xs font-medium text-ink-muted">Delivery Address</p>
                <p className="text-ink">{selectedOrder.shippingAddress.line1}</p>
                <p className="text-ink-secondary">
                  {selectedOrder.shippingAddress.city}, {selectedOrder.shippingAddress.state}{' '}
                  {selectedOrder.shippingAddress.postalCode}
                </p>
                <p className="text-ink-secondary">{selectedOrder.shippingAddress.country}</p>
              </div>
            </div>

            {/* Line Items */}
            <div className="mt-6 border-t border-border pt-5">
              <h4 className="text-sm font-semibold text-ink">Ordered Items</h4>
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-border text-xs text-ink-muted">
                      <th className="py-2 pr-3">Product</th>
                      <th className="py-2 pr-3 text-right">Unit Price</th>
                      <th className="py-2 pr-3 text-right">Qty</th>
                      <th className="py-2 text-right">Subtotal</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {selectedOrder.items.map((item) => (
                      <tr key={item.id}>
                        <td className="py-2.5 pr-3 font-medium text-ink">{item.name}</td>
                        <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-ink-secondary">
                          {formatCurrencyCents(item.unitPriceCents)}
                        </td>
                        <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-ink">
                          {item.quantity}
                        </td>
                        <td className="py-2.5 text-right font-mono tabular-nums font-medium text-ink">
                          {formatCurrencyCents(item.unitPriceCents * item.quantity)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <dl className="mt-4 space-y-1.5 border-t border-border pt-4 text-sm">
                <div className="flex justify-between">
                  <dt className="text-ink-secondary">Subtotal</dt>
                  <dd className="font-mono tabular-nums text-ink">
                    {formatCurrencyCents(selectedOrder.subtotalCents)}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-ink-secondary">Delivery Fee</dt>
                  <dd className="font-mono tabular-nums text-ink">
                    {selectedOrder.shippingCents === 0
                      ? 'Free'
                      : formatCurrencyCents(selectedOrder.shippingCents)}
                  </dd>
                </div>
                <div className="flex justify-between border-t border-border pt-2 text-base font-bold text-ink">
                  <dt>Total Amount</dt>
                  <dd className="font-mono tabular-nums">
                    {formatCurrencyCents(selectedOrder.totalCents)}
                  </dd>
                </div>
                <div className="flex justify-between text-xs text-ink-muted pt-1">
                  <dt>Payment Status ({selectedOrder.paymentMethod})</dt>
                  <dd className="capitalize font-medium text-ink">
                    {selectedOrder.paymentStatus}
                  </dd>
                </div>
              </dl>
            </div>

            {/* Order Status Update */}
            <div className="mt-6 rounded-lg border border-border bg-canvas p-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                <div className="flex-1">
                  <Select
                    label="Update Fulfillment Status"
                    value={statusDraft}
                    onChange={(e) => setStatusDraft(e.target.value as OrderStatus)}
                    disabled={savingStatus}
                  >
                    {ORDER_STATUS_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </Select>
                </div>
                <Button
                  variant="primary"
                  size="md"
                  loading={savingStatus}
                  disabled={savingStatus || statusDraft === selectedOrder.status}
                  onClick={() => void handleUpdateStatus()}
                >
                  Save Status
                </Button>
              </div>
              <p className="mt-2 text-xs text-ink-muted">
                Payment verification remains decoupled from live gateway keys; fulfillment updates
                apply directly to the database order record.
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
