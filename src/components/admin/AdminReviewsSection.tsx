import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  Search,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import {
  deleteAdminReviewRequest,
  fetchAdminReviews,
  updateAdminReviewVisibilityRequest,
} from '../../services/adminService';
import type { AdminReviewRecord } from '../../types/store';
import { formatShortDate } from '../../utils/format';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { EmptyState, ErrorState, LoadingState } from '../ui/StateFeedback';

const PAGE_SIZE = 10;

export function AdminReviewsSection() {
  const [reviews, setReviews] = useState<AdminReviewRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );

  const [search, setSearch] = useState('');
  const [ratingFilter, setRatingFilter] = useState<'all' | '5' | '4' | '3' | '2' | '1'>('all');
  const [visibilityFilter, setVisibilityFilter] = useState<'all' | 'visible' | 'hidden'>('all');
  const [page, setPage] = useState(1);

  const [busyId, setBusyId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AdminReviewRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadReviews = async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await fetchAdminReviews();
      setReviews(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load product reviews.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadReviews();
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return reviews.filter((r) => {
      if (ratingFilter !== 'all' && r.rating !== Number(ratingFilter)) return false;
      if (visibilityFilter === 'visible' && r.isHidden) return false;
      if (visibilityFilter === 'hidden' && !r.isHidden) return false;
      if (q) {
        const hay =
          `${r.productName} ${r.reviewerName} ${r.reviewerEmail ?? ''} ${r.comment}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [reviews, search, ratingFilter, visibilityFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  useEffect(() => {
    setPage(1);
  }, [search, ratingFilter, visibilityFilter]);

  const handleToggleVisibility = async (review: AdminReviewRecord) => {
    setBusyId(review.id);
    setFeedback(null);
    try {
      const updated = await updateAdminReviewVisibilityRequest(review.id, !review.isHidden);
      setReviews((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
      setFeedback({
        type: 'success',
        text: updated.isHidden
          ? `Review on "${updated.productName}" has been hidden from the public storefront.`
          : `Review on "${updated.productName}" is now visible on the storefront.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to update review visibility.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    setFeedback(null);
    try {
      await deleteAdminReviewRequest(deleteTarget.id);
      setReviews((prev) => prev.filter((r) => r.id !== deleteTarget.id));
      setFeedback({
        type: 'success',
        text: `Permanently deleted review by ${deleteTarget.reviewerName}.`,
      });
      setDeleteTarget(null);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to delete review.',
      });
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  if (loading && reviews.length === 0) {
    return <LoadingState label="Loading product reviews" />;
  }

  if (error && reviews.length === 0) {
    return <ErrorState title="Unable to load reviews" description={error} onRetry={loadReviews} />;
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold text-ink">Review Moderation</h2>
        <p className="text-sm text-ink-secondary">
          Audit verified customer reviews, hide inappropriate feedback from public product pages, or
          remove abusive entries.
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
              placeholder="Search product, reviewer, or review text..."
              aria-label="Search reviews"
              className="min-h-[44px] w-full rounded-lg border border-border-strong bg-surface pl-10 pr-3.5 text-sm text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none"
            />
          </div>

          <div className="md:col-span-3">
            <select
              aria-label="Filter by star rating"
              value={ratingFilter}
              onChange={(e) => setRatingFilter(e.target.value as typeof ratingFilter)}
              className="min-h-[44px] w-full rounded-lg border border-border-strong bg-surface px-3 text-sm text-ink focus:border-accent focus:outline-none"
            >
              <option value="all">All Ratings</option>
              <option value="5">5 Stars</option>
              <option value="4">4 Stars</option>
              <option value="3">3 Stars</option>
              <option value="2">2 Stars</option>
              <option value="1">1 Star</option>
            </select>
          </div>

          <div className="md:col-span-3">
            <select
              aria-label="Filter by visibility status"
              value={visibilityFilter}
              onChange={(e) => setVisibilityFilter(e.target.value as typeof visibilityFilter)}
              className="min-h-[44px] w-full rounded-lg border border-border-strong bg-surface px-3 text-sm text-ink focus:border-accent focus:outline-none"
            >
              <option value="all">All Visibility</option>
              <option value="visible">Publicly Visible</option>
              <option value="hidden">Hidden / Moderated</option>
            </select>
          </div>
        </div>
      </Card>

      {filtered.length === 0 ? (
        <EmptyState
          title="No reviews found"
          description="Submitted customer product reviews will appear here for moderation."
        />
      ) : (
        <div className="space-y-4">
          {pageItems.map((review) => {
            const isBusy = busyId === review.id;
            return (
              <Card key={review.id} padding="md">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-ink-muted">
                      <span className="font-semibold text-ink">{review.productName}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {review.reviewerName}
                        {review.reviewerEmail ? ` (${review.reviewerEmail})` : ''}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{formatShortDate(review.createdAt)}</span>
                      {review.verifiedPurchase && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-medium text-success">Verified Purchase</span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span className={review.isHidden ? 'font-semibold text-warning' : 'text-ink-muted'}>
                        {review.isHidden ? 'Hidden from Public' : 'Publicly Visible'}
                      </span>
                    </div>

                    <div className="flex items-center gap-1" aria-label={`${review.rating} out of 5 stars`}>
                      {[1, 2, 3, 4, 5].map((n) => (
                        <Star
                          key={n}
                          className={`h-4 w-4 ${
                            n <= review.rating ? 'fill-amber-400 text-amber-400' : 'text-slate-300'
                          }`}
                          aria-hidden="true"
                        />
                      ))}
                      <span className="ml-1.5 font-mono text-xs font-medium text-ink tabular-nums">
                        {review.rating}/5
                      </span>
                    </div>

                    <p className="text-sm leading-relaxed text-ink-secondary">{review.comment}</p>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      loading={isBusy}
                      disabled={isBusy}
                      leftIcon={
                        review.isHidden ? (
                          <Eye className="h-3.5 w-3.5" />
                        ) : (
                          <EyeOff className="h-3.5 w-3.5" />
                        )
                      }
                      onClick={() => void handleToggleVisibility(review)}
                    >
                      {review.isHidden ? 'Restore' : 'Hide'}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={isBusy}
                      aria-label={`Delete review by ${review.reviewerName}`}
                      onClick={() => setDeleteTarget(review)}
                      className="text-danger hover:bg-danger-soft hover:text-danger"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  </div>
                </div>
              </Card>
            );
          })}

          {totalPages > 1 && (
            <div className="flex items-center justify-between pt-2 text-xs text-ink-secondary">
              <span className="tabular-nums">
                Page {safePage} of {totalPages} ({filtered.length} reviews)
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
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete customer review?"
        description={`Are you sure you want to permanently remove the ${deleteTarget?.rating ?? ''}-star review by "${deleteTarget?.reviewerName ?? ''}" on "${deleteTarget?.productName ?? ''}"?`}
        impactNote="This permanently deletes the review from PostgreSQL and recalculates the product rating summary. If you only want to remove it from public view, click Cancel and use Hide instead."
        confirmLabel="Delete Review"
        loading={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
