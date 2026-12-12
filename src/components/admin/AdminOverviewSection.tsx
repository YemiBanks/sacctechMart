import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  DollarSign,
  Package,
  ShoppingBag,
  Users,
  XCircle,
} from 'lucide-react';
import type { AdminOverviewData, OrderStatus } from '../../types/store';
import { formatCurrencyCents, formatShortDate } from '../../utils/format';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { ErrorState, LoadingState } from '../ui/StateFeedback';

interface AdminOverviewSectionProps {
  data: AdminOverviewData | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onNavigateSection: (sectionPath: string) => void;
}

const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  pending: 'Pending',
  confirmed: 'Confirmed',
  processing: 'Processing',
  shipped: 'Shipped',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
};

const ORDER_STATUS_BAR_COLORS: Record<OrderStatus, string> = {
  pending: 'bg-amber-500',
  confirmed: 'bg-blue-500',
  processing: 'bg-indigo-600',
  shipped: 'bg-sky-600',
  delivered: 'bg-emerald-600',
  cancelled: 'bg-slate-400',
};

export function AdminOverviewSection({
  data,
  loading,
  error,
  onRetry,
  onNavigateSection,
}: AdminOverviewSectionProps) {
  if (loading && !data) {
    return (
      <LoadingState
        label="Loading store metrics"
        description="Aggregating catalog, inventory, customer, and order activity."
      />
    );
  }

  if (error && !data) {
    return (
      <ErrorState
        title="Unable to load dashboard overview"
        description={error}
        onRetry={onRetry}
      />
    );
  }

  if (!data) return null;

  const { metrics, salesByDay, ordersByStatus, inventoryBreakdown, categoryBreakdown } = data;
  const maxDaySales = Math.max(1, ...salesByDay.map((d) => d.salesCents));
  const totalOrderStatuses = Math.max(
    1,
    ordersByStatus.reduce((sum, item) => sum + item.count, 0),
  );
  const totalInv = Math.max(
    1,
    inventoryBreakdown.inStock + inventoryBreakdown.lowStock + inventoryBreakdown.outOfStock,
  );

  const kpiCards = [
    {
      label: 'Total Sales Value',
      value: formatCurrencyCents(metrics.totalSalesCents),
      sub: `${metrics.totalOrders} total orders recorded`,
      icon: DollarSign,
      tone: 'text-accent bg-accent-soft',
    },
    {
      label: 'Total Orders',
      value: String(metrics.totalOrders),
      sub: `${metrics.pendingOrders} pending · ${metrics.completedOrders} delivered`,
      icon: ShoppingBag,
      tone: 'text-ink bg-surface-muted',
    },
    {
      label: 'Catalog Products',
      value: String(metrics.totalProducts),
      sub: `${metrics.activeProducts} active · ${metrics.totalCategories} categories`,
      icon: Package,
      tone: 'text-ink bg-surface-muted',
    },
    {
      label: 'Registered Customers',
      value: String(metrics.totalCustomers),
      sub: `${metrics.totalReviews} product reviews`,
      icon: Users,
      tone: 'text-ink bg-surface-muted',
    },
    {
      label: 'Pending Fulfillment',
      value: String(metrics.pendingOrders),
      sub: 'Pending, confirmed, or processing',
      icon: Clock,
      tone: 'text-warning bg-warning-soft',
    },
    {
      label: 'Completed Orders',
      value: String(metrics.completedOrders),
      sub: 'Delivered to customers',
      icon: CheckCircle2,
      tone: 'text-success bg-success-soft',
    },
    {
      label: 'Low Stock Products',
      value: String(metrics.lowStockCount),
      sub: '1–5 units remaining',
      icon: AlertTriangle,
      tone: 'text-warning bg-warning-soft',
    },
    {
      label: 'Out of Stock',
      value: String(metrics.outOfStockCount),
      sub: '0 units available',
      icon: XCircle,
      tone: 'text-danger bg-danger-soft',
    },
  ];

  return (
    <div className="space-y-8">
      {/* KPI Metrics Grid */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpiCards.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <Card key={kpi.label} padding="md">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-ink-muted">{kpi.label}</p>
                  <p className="mt-2 font-[family-name:var(--font-display)] text-2xl font-bold tracking-tight text-ink tabular-nums">
                    {kpi.value}
                  </p>
                  <p className="mt-1 text-xs text-ink-secondary">{kpi.sub}</p>
                </div>
                <div
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${kpi.tone}`}
                >
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </div>
              </div>
            </Card>
          );
        })}
      </div>

      {/* Charts Row: Sales Trend & Order/Inventory Health */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* 7-Day Sales Bar Chart */}
        <Card padding="md" className="lg:col-span-7">
          <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-base font-semibold text-ink">7-Day Sales & Order Volume</h2>
              <p className="text-xs text-ink-muted">
                Gross order value (excluding cancelled/failed orders) across the past 7 days
              </p>
            </div>
            <span className="font-mono text-xs font-medium text-ink-secondary tabular-nums">
              {formatCurrencyCents(salesByDay.reduce((s, d) => s + d.salesCents, 0))} total
            </span>
          </div>

          <div className="mt-6 flex h-52 items-end gap-2 sm:gap-4 border-b border-border pb-3">
            {salesByDay.map((day) => {
              const heightPct =
                day.salesCents > 0 ? Math.max(8, Math.round((day.salesCents / maxDaySales) * 100)) : 2;
              return (
                <div key={day.date} className="group flex flex-1 flex-col items-center gap-2 h-full justify-end">
                  <div className="text-[11px] font-mono text-ink-muted tabular-nums opacity-0 group-hover:opacity-100 transition-opacity">
                    {day.orderCount > 0 ? formatCurrencyCents(day.salesCents) : formatCurrencyCents(0)}
                  </div>
                  <div
                    className={`w-full max-w-[44px] rounded-t-md transition-colors ${
                      day.salesCents > 0 ? 'bg-accent hover:bg-accent-hover' : 'bg-surface-muted'
                    }`}
                    style={{ height: `${heightPct}%` }}
                    title={`${day.label}: ${formatCurrencyCents(day.salesCents)} (${day.orderCount} orders)`}
                  />
                </div>
              );
            })}
          </div>
          <div className="mt-2 grid grid-cols-7 gap-2 text-center">
            {salesByDay.map((day) => (
              <div key={day.date} className="space-y-0.5">
                <p className="text-xs font-medium text-ink-secondary">{day.label}</p>
                <p className="font-mono text-[11px] text-ink-muted tabular-nums">
                  {day.orderCount} {day.orderCount === 1 ? 'ord' : 'ords'}
                </p>
              </div>
            ))}
          </div>
        </Card>

        {/* Orders & Inventory Breakdown */}
        <Card padding="md" className="lg:col-span-5 flex flex-col justify-between gap-6">
          <div>
            <h2 className="text-base font-semibold text-ink">Orders by Status</h2>
            <p className="text-xs text-ink-muted">Live pipeline across all recorded orders</p>
            <div className="mt-4 space-y-2.5">
              {ordersByStatus.map((item) => {
                const pct = Math.round((item.count / totalOrderStatuses) * 100);
                return (
                  <div key={item.status} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-ink-secondary">
                        {ORDER_STATUS_LABELS[item.status]}
                      </span>
                      <span className="font-mono text-ink tabular-nums">
                        {item.count} ({metrics.totalOrders > 0 ? `${pct}%` : '0%'})
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-surface-muted">
                      <div
                        className={`h-full rounded-full ${ORDER_STATUS_BAR_COLORS[item.status]}`}
                        style={{ width: `${metrics.totalOrders > 0 ? pct : 0}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="border-t border-border pt-5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-ink">Inventory Health</h3>
              <button
                type="button"
                onClick={() => onNavigateSection('/admin/inventory')}
                className="text-xs font-medium text-accent hover:underline cursor-pointer"
              >
                Manage stock
              </button>
            </div>
            <div className="mt-3 flex h-2.5 w-full overflow-hidden rounded-full bg-surface-muted">
              <div
                className="bg-emerald-600"
                style={{ width: `${Math.round((inventoryBreakdown.inStock / totalInv) * 100)}%` }}
                title={`In Stock: ${inventoryBreakdown.inStock}`}
              />
              <div
                className="bg-amber-500"
                style={{ width: `${Math.round((inventoryBreakdown.lowStock / totalInv) * 100)}%` }}
                title={`Low Stock: ${inventoryBreakdown.lowStock}`}
              />
              <div
                className="bg-red-600"
                style={{ width: `${Math.round((inventoryBreakdown.outOfStock / totalInv) * 100)}%` }}
                title={`Out of Stock: ${inventoryBreakdown.outOfStock}`}
              />
            </div>
            <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-secondary tabular-nums">
              <span>In Stock: {inventoryBreakdown.inStock}</span>
              <span aria-hidden="true">·</span>
              <span>Low Stock: {inventoryBreakdown.lowStock}</span>
              <span aria-hidden="true">·</span>
              <span>Out of Stock: {inventoryBreakdown.outOfStock}</span>
            </div>
          </div>
        </Card>
      </div>

      {/* Category Distribution & Low Stock Alerts */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Card padding="md" className="lg:col-span-5">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-ink">Catalog by Category</h2>
              <p className="text-xs text-ink-muted">Products and total units on hand</p>
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onNavigateSection('/admin/categories')}
            >
              Categories
            </Button>
          </div>
          {categoryBreakdown.length === 0 ? (
            <p className="mt-4 text-sm text-ink-muted">No categories found in database.</p>
          ) : (
            <div className="mt-4 divide-y divide-border">
              {categoryBreakdown.map((cat) => (
                <div key={cat.name} className="flex items-center justify-between py-2.5 text-sm">
                  <span className="font-medium text-ink">{cat.name}</span>
                  <span className="font-mono text-xs text-ink-secondary tabular-nums">
                    {cat.productCount} {cat.productCount === 1 ? 'product' : 'products'} ·{' '}
                    {cat.stockTotal} units
                  </span>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card padding="md" className="lg:col-span-7">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-ink">Low & Out-of-Stock Watchlist</h2>
              <p className="text-xs text-ink-muted">Products with 5 or fewer units remaining</p>
            </div>
            <Button
              variant="outline"
              size="sm"
              rightIcon={<ArrowRight className="h-3.5 w-3.5" />}
              onClick={() => onNavigateSection('/admin/inventory')}
            >
              Update Stock
            </Button>
          </div>

          {data.lowStockProducts.length === 0 ? (
            <p className="mt-6 text-sm text-ink-secondary">
              All catalog products currently have healthy stock levels (&gt; 5 units).
            </p>
          ) : (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-border text-xs font-medium text-ink-muted">
                    <th className="py-2 pr-4">Product</th>
                    <th className="py-2 pr-4">SKU</th>
                    <th className="py-2 pr-4 text-right">Price</th>
                    <th className="py-2 text-right">Stock</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {data.lowStockProducts.map((p) => (
                    <tr key={p.id} className="hover:bg-canvas/60">
                      <td className="py-2.5 pr-4 font-medium text-ink">{p.name}</td>
                      <td className="py-2.5 pr-4 font-mono text-xs text-ink-muted">{p.sku}</td>
                      <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-ink">
                        {formatCurrencyCents(p.priceCents)}
                      </td>
                      <td className="py-2.5 text-right font-mono tabular-nums font-semibold">
                        <span className={p.stockQuantity === 0 ? 'text-danger' : 'text-warning'}>
                          {p.stockQuantity === 0 ? 'Out of Stock (0)' : `${p.stockQuantity} left`}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>

      {/* Recent Orders & Recent Customers */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Card padding="md" className="lg:col-span-7">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-ink">Recent Orders</h2>
              <p className="text-xs text-ink-muted">Latest customer checkouts</p>
            </div>
            <Button
              variant="outline"
              size="sm"
              rightIcon={<ArrowRight className="h-3.5 w-3.5" />}
              onClick={() => onNavigateSection('/admin/orders')}
            >
              All Orders
            </Button>
          </div>

          {data.recentOrders.length === 0 ? (
            <p className="mt-6 text-sm text-ink-secondary">No customer orders placed yet.</p>
          ) : (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-border text-xs font-medium text-ink-muted">
                    <th className="py-2 pr-4">Order</th>
                    <th className="py-2 pr-4">Customer</th>
                    <th className="py-2 pr-4">Status</th>
                    <th className="py-2 pr-4">Date</th>
                    <th className="py-2 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {data.recentOrders.map((order) => (
                    <tr key={order.id} className="hover:bg-canvas/60">
                      <td className="py-2.5 pr-4 font-mono text-xs font-semibold text-ink">
                        {order.orderNumber}
                      </td>
                      <td className="py-2.5 pr-4 text-ink-secondary">
                        <span className="block truncate max-w-[160px] text-ink font-medium">
                          {order.customerName}
                        </span>
                        <span className="block truncate max-w-[160px] text-xs text-ink-muted">
                          {order.customerEmail}
                        </span>
                      </td>
                      <td className="py-2.5 pr-4 text-xs capitalize text-ink-secondary">
                        {order.status} · {order.paymentStatus}
                      </td>
                      <td className="py-2.5 pr-4 text-xs text-ink-muted whitespace-nowrap">
                        {formatShortDate(order.placedAt)}
                      </td>
                      <td className="py-2.5 text-right font-mono tabular-nums font-medium text-ink">
                        {formatCurrencyCents(order.totalCents)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card padding="md" className="lg:col-span-5">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-ink">Recent Customers</h2>
              <p className="text-xs text-ink-muted">Newly registered accounts</p>
            </div>
            <Button
              variant="outline"
              size="sm"
              rightIcon={<ArrowRight className="h-3.5 w-3.5" />}
              onClick={() => onNavigateSection('/admin/customers')}
            >
              All Customers
            </Button>
          </div>

          {data.recentCustomers.length === 0 ? (
            <p className="mt-6 text-sm text-ink-secondary">No registered customers yet.</p>
          ) : (
            <div className="mt-4 divide-y divide-border">
              {data.recentCustomers.map((customer) => (
                <div key={customer.id} className="flex items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-ink">{customer.fullName}</p>
                    <p className="truncate text-xs text-ink-muted">{customer.email}</p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="font-mono text-xs font-medium text-ink tabular-nums">
                      {customer.orderCount} {customer.orderCount === 1 ? 'order' : 'orders'}
                    </p>
                    <p className="text-xs text-ink-muted">{formatShortDate(customer.createdAt)}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
