import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Edit3, Plus, Trash2, X } from 'lucide-react';
import {
  createAdminCategoryRequest,
  deleteAdminCategoryRequest,
  fetchAdminCategories,
  updateAdminCategoryRequest,
} from '../../services/adminService';
import type { AdminCategoryRecord } from '../../types/store';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { Input, Textarea } from '../ui/Input';
import { EmptyState, ErrorState, LoadingState } from '../ui/StateFeedback';

function toSlug(val: string): string {
  return val
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function AdminCategoriesSection() {
  const [categories, setCategories] = useState<AdminCategoryRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<AdminCategoryRecord | null>(null);
  const [slugManual, setSlugManual] = useState(false);
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [description, setDescription] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<AdminCategoryRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadCategories = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchAdminCategories();
      setCategories(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load categories.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadCategories();
  }, []);

  const openCreate = () => {
    setEditing(null);
    setSlugManual(false);
    setName('');
    setSlug('');
    setDescription('');
    setImageUrl('');
    setIsActive(true);
    setFormErrors({});
    setModalOpen(true);
  };

  const openEdit = (cat: AdminCategoryRecord) => {
    setEditing(cat);
    setSlugManual(true);
    setName(cat.name);
    setSlug(cat.slug);
    setDescription(cat.description);
    setImageUrl(cat.imageUrl ?? '');
    setIsActive(cat.isActive);
    setFormErrors({});
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;

    const errors: Record<string, string> = {};
    const cleanName = name.trim();
    const cleanSlug = toSlug(slug || name);
    if (cleanName.length < 2) errors.name = 'Category name must be at least 2 characters.';
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(cleanSlug)) {
      errors.slug = 'Slug must use lowercase letters, numbers, and hyphens.';
    }
    const cleanImage = imageUrl.trim();
    if (
      cleanImage &&
      !(cleanImage.startsWith('/') && !cleanImage.startsWith('//')) &&
      !/^https?:\/\/.+/i.test(cleanImage)
    ) {
      errors.imageUrl = 'Image URL must use https://, http://, or /.';
    }

    setFormErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setSaving(true);
    setFeedback(null);
    try {
      if (editing) {
        const updated = await updateAdminCategoryRequest(editing.id, {
          name: cleanName,
          slug: cleanSlug,
          description: description.trim(),
          imageUrl: cleanImage || null,
          isActive,
        });
        setCategories((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
        setFeedback({ type: 'success', text: `Updated category "${updated.name}".` });
      } else {
        const created = await createAdminCategoryRequest({
          name: cleanName,
          slug: cleanSlug,
          description: description.trim(),
          imageUrl: cleanImage || null,
          isActive,
        });
        setCategories((prev) => [...prev, created]);
        setFeedback({ type: 'success', text: `Created category "${created.name}".` });
      }
      setModalOpen(false);
    } catch (err) {
      setFormErrors({
        submit: err instanceof Error ? err.message : 'Unable to save category.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (cat: AdminCategoryRecord) => {
    setFeedback(null);
    try {
      const updated = await updateAdminCategoryRequest(cat.id, { isActive: !cat.isActive });
      setCategories((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      setFeedback({
        type: 'success',
        text: `Category "${updated.name}" is now ${updated.isActive ? 'active' : 'inactive'}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to update category status.',
      });
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    setFeedback(null);
    try {
      await deleteAdminCategoryRequest(deleteTarget.id);
      setCategories((prev) => prev.filter((c) => c.id !== deleteTarget.id));
      setFeedback({ type: 'success', text: `Deleted category "${deleteTarget.name}".` });
      setDeleteTarget(null);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to delete category.',
      });
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  if (loading && categories.length === 0) {
    return <LoadingState label="Loading categories" />;
  }

  if (error && categories.length === 0) {
    return <ErrorState title="Unable to load categories" description={error} onRetry={loadCategories} />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold text-ink">Category Management</h2>
          <p className="text-sm text-ink-secondary">
            Organize catalog sections, manage storefront visibility, and safeguard product links.
          </p>
        </div>
        <Button
          variant="primary"
          size="md"
          leftIcon={<Plus className="h-4 w-4" />}
          onClick={openCreate}
        >
          Add Category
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

      {categories.length === 0 ? (
        <EmptyState
          title="No categories yet"
          description="Create your first category before adding hardware products."
          action={
            <Button variant="primary" size="sm" onClick={openCreate}>
              Add Category
            </Button>
          }
        />
      ) : (
        <Card padding="none">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-border bg-surface-muted/50 text-xs font-medium text-ink-muted">
                  <th className="py-3 pl-5 pr-4">Category</th>
                  <th className="py-3 pr-4">Slug</th>
                  <th className="py-3 pr-4">Description</th>
                  <th className="py-3 pr-4 text-right">Products</th>
                  <th className="py-3 pr-4">Status</th>
                  <th className="py-3 pl-2 pr-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {categories.map((cat) => (
                  <tr key={cat.id} className="hover:bg-canvas/60">
                    <td className="py-3 pl-5 pr-4 font-medium text-ink">{cat.name}</td>
                    <td className="py-3 pr-4 font-mono text-xs text-ink-muted">{cat.slug}</td>
                    <td className="py-3 pr-4 text-ink-secondary">
                      <span className="block max-w-xs truncate">{cat.description || '—'}</span>
                    </td>
                    <td className="py-3 pr-4 text-right font-mono tabular-nums text-ink">
                      {cat.productCount}
                    </td>
                    <td className="py-3 pr-4 text-xs font-medium">
                      <span className={cat.isActive ? 'text-success' : 'text-ink-muted'}>
                        {cat.isActive ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    <td className="py-3 pl-2 pr-5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <Button
                          variant="outline"
                          size="sm"
                          leftIcon={<Edit3 className="h-3.5 w-3.5" />}
                          onClick={() => openEdit(cat)}
                        >
                          Edit
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => void handleToggleActive(cat)}
                        >
                          {cat.isActive ? 'Deactivate' : 'Activate'}
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label={`Delete ${cat.name}`}
                          onClick={() => setDeleteTarget(cat)}
                          className="text-danger hover:bg-danger-soft hover:text-danger"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="category-modal-title"
        >
          <div
            className="fixed inset-0 bg-slate-900/50 backdrop-blur-[2px]"
            onClick={() => !saving && setModalOpen(false)}
            aria-hidden="true"
          />
          <div className="relative z-10 w-full max-w-lg rounded-xl border border-border bg-surface p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-border pb-4">
              <h3 id="category-modal-title" className="text-lg font-semibold text-ink">
                {editing ? `Edit Category: ${editing.name}` : 'Create Category'}
              </h3>
              <button
                type="button"
                onClick={() => !saving && setModalOpen(false)}
                aria-label="Close category dialog"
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
              <Input
                label="Category Name"
                value={name}
                onChange={(e) => {
                  const val = e.target.value;
                  setName(val);
                  if (!slugManual) setSlug(toSlug(val));
                }}
                error={formErrors.name}
                required
              />
              <Input
                label="Slug"
                value={slug}
                onChange={(e) => {
                  setSlugManual(true);
                  setSlug(e.target.value);
                }}
                error={formErrors.slug}
                required
              />
              <Textarea
                label="Description"
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
              <Input
                label="Image URL (Optional)"
                value={imageUrl}
                onChange={(e) => setImageUrl(e.target.value)}
                error={formErrors.imageUrl}
                placeholder="https://... or /assets/..."
              />

              <label className="flex items-center gap-2.5 text-sm font-medium text-ink cursor-pointer">
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                  className="h-4 w-4 rounded border-border-strong text-accent focus:ring-accent"
                />
                <span>Active on Customer Storefront</span>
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
                  {editing ? 'Save Category' : 'Create Category'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete category?"
        description={`Are you sure you want to delete "${deleteTarget?.name ?? ''}"?`}
        impactNote={
          deleteTarget && deleteTarget.productCount > 0
            ? `This category currently contains ${deleteTarget.productCount} product(s). Deletion is blocked while products remain assigned—reassign them or deactivate the category instead.`
            : 'This permanently removes the empty category from SactechMart.'
        }
        confirmLabel="Delete Category"
        loading={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
