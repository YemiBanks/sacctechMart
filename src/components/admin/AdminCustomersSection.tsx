import { useEffect, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, Eye, Search, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import {
  fetchAdminCustomers,
  updateAdminCustomerStatusRequest,
} from '../../services/adminService';
import type { AdminCustomerRecord } from '../../types/store';
import { formatCurrencyCents, formatShortDate } from '../../utils/format';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { EmptyState, ErrorState, LoadingState } from '../ui/StateFeedback';

const PAGE_SIZE = 10;

export function AdminCustomersSection() {
  const { user } = useAuth();
  const [customers, setCustomers] = useState<AdminCustomerRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [page, setPage] = useState(1);

  const [selectedCustomer, setSelectedCustomer] = useState<AdminCustomerRecord | null>(null);
  const [toggleTarget, setToggleTarget] = useState<AdminCustomerRecord | null>(null);
  const [toggling, setToggling] = useState(false);

  const loadCustomers = async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await fetchAdminCustomers();
      setCustomers(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load customers.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadCustomers();
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return customers.filter((c) => {
      if (statusFilter === 'active' && !c.isActive) return false;
      if (statusFilter === 'inactive' && c.isActive) return false;
      if (q) {
        const hay = `${c.fullName} ${c.email} ${c.phone ?? ''} ${c.role}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [customers, search, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  useEffect(() => {
    setPage(1);
  }, [search, statusFilter]);

  const handleConfirmToggle = async () => {
    if (!toggleTarget || toggling) return;
    setToggling(true);
    setFeedback(null);
    try {
      const updated = await updateAdminCustomerStatusRequest(
        toggleTarget.id,
        !toggleTarget.isActive,
      );
      setCustomers((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      if (selectedCustomer?.id === updated.id) {
        setSelectedCustomer(updated);
      }
      setFeedback({
        type: 'success',
        text: `Account for ${updated.fullName} is now ${updated.isActive ? 'active' : 'deactivated'}.`,
      });
      setToggleTarget(null);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to update customer status.',
      });
      setToggleTarget(null);
    } finally {
      setToggling(false);
    }
  };

  if (loading && customers.length === 0) {
    return <LoadingState label="Loading registered customers" />;
  }

  if (error && customers.length === 0) {
    return (
      <ErrorState title="Unable to load customers" description={error} onRetry={loadCustomers} />
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold text-ink">Customer Management</h2>
        <p className="text-sm text-ink-secondary">
          Inspect registered customer profiles, order history summaries, and account status.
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
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search customer name, email, or phone..."
              aria-label="Search customers"
              className="min-h-[44px] w-full rounded-lg border border-border-strong bg-surface pl-10 pr-3.5 text-sm text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none"
            />
          </div>

          <select
            aria-label="Filter customers by account status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
            className="min-h-[44px] rounded-lg border border-border-strong bg-surface px-3 text-sm text-ink focus:border-accent focus:outline-none"
          >
            <option value="all">All Accounts</option>
            <option value="active">Active</option>
            <option value="inactive">Deactivated</option>
          </select>
        </div>
      </Card>

      {filtered.length === 0 ? (
        <EmptyState
          title="No matching customers"
          description="Registered accounts from SactechMart will appear here."
        />
      ) : (
        <Card padding="none">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-border bg-surface-muted/50 text-xs font-medium text-ink-muted">
                  <th className="py-3 pl-5 pr-4">Customer</th>
                  <th className="py-3 pr-4">Role</th>
                  <th className="py-3 pr-4">Joined</th>
                  <th className="py-3 pr-4 text-right">Orders</th>
                  <th className="py-3 pr-4 text-right">Total Spent</th>
                  <th className="py-3 pr-4">Status</th>
                  <th className="py-3 pl-2 pr-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {pageItems.map((customer) => {
                  const isSelf = customer.id === user?.id;
                  return (
                    <tr key={customer.id} className="hover:bg-canvas/60">
                      <td className="py-3 pl-5 pr-4">
                        <p className="font-medium text-ink">{customer.fullName}</p>
                        <p className="text-xs text-ink-muted">
                          {customer.email}
                          {customer.phone ? ` · ${customer.phone}` : ''}
                        </p>
                      </td>
                      <td className="py-3 pr-4 text-xs capitalize text-ink-secondary">
                        {customer.role}
                      </td>
                      <td className="py-3 pr-4 text-xs text-ink-muted whitespace-nowrap">
                        {formatShortDate(customer.createdAt)}
                      </td>
                      <td className="py-3 pr-4 text-right font-mono tabular-nums text-ink">
                        {customer.orderCount}
                      </td>
                      <td className="py-3 pr-4 text-right font-mono tabular-nums font-medium text-ink">
                        {formatCurrencyCents(customer.totalSpentCents)}
                      </td>
                      <td className="py-3 pr-4 text-xs font-medium">
                        <span className={customer.isActive ? 'text-success' : 'text-danger'}>
                          {customer.isActive ? 'Active' : 'Deactivated'}
                        </span>
                      </td>
                      <td className="py-3 pl-2 pr-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <Button
                            variant="outline"
                            size="sm"
                            leftIcon={<Eye className="h-3.5 w-3.5" />}
                            onClick={() => setSelectedCustomer(customer)}
                          >
                            Inspect
                          </Button>
                          {!isSelf && (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => setToggleTarget(customer)}
                              className={
                                customer.isActive
                                  ? 'text-danger hover:bg-danger-soft hover:text-danger'
                                  : 'text-success hover:bg-success-soft hover:text-success'
                              }
                            >
                              {customer.isActive ? 'Deactivate' : 'Reactivate'}
                            </Button>
                          )}
                        </div>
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
                {Math.min(safePage * PAGE_SIZE, filtered.length)} of {filtered.length} accounts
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

      {/* Inspect Customer Modal */}
      {selectedCustomer && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="customer-modal-title"
        >
          <div
            className="fixed inset-0 bg-slate-900/50 backdrop-blur-[2px]"
            onClick={() => setSelectedCustomer(null)}
            aria-hidden="true"
          />
          <div className="relative z-10 max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-xl border border-border bg-surface p-6 shadow-xl">
            <div className="flex items-start justify-between gap-4 border-b border-border pb-4">
              <div>
                <p className="text-xs font-medium capitalize text-ink-muted">
                  {selectedCustomer.role} Account ·{' '}
                  {selectedCustomer.isActive ? 'Active' : 'Deactivated'}
                </p>
                <h3 id="customer-modal-title" className="mt-1 text-xl font-bold text-ink">
                  {selectedCustomer.fullName}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedCustomer(null)}
                aria-label="Close customer profile"
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-ink-muted hover:bg-surface-muted hover:text-ink cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <dl className="mt-5 grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-xs text-ink-muted">Email</dt>
                <dd className="font-medium text-ink">{selectedCustomer.email}</dd>
              </div>
              <div>
                <dt className="text-xs text-ink-muted">Phone</dt>
                <dd className="font-medium text-ink">{selectedCustomer.phone || 'Not provided'}</dd>
              </div>
              <div>
                <dt className="text-xs text-ink-muted">Registered</dt>
                <dd className="font-medium text-ink">
                  {formatShortDate(selectedCustomer.createdAt)}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-ink-muted">Last Sign-In</dt>
                <dd className="font-medium text-ink">
                  {selectedCustomer.lastSignInAt
                    ? formatShortDate(selectedCustomer.lastSignInAt)
                    : 'No sign-in recorded'}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-ink-muted">Email Verification</dt>
                <dd className="font-medium text-ink">
                  {selectedCustomer.emailConfirmed ? 'Verified' : 'Pending verification'}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-ink-muted">Lifetime Spend</dt>
                <dd className="font-mono font-semibold text-ink tabular-nums">
                  {formatCurrencyCents(selectedCustomer.totalSpentCents)} (
                  {selectedCustomer.orderCount} orders)
                </dd>
              </div>
            </dl>

            <div className="mt-6 border-t border-border pt-5">
              <h4 className="text-sm font-semibold text-ink">Order History</h4>
              {selectedCustomer.recentOrders.length === 0 ? (
                <p className="mt-2 text-sm text-ink-muted">No orders placed by this account yet.</p>
              ) : (
                <div className="mt-3 divide-y divide-border">
                  {selectedCustomer.recentOrders.map((ord) => (
                    <div key={ord.id} className="flex items-center justify-between py-2.5 text-sm">
                      <div>
                        <p className="font-mono text-xs font-semibold text-ink">
                          {ord.orderNumber}
                        </p>
                        <p className="text-xs capitalize text-ink-muted">
                          {formatShortDate(ord.placedAt)} · {ord.status} · {ord.paymentStatus}
                        </p>
                      </div>
                      <span className="font-mono font-medium text-ink tabular-nums">
                        {formatCurrencyCents(ord.totalCents)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(toggleTarget)}
        title={toggleTarget?.isActive ? 'Deactivate customer account?' : 'Reactivate customer account?'}
        description={
          toggleTarget?.isActive
            ? `Deactivating "${toggleTarget.fullName}" (${toggleTarget.email}) prevents them from signing in or placing member orders.`
            : `Reactivating "${toggleTarget?.fullName ?? ''}" restores their sign-in and account access.`
        }
        impactNote="Historical orders and receipts remain intact regardless of account activation status."
        confirmLabel={toggleTarget?.isActive ? 'Deactivate Account' : 'Reactivate Account'}
        variant={toggleTarget?.isActive ? 'danger' : 'primary'}
        loading={toggling}
        onConfirm={handleConfirmToggle}
        onCancel={() => setToggleTarget(null)}
      />
    </div>
  );
}
