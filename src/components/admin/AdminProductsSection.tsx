import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Edit3,
  ImagePlus,
  Plus,
  Search,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import {
  createAdminProductRequest,
  deleteAdminProductRequest,
  fetchAdminCategories,
  fetchAdminProducts,
  updateAdminProductRequest,
} from '../../services/adminService';
import type {
  AdminCategoryRecord,
  AdminProductImageInput,
  AdminProductRecord,
} from '../../types/store';
import { calculateDiscountPercent, formatCurrencyCents, getStockStatusInfo } from '../../utils/format';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { Input, Select, Textarea } from '../ui/Input';
import { SafeImage } from '../ui/SafeImage';
import { EmptyState, ErrorState, LoadingState } from '../ui/StateFeedback';

const PAGE_SIZE = 10;

interface ProductFormState {
  name: string;
  slug: string;
  sku: string;
  categoryId: string;
  description: string;
  priceDollars: string;
  compareAtDollars: string;
  stockQuantity: string;
  isActive: boolean;
  images: AdminProductImageInput[];
}

function toSlug(val: string): string {
  return val
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function AdminProductsSection() {
  const [products, setProducts] = useState<AdminProductRecord[]>([]);
  const [categories, setCategories] = useState<AdminCategoryRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );

  // Filters & Pagination
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [stockFilter, setStockFilter] = useState<'all' | 'in-stock' | 'low-stock' | 'out-of-stock'>(
    'all',
  );
  const [page, setPage] = useState(1);

  // Modal Form State
  const [modalOpen, setModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<AdminProductRecord | null>(null);
  const [slugManuallyEdited, setSlugManuallyEdited] = useState(false);
  const [form, setForm] = useState<ProductFormState>({
    name: '',
    slug: '',
    sku: '',
    categoryId: '',
    description: '',
    priceDollars: '',
    compareAtDollars: '',
    stockQuantity: '0',
    isActive: true,
    images: [],
  });
  const [newImageUrl, setNewImageUrl] = useState('');
  const [newImageAlt, setNewImageAlt] = useState('');
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  // Confirm Dialogs
  const [deleteTarget, setDeleteTarget] = useState<AdminProductRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [prods, cats] = await Promise.all([fetchAdminProducts(), fetchAdminCategories()]);
      setProducts(prods);
      setCategories(cats);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load catalog products.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (categoryFilter !== 'all' && p.categoryId !== categoryFilter) return false;
      if (statusFilter === 'active' && !p.isActive) return false;
      if (statusFilter === 'inactive' && p.isActive) return false;
      if (stockFilter === 'in-stock' && p.stockQuantity <= 0) return false;
      if (stockFilter === 'low-stock' && (p.stockQuantity <= 0 || p.stockQuantity > 5)) {
        return false;
      }
      if (stockFilter === 'out-of-stock' && p.stockQuantity > 0) return false;

      if (q) {
        const hay = `${p.name} ${p.sku} ${p.slug} ${p.categoryName} ${p.description}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [products, search, categoryFilter, statusFilter, stockFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  useEffect(() => {
    setPage(1);
  }, [search, categoryFilter, statusFilter, stockFilter]);

  const openCreateModal = () => {
    setEditingProduct(null);
    setSlugManuallyEdited(false);
    setFormErrors({});
    setNewImageUrl('');
    setNewImageAlt('');
    setForm({
      name: '',
      slug: '',
      sku: '',
      categoryId: categories[0]?.id ?? '',
      description: '',
      priceDollars: '',
      compareAtDollars: '',
      stockQuantity: '10',
      isActive: true,
      images: [],
    });
    setModalOpen(true);
  };

  const openEditModal = (product: AdminProductRecord) => {
    setEditingProduct(product);
    setSlugManuallyEdited(true);
    setFormErrors({});
    setNewImageUrl('');
    setNewImageAlt('');
    setForm({
      name: product.name,
      slug: product.slug,
      sku: product.sku,
      categoryId: product.categoryId,
      description: product.description,
      priceDollars: (product.priceCents / 100).toFixed(2),
      compareAtDollars:
        product.compareAtPriceCents !== null ? (product.compareAtPriceCents / 100).toFixed(2) : '',
      stockQuantity: String(product.stockQuantity),
      isActive: product.isActive,
      images: product.images.map((img, i) => ({
        id: img.id,
        url: img.url,
        alt: img.alt,
        displayOrder: i,
      })),
    });
    setModalOpen(true);
  };

  const handleAddImage = () => {
    const cleanUrl = newImageUrl.trim();
    if (!cleanUrl) return;
    const isValid =
      (cleanUrl.startsWith('/') && !cleanUrl.startsWith('//')) ||
      /^https?:\/\/.+/i.test(cleanUrl);
    if (!isValid) {
      setFormErrors((prev) => ({
        ...prev,
        images: 'Image URL must start with https://, http://, or /.',
      }));
      return;
    }
    setFormErrors((prev) => {
      const next = { ...prev };
      delete next.images;
      return next;
    });
    setForm((prev) => ({
      ...prev,
      images: [
        ...prev.images,
        {
          url: cleanUrl,
          alt: newImageAlt.trim() || prev.name || 'Product image',
          displayOrder: prev.images.length,
        },
      ],
    }));
    setNewImageUrl('');
    setNewImageAlt('');
  };

  const handleRemoveImage = (index: number) => {
    setForm((prev) => ({
      ...prev,
      images: prev.images
        .filter((_, idx) => idx !== index)
        .map((img, idx) => ({ ...img, displayOrder: idx })),
    }));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;

    const errors: Record<string, string> = {};
    const cleanName = form.name.trim();
    const cleanSlug = toSlug(form.slug || form.name);
    const cleanSku = form.sku.trim().toUpperCase();
    const priceNum = Number(form.priceDollars);
    const compareNum = form.compareAtDollars.trim() ? Number(form.compareAtDollars) : null;
    const stockNum = Number(form.stockQuantity);

    if (cleanName.length < 2) errors.name = 'Product name must be at least 2 characters.';
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(cleanSlug)) {
      errors.slug = 'Slug must use lowercase letters, numbers, and hyphens only.';
    }
    if (cleanSku.length < 2) errors.sku = 'SKU is required.';
    if (!form.categoryId) errors.categoryId = 'Select a category.';
    if (!Number.isFinite(priceNum) || priceNum < 0) errors.priceDollars = 'Enter a valid price >= 0.';
    if (compareNum !== null && (!Number.isFinite(compareNum) || compareNum < priceNum)) {
      errors.compareAtDollars = 'Compare-at price must be >= selling price.';
    }
    if (!Number.isInteger(stockNum) || stockNum < 0) {
      errors.stockQuantity = 'Stock must be a whole number >= 0.';
    }

    setFormErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setSaving(true);
    setFeedback(null);
    try {
      const payload = {
        name: cleanName,
        slug: cleanSlug,
        sku: cleanSku,
        categoryId: form.categoryId,
        description: form.description.trim(),
        priceCents: Math.round(priceNum * 100),
        compareAtPriceCents: compareNum !== null ? Math.round(compareNum * 100) : null,
        stockQuantity: stockNum,
        isActive: form.isActive,
        images: form.images,
      };

      if (editingProduct) {
        const updated = await updateAdminProductRequest(editingProduct.id, payload);
        setProducts((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
        setFeedback({ type: 'success', text: `Updated "${updated.name}".` });
      } else {
        const created = await createAdminProductRequest(payload);
        setProducts((prev) => [created, ...prev]);
        setFeedback({ type: 'success', text: `Created "${created.name}".` });
      }
      setModalOpen(false);
    } catch (err) {
      setFormErrors({
        submit: err instanceof Error ? err.message : 'Unable to save product.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (product: AdminProductRecord) => {
    setFeedback(null);
    try {
      const updated = await updateAdminProductRequest(product.id, {
        isActive: !product.isActive,
      });
      setProducts((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      setFeedback({
        type: 'success',
        text: `"${updated.name}" is now ${updated.isActive ? 'active on the storefront' : 'deactivated'}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to update product status.',
      });
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    setFeedback(null);
    try {
      await deleteAdminProductRequest(deleteTarget.id);
      setProducts((prev) => prev.filter((p) => p.id !== deleteTarget.id));
      setFeedback({ type: 'success', text: `Deleted "${deleteTarget.name}".` });
      setDeleteTarget(null);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to delete product.',
      });
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  if (loading && products.length === 0) {
    return <LoadingState label="Loading catalog products" />;
  }

  if (error && products.length === 0) {
    return <ErrorState title="Unable to load products" description={error} onRetry={loadData} />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold text-ink">Product Catalog</h2>
          <p className="text-sm text-ink-secondary">
            Manage pricing, discounts, stock, categories, images, and storefront visibility.
          </p>
        </div>
        <Button
          variant="primary"
          size="md"
          leftIcon={<Plus className="h-4 w-4" />}
          onClick={openCreateModal}
          disabled={categories.length === 0}
        >
          Add Product
        </Button>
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

      {/* Search & Filters Bar */}
      <Card padding="sm">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
          <div className="relative md:col-span-5">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, SKU, or description..."
              aria-label="Search products"
              className="min-h-[44px] w-full rounded-lg border border-border-strong bg-surface pl-10 pr-3.5 text-sm text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none"
            />
          </div>

          <div className="md:col-span-3">
            <select
              aria-label="Filter by category"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="min-h-[44px] w-full rounded-lg border border-border-strong bg-surface px-3 text-sm text-ink focus:border-accent focus:outline-none"
            >
              <option value="all">All Categories</option>
              {categories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <select
              aria-label="Filter by storefront status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
              className="min-h-[44px] w-full rounded-lg border border-border-strong bg-surface px-3 text-sm text-ink focus:border-accent focus:outline-none"
            >
              <option value="all">All Status</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
          </div>

          <div className="md:col-span-2">
            <select
              aria-label="Filter by stock availability"
              value={stockFilter}
              onChange={(e) => setStockFilter(e.target.value as typeof stockFilter)}
              className="min-h-[44px] w-full rounded-lg border border-border-strong bg-surface px-3 text-sm text-ink focus:border-accent focus:outline-none"
            >
              <option value="all">All Stock</option>
              <option value="in-stock">In Stock</option>
              <option value="low-stock">Low Stock</option>
              <option value="out-of-stock">Out of Stock</option>
            </select>
          </div>
        </div>
      </Card>

      {filtered.length === 0 ? (
        <EmptyState
          title="No matching products"
          description="Try clearing a filter or create a new product to list it in the SactechMart catalog."
          action={
            <Button variant="primary" size="sm" onClick={openCreateModal}>
              Add Product
            </Button>
          }
        />
      ) : (
        <Card padding="none">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-border bg-surface-muted/50 text-xs font-medium text-ink-muted">
                  <th className="py-3 pl-5 pr-4">Product</th>
                  <th className="py-3 pr-4">Category</th>
                  <th className="py-3 pr-4 text-right">Price</th>
                  <th className="py-3 pr-4 text-right">Stock</th>
                  <th className="py-3 pr-4">Reviews</th>
                  <th className="py-3 pr-4">Status</th>
                  <th className="py-3 pl-2 pr-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {pageItems.map((product) => {
                  const discount = calculateDiscountPercent(
                    product.priceCents,
                    product.compareAtPriceCents,
                  );
                  const stockInfo = getStockStatusInfo(product.stockQuantity);
                  return (
                    <tr key={product.id} className="hover:bg-canvas/60">
                      <td className="py-3 pl-5 pr-4">
                        <div className="flex items-center gap-3">
                          <div className="h-11 w-11 shrink-0 overflow-hidden rounded-lg border border-border bg-surface-muted">
                            <SafeImage
                              src={product.images[0]?.url}
                              alt={product.name}
                              className="h-full w-full object-cover"
                            />
                          </div>
                          <div className="min-w-0">
                            <p className="truncate max-w-[240px] font-medium text-ink">
                              {product.name}
                            </p>
                            <p className="font-mono text-xs text-ink-muted">{product.sku}</p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 pr-4 text-ink-secondary">{product.categoryName}</td>
                      <td className="py-3 pr-4 text-right font-mono tabular-nums">
                        <span className="font-medium text-ink">
                          {formatCurrencyCents(product.priceCents)}
                        </span>
                        {discount > 0 && product.compareAtPriceCents && (
                          <span className="block text-xs text-ink-muted line-through">
                            {formatCurrencyCents(product.compareAtPriceCents)} (-{discount}%)
                          </span>
                        )}
                      </td>
                      <td className="py-3 pr-4 text-right font-mono tabular-nums">
                        <span
                          className={`text-xs font-semibold ${
                            stockInfo.tone === 'danger'
                              ? 'text-danger'
                              : stockInfo.tone === 'warning'
                                ? 'text-warning'
                                : 'text-success'
                          }`}
                        >
                          {product.stockQuantity} ({stockInfo.label})
                        </span>
                      </td>
                      <td className="py-3 pr-4 text-xs text-ink-secondary tabular-nums">
                        <span className="inline-flex items-center gap-1">
                          <Star className="h-3.5 w-3.5 text-amber-500" aria-hidden="true" />
                          {product.ratingAverage.toFixed(1)} ({product.reviewCount})
                        </span>
                      </td>
                      <td className="py-3 pr-4 text-xs font-medium">
                        <span className={product.isActive ? 'text-success' : 'text-ink-muted'}>
                          {product.isActive ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      <td className="py-3 pl-2 pr-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <Button
                            variant="outline"
                            size="sm"
                            leftIcon={<Edit3 className="h-3.5 w-3.5" />}
                            onClick={() => openEditModal(product)}
                          >
                            Edit
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => void handleToggleActive(product)}
                          >
                            {product.isActive ? 'Deactivate' : 'Activate'}
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-label={`Delete ${product.name}`}
                            onClick={() => setDeleteTarget(product)}
                            className="text-danger hover:bg-danger-soft hover:text-danger"
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </Button>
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
                {Math.min(safePage * PAGE_SIZE, filtered.length)} of {filtered.length} products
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

      {/* Create / Edit Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="product-modal-title"
        >
          <div
            className="fixed inset-0 bg-slate-900/50 backdrop-blur-[2px]"
            onClick={() => {
              if (!saving) setModalOpen(false);
            }}
            aria-hidden="true"
          />
          <div className="relative z-10 max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-border bg-surface p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-border pb-4">
              <h3 id="product-modal-title" className="text-lg font-semibold text-ink">
                {editingProduct ? `Edit Product: ${editingProduct.name}` : 'Create New Product'}
              </h3>
              <button
                type="button"
                onClick={() => !saving && setModalOpen(false)}
                aria-label="Close product form"
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-ink-muted hover:bg-surface-muted hover:text-ink cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {formErrors.submit && (
              <div
                role="alert"
                className="mt-4 flex items-start gap-2 rounded-lg border border-danger/30 bg-danger-soft p-3 text-xs text-ink"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-danger" aria-hidden="true" />
                <span>{formErrors.submit}</span>
              </div>
            )}

            <form onSubmit={handleSave} noValidate className="mt-5 space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Input
                  label="Product Name"
                  value={form.name}
                  onChange={(e) => {
                    const nextName = e.target.value;
                    setForm((prev) => ({
                      ...prev,
                      name: nextName,
                      slug: slugManuallyEdited ? prev.slug : toSlug(nextName),
                    }));
                  }}
                  error={formErrors.name}
                  required
                />
                <Input
                  label="URL Slug"
                  value={form.slug}
                  onChange={(e) => {
                    setSlugManuallyEdited(true);
                    setForm((prev) => ({ ...prev, slug: e.target.value }));
                  }}
                  error={formErrors.slug}
                  helperText="Lowercase letters, numbers, and hyphens"
                  required
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Input
                  label="SKU"
                  value={form.sku}
                  onChange={(e) => setForm((prev) => ({ ...prev, sku: e.target.value }))}
                  error={formErrors.sku}
                  placeholder="STM-AUD-01"
                  required
                />
                <Select
                  label="Category"
                  value={form.categoryId}
                  onChange={(e) => setForm((prev) => ({ ...prev, categoryId: e.target.value }))}
                  error={formErrors.categoryId}
                  required
                >
                  <option value="">Select category...</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} {c.isActive ? '' : '(Inactive)'}
                    </option>
                  ))}
                </Select>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <Input
                  label="Selling Price (USD)"
                  type="number"
                  step="0.01"
                  min="0"
                  value={form.priceDollars}
                  onChange={(e) => setForm((prev) => ({ ...prev, priceDollars: e.target.value }))}
                  error={formErrors.priceDollars}
                  required
                />
                <Input
                  label="Compare-At Price (Optional)"
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder="e.g. 329.00"
                  value={form.compareAtDollars}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, compareAtDollars: e.target.value }))
                  }
                  error={formErrors.compareAtDollars}
                />
                <Input
                  label="Stock Quantity"
                  type="number"
                  step="1"
                  min="0"
                  value={form.stockQuantity}
                  onChange={(e) => setForm((prev) => ({ ...prev, stockQuantity: e.target.value }))}
                  error={formErrors.stockQuantity}
                  required
                />
              </div>

              <Textarea
                label="Description"
                rows={3}
                value={form.description}
                onChange={(e) => setForm((prev) => ({ ...prev, description: e.target.value }))}
                placeholder="Describe acoustic materials, specs, and compatibility..."
              />

              {/* Images Editor */}
              <div className="space-y-2 rounded-lg border border-border bg-canvas p-4">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium text-ink">Product Images</span>
                  <span className="text-xs text-ink-muted">{form.images.length} attached</span>
                </div>

                {form.images.length > 0 && (
                  <div className="space-y-2">
                    {form.images.map((img, idx) => (
                      <div
                        key={`${img.url}-${idx}`}
                        className="flex items-center gap-3 rounded-lg border border-border bg-surface p-2"
                      >
                        <div className="h-10 w-10 shrink-0 overflow-hidden rounded bg-surface-muted">
                          <SafeImage
                            src={img.url}
                            alt={img.alt}
                            className="h-full w-full object-cover"
                          />
                        </div>
                        <div className="min-w-0 flex-1 text-xs">
                          <p className="truncate font-mono text-ink">{img.url}</p>
                          <p className="truncate text-ink-muted">{img.alt}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemoveImage(idx)}
                          aria-label="Remove image"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-danger hover:bg-danger-soft cursor-pointer"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-12 pt-1">
                  <div className="sm:col-span-6">
                    <input
                      type="text"
                      value={newImageUrl}
                      onChange={(e) => setNewImageUrl(e.target.value)}
                      placeholder="https://... or /assets/..."
                      aria-label="New image URL"
                      className="min-h-[40px] w-full rounded-lg border border-border-strong bg-surface px-3 text-xs text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none"
                    />
                  </div>
                  <div className="sm:col-span-4">
                    <input
                      type="text"
                      value={newImageAlt}
                      onChange={(e) => setNewImageAlt(e.target.value)}
                      placeholder="Alt text (optional)"
                      aria-label="New image alt text"
                      className="min-h-[40px] w-full rounded-lg border border-border-strong bg-surface px-3 text-xs text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      fullWidth
                      leftIcon={<ImagePlus className="h-3.5 w-3.5" />}
                      onClick={handleAddImage}
                    >
                      Add
                    </Button>
                  </div>
                </div>
                {formErrors.images && (
                  <p className="text-xs text-danger">{formErrors.images}</p>
                )}
              </div>

              <label className="flex items-center gap-2.5 text-sm font-medium text-ink cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.isActive}
                  onChange={(e) => setForm((prev) => ({ ...prev, isActive: e.target.checked }))}
                  className="h-4 w-4 rounded border-border-strong text-accent focus:ring-accent"
                />
                <span>Visible & Active on Customer Storefront</span>
              </label>

              <div className="flex flex-col-reverse gap-2 border-t border-border pt-4 sm:flex-row sm:justify-end">
                <Button
                  variant="outline"
                  size="md"
                  onClick={() => setModalOpen(false)}
                  disabled={saving}
                >
                  Cancel
                </Button>
                <Button type="submit" variant="primary" size="md" loading={saving} disabled={saving}>
                  {editingProduct ? 'Save Product Changes' : 'Create Product'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete product?"
        description={`Are you sure you want to permanently delete "${deleteTarget?.name ?? ''}"?`}
        impactNote="If this product has already been purchased in past orders, deletion will be safely blocked to preserve historical receipts—you can deactivate it instead."
        confirmLabel="Delete Product"
        loading={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
