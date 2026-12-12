import { useEffect, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, Minus, Plus, Search, X } from 'lucide-react';
import {
  fetchAdminProducts,
  updateAdminInventoryRequest,
} from '../../services/adminService';
import type { AdminProductRecord } from '../../types/store';
import { getStockStatusInfo } from '../../utils/format';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { EmptyState, ErrorState, LoadingState } from '../ui/StateFeedback';

export function AdminInventorySection() {
  const [products, setProducts] = useState<AdminProductRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [stockFilter, setStockFilter] = useState<'all' | 'in-stock' | 'low-stock' | 'out-of-stock'>(
    'all',
  );
  const [draftStock, setDraftStock] = useState<Record<string, string>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );

  const loadProducts = async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await fetchAdminProducts();
      setProducts(list);
      const drafts: Record<string, string> = {};
      for (const p of list) {
        drafts[p.id] = String(p.stockQuantity);
      }
      setDraftStock(drafts);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load inventory.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadProducts();
  }, []);

  const summary = useMemo(() => {
    let inStock = 0;
    let lowStock = 0;
    let outOfStock = 0;
    for (const p of products) {
      if (p.stockQuantity === 0) outOfStock += 1;
      else if (p.stockQuantity <= 5) lowStock += 1;
      else inStock += 1;
    }
    return { inStock, lowStock, outOfStock };
  }, [products]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (stockFilter === 'in-stock' && p.stockQuantity <= 5) return false;
      if (stockFilter === 'low-stock' && (p.stockQuantity <= 0 || p.stockQuantity > 5)) {
        return false;
      }
      if (stockFilter === 'out-of-stock' && p.stockQuantity > 0) return false;

      if (q) {
        const hay = `${p.name} ${p.sku} ${p.categoryName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [products, search, stockFilter]);

  const handleSaveStock = async (product: AdminProductRecord, nextQtyRaw: string | number) => {
    const parsed = Number(nextQtyRaw);
    if (!Number.isInteger(parsed) || parsed < 0) {
      setFeedback({
        type: 'error',
        text: `Invalid stock quantity for "${product.name}". Stock must be a whole number of 0 or greater.`,
      });
      return;
    }

    setSavingId(product.id);
    setFeedback(null);
    try {
      const updated = await updateAdminInventoryRequest(product.id, parsed);
      setProducts((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      setDraftStock((prev) => ({ ...prev, [updated.id]: String(updated.stockQuantity) }));
      setFeedback({
        type: 'success',
        text: `Updated "${updated.name}" stock to ${updated.stockQuantity} units.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to update stock level.',
      });
    } finally {
      setSavingId(null);
    }
  };

  if (loading && products.length === 0) {
    return <LoadingState label="Loading inventory levels" />;
  }

  if (error && products.length === 0) {
    return <ErrorState title="Unable to load inventory" description={error} onRetry={loadProducts} />;
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold text-ink">Inventory Control</h2>
        <p className="text-sm text-ink-secondary">
          Monitor stock health across all SKUs and adjust quantities without allowing negative stock.
        </p>
      </div>

      {/* Stock Health Filter Summary */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card padding="md">
          <p className="text-xs font-medium text-ink-muted">Healthy Stock (&gt; 5 units)</p>
          <p className="mt-1.5 font-[family-name:var(--font-display)] text-2xl font-bold text-success tabular-nums">
            {summary.inStock}
          </p>
        </Card>
        <Card padding="md">
          <p className="text-xs font-medium text-ink-muted">Low Stock (1–5 units)</p>
          <p className="mt-1.5 font-[family-name:var(--font-display)] text-2xl font-bold text-warning tabular-nums">
            {summary.lowStock}
          </p>
        </Card>
        <Card padding="md">
          <p className="text-xs font-medium text-ink-muted">Out of Stock (0 units)</p>
          <p className="mt-1.5 font-[family-name:var(--font-display)] text-2xl font-bold text-danger tabular-nums">
            {summary.outOfStock}
          </p>
        </Card>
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
              placeholder="Search by product name or SKU..."
              aria-label="Search inventory"
              className="min-h-[44px] w-full rounded-lg border border-border-strong bg-surface pl-10 pr-3.5 text-sm text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-surface-muted p-1">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'in-stock', label: 'Healthy' },
                { id: 'low-stock', label: 'Low Stock' },
                { id: 'out-of-stock', label: 'Out of Stock' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStockFilter(tab.id)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  stockFilter === tab.id
                    ? 'bg-surface text-ink shadow-xs'
                    : 'text-ink-secondary hover:text-ink'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </Card>

      {filtered.length === 0 ? (
        <EmptyState
          title="No matching inventory items"
          description="Adjust your search query or stock filter to view products."
        />
      ) : (
        <Card padding="none">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-border bg-surface-muted/50 text-xs font-medium text-ink-muted">
                  <th className="py-3 pl-5 pr-4">Product</th>
                  <th className="py-3 pr-4">SKU</th>
                  <th className="py-3 pr-4">Catalog Status</th>
                  <th className="py-3 pr-4">Stock Level</th>
                  <th className="py-3 pl-2 pr-5 text-right">Quick Adjust</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filtered.map((product) => {
                  const statusInfo = getStockStatusInfo(product.stockQuantity);
                  const currentDraft = draftStock[product.id] ?? String(product.stockQuantity);
                  const isBusy = savingId === product.id;
                  const draftNum = Number(currentDraft);
                  const isChanged = Number.isInteger(draftNum) && draftNum !== product.stockQuantity;

                  return (
                    <tr key={product.id} className="hover:bg-canvas/60">
                      <td className="py-3 pl-5 pr-4 font-medium text-ink">{product.name}</td>
                      <td className="py-3 pr-4 font-mono text-xs text-ink-muted">{product.sku}</td>
                      <td className="py-3 pr-4 text-xs">
                        <span className={product.isActive ? 'text-success' : 'text-ink-muted'}>
                          {product.isActive ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      <td className="py-3 pr-4 text-xs font-semibold tabular-nums">
                        <span
                          className={
                            statusInfo.tone === 'danger'
                              ? 'text-danger'
                              : statusInfo.tone === 'warning'
                                ? 'text-warning'
                                : 'text-success'
                          }
                        >
                          {statusInfo.label} · {product.stockQuantity} units
                        </span>
                      </td>
                      <td className="py-3 pl-2 pr-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isBusy || product.stockQuantity <= 0}
                            onClick={() =>
                              void handleSaveStock(product, Math.max(0, product.stockQuantity - 1))
                            }
                            aria-label={`Decrease stock for ${product.name}`}
                            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-border-strong bg-surface text-ink hover:bg-surface-muted disabled:opacity-40 cursor-pointer"
                          >
                            <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>

                          <input
                            type="number"
                            min={0}
                            step={1}
                            value={currentDraft}
                            onChange={(e) =>
                              setDraftStock((prev) => ({
                                ...prev,
                                [product.id]: e.target.value,
                              }))
                            }
                            aria-label={`Stock quantity for ${product.name}`}
                            className="h-9 w-20 rounded-lg border border-border-strong bg-surface px-2.5 text-center font-mono text-sm text-ink tabular-nums focus:border-accent focus:outline-none"
                          />

                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              void handleSaveStock(product, product.stockQuantity + 1)
                            }
                            aria-label={`Increase stock for ${product.name}`}
                            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-border-strong bg-surface text-ink hover:bg-surface-muted disabled:opacity-40 cursor-pointer"
                          >
                            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>

                          <Button
                            variant={isChanged ? 'primary' : 'outline'}
                            size="sm"
                            loading={isBusy}
                            disabled={isBusy || !isChanged}
                            onClick={() => void handleSaveStock(product, currentDraft)}
                          >
                            Save
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
