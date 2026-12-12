import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Edit3,
  Lock,
  Star,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useRouter } from '../../context/RouterContext';
import {
  checkReviewEligibility,
  deleteProductReview,
  fetchProductReviews,
  submitProductReview,
  updateProductReview,
} from '../../services/reviewService';
import type { Product, ProductReview, ReviewEligibility } from '../../types/store';
import { formatShortDate } from '../../utils/format';
import {
  calculateRatingBreakdown,
  REVIEW_COMMENT_MAX_LENGTH,
  REVIEW_COMMENT_MIN_LENGTH,
  validateReviewInput,
} from '../../utils/reviewHelpers';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { EmptyState } from '../ui/StateFeedback';

interface ProductReviewsSectionProps {
  product: Product;
  onReviewsChanged?: (reviews: ProductReview[], average: number, totalCount: number) => void;
}

const RATING_LABELS: Record<number, string> = {
  1: 'Poor',
  2: 'Fair',
  3: 'Good',
  4: 'Very Good',
  5: 'Excellent',
};

export function ProductReviewsSection({
  product,
  onReviewsChanged,
}: ProductReviewsSectionProps) {
  const { navigate } = useRouter();
  const { user, profile, isAuthenticated, loading: authLoading } = useAuth();

  const [reviews, setReviews] = useState<ProductReview[]>(product.reviews);
  const [eligibility, setEligibility] = useState<ReviewEligibility | null>(null);
  const [eligibilityLoading, setEligibilityLoading] = useState(false);

  const [rating, setRating] = useState<number>(5);
  const [comment, setComment] = useState<string>('');
  const [fieldErrors, setFieldErrors] = useState<{ rating?: string; comment?: string }>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [isEditingExisting, setIsEditingExisting] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  useEffect(() => {
    setReviews(product.reviews);
  }, [product.id, product.reviews]);

  const loadEligibility = useCallback(async () => {
    if (authLoading) return;
    if (!isAuthenticated || !user) {
      setEligibility({
        authenticated: false,
        hasPurchased: false,
        alreadyReviewed: false,
        eligible: false,
        verifiedOrderId: null,
        existingReview: null,
      });
      return;
    }

    setEligibilityLoading(true);
    try {
      const result = await checkReviewEligibility(product.id, user.id);
      setEligibility(result);
    } catch {
      setEligibility(null);
    } finally {
      setEligibilityLoading(false);
    }
  }, [authLoading, isAuthenticated, product.id, user]);

  useEffect(() => {
    void loadEligibility();
  }, [loadEligibility]);

  const breakdown = useMemo(() => {
    if (reviews.length > 0) {
      return calculateRatingBreakdown(reviews);
    }
    return {
      average: product.ratingAverage,
      totalCount: product.reviewCount,
      distribution: [5, 4, 3, 2, 1].map((stars) => ({
        stars: stars as 5 | 4 | 3 | 2 | 1,
        count: 0,
        percentage: 0,
      })),
    };
  }, [product.ratingAverage, product.reviewCount, reviews]);

  const refreshReviewsAndEligibility = useCallback(async () => {
    const updatedReviews = await fetchProductReviews(product.id);
    setReviews(updatedReviews);
    const nextBreakdown = calculateRatingBreakdown(updatedReviews);
    onReviewsChanged?.(updatedReviews, nextBreakdown.average, nextBreakdown.totalCount);
    await loadEligibility();
  }, [loadEligibility, onReviewsChanged, product.id]);

  const handleSubmitNew = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    setSubmitError(null);
    setSubmitSuccess(null);

    const errors = validateReviewInput({ rating, comment });
    setFieldErrors(errors);
    if (errors.rating || errors.comment) return;

    setIsSubmitting(true);
    try {
      const displayName =
        [profile?.first_name, profile?.last_name]
          .filter((s): s is string => Boolean(s && s.trim()))
          .map((part, idx) => (idx === 1 ? `${part.trim()[0]}.` : part.trim()))
          .join(' ') || 'Verified Customer';

      await submitProductReview({
        productId: product.id,
        userId: user?.id ?? null,
        authorName: displayName,
        rating,
        comment,
      });

      setComment('');
      setRating(5);
      setFieldErrors({});
      setSubmitSuccess('Thank you — your verified review has been published.');
      await refreshReviewsAndEligibility();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Unable to submit review.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting || !eligibility?.existingReview) return;

    setSubmitError(null);
    setSubmitSuccess(null);

    const errors = validateReviewInput({ rating, comment });
    setFieldErrors(errors);
    if (errors.rating || errors.comment) return;

    setIsSubmitting(true);
    try {
      await updateProductReview({
        reviewId: eligibility.existingReview.id,
        userId: user?.id ?? null,
        rating,
        comment,
      });

      setIsEditingExisting(false);
      setFieldErrors({});
      setSubmitSuccess('Your review has been updated.');
      await refreshReviewsAndEligibility();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Unable to update review.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteExisting = async () => {
    if (isSubmitting || !eligibility?.existingReview) return;

    setSubmitError(null);
    setSubmitSuccess(null);
    setIsSubmitting(true);
    try {
      await deleteProductReview({
        reviewId: eligibility.existingReview.id,
        userId: user?.id ?? null,
      });

      setConfirmingDelete(false);
      setIsEditingExisting(false);
      setComment('');
      setRating(5);
      setSubmitSuccess('Your review has been removed.');
      await refreshReviewsAndEligibility();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Unable to delete review.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const beginEdit = () => {
    if (!eligibility?.existingReview) return;
    setRating(eligibility.existingReview.rating);
    setComment(eligibility.existingReview.comment);
    setFieldErrors({});
    setSubmitError(null);
    setSubmitSuccess(null);
    setIsEditingExisting(true);
  };

  const renderRatingForm = (mode: 'create' | 'edit') => (
    <form
      onSubmit={mode === 'create' ? handleSubmitNew : handleSaveEdit}
      noValidate
      className="space-y-4"
    >
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="text-sm font-medium text-ink">
            Your Rating <span className="text-danger">*</span>
          </label>
          <span className="text-xs font-medium text-ink-secondary tabular-nums">
            {rating} / 5 · {RATING_LABELS[rating] ?? ''}
          </span>
        </div>

        <div className="mt-2 flex items-center gap-1" role="radiogroup" aria-label="Star rating">
          {[1, 2, 3, 4, 5].map((starValue) => {
            const active = starValue <= rating;
            return (
              <button
                key={starValue}
                type="button"
                role="radio"
                aria-checked={rating === starValue}
                aria-label={`Rate ${starValue} out of 5 stars`}
                disabled={isSubmitting}
                onClick={() => {
                  setRating(starValue);
                  if (fieldErrors.rating) {
                    setFieldErrors((prev) => ({ ...prev, rating: undefined }));
                  }
                }}
                className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-transparent hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent cursor-pointer transition-colors"
              >
                <Star
                  className={`h-6 w-6 ${
                    active ? 'fill-amber-500 text-amber-500' : 'text-slate-300'
                  }`}
                  aria-hidden="true"
                />
              </button>
            );
          })}
        </div>
        {fieldErrors.rating && (
          <p role="alert" className="mt-1 text-xs font-medium text-danger">
            {fieldErrors.rating}
          </p>
        )}
      </div>

      <div>
        <div className="flex items-center justify-between gap-2">
          <label htmlFor={`review-comment-${product.id}`} className="text-sm font-medium text-ink">
            Review Comment <span className="text-danger">*</span>
          </label>
          <span className="font-mono text-xs tabular-nums text-ink-muted">
            {comment.trim().length} / {REVIEW_COMMENT_MAX_LENGTH}
          </span>
        </div>
        <textarea
          id={`review-comment-${product.id}`}
          rows={4}
          value={comment}
          disabled={isSubmitting}
          maxLength={REVIEW_COMMENT_MAX_LENGTH}
          placeholder="Share build quality, acoustic/ergonomic impressions, or day-to-day performance..."
          onChange={(e) => {
            setComment(e.target.value);
            if (fieldErrors.comment) {
              setFieldErrors((prev) => ({ ...prev, comment: undefined }));
            }
          }}
          className={[
            'mt-1.5 w-full rounded-lg border bg-surface px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:ring-2 focus:ring-accent/20',
            fieldErrors.comment
              ? 'border-danger focus:border-danger'
              : 'border-border-strong focus:border-accent',
          ].join(' ')}
        />
        <div className="mt-1 flex items-center justify-between gap-2">
          {fieldErrors.comment ? (
            <p role="alert" className="text-xs font-medium text-danger">
              {fieldErrors.comment}
            </p>
          ) : (
            <p className="text-xs text-ink-muted">
              Minimum {REVIEW_COMMENT_MIN_LENGTH} characters. Verified Buyer badge is derived from
              your order record.
            </p>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3 pt-1">
        <Button type="submit" variant="primary" size="md" loading={isSubmitting} disabled={isSubmitting}>
          {isSubmitting
            ? mode === 'create'
              ? 'Submitting...'
              : 'Saving...'
            : mode === 'create'
              ? 'Submit Review'
              : 'Save Changes'}
        </Button>
        {mode === 'edit' && (
          <Button
            type="button"
            variant="ghost"
            size="md"
            disabled={isSubmitting}
            onClick={() => {
              setIsEditingExisting(false);
              setFieldErrors({});
            }}
          >
            Cancel
          </Button>
        )}
      </div>
    </form>
  );

  return (
    <section className="mt-16 border-t border-border pt-12" aria-labelledby="reviews-heading">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 id="reviews-heading" className="text-2xl font-semibold text-ink">
            Customer Reviews
          </h2>
          <p className="mt-1 text-sm text-ink-secondary">
            {breakdown.totalCount > 0
              ? `Rated ${breakdown.average.toFixed(1)} out of 5 across ${breakdown.totalCount} ${
                  breakdown.totalCount === 1 ? 'review' : 'reviews'
                }.`
              : 'Verified customer feedback for this hardware model.'}
          </p>
        </div>
      </div>

      {/* Overview & Eligibility Grid */}
      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Rating Average & Distribution */}
        <Card padding="lg" className="lg:col-span-5">
          <div className="flex items-baseline gap-4">
            <span className="font-mono text-4xl font-bold tabular-nums text-ink">
              {breakdown.totalCount > 0 ? breakdown.average.toFixed(1) : '—'}
            </span>
            <div>
              <div
                className="flex items-center gap-1"
                aria-label={
                  breakdown.totalCount > 0
                    ? `Average rating ${breakdown.average.toFixed(1)} out of 5`
                    : 'No ratings yet'
                }
              >
                {[1, 2, 3, 4, 5].map((starIdx) => (
                  <Star
                    key={starIdx}
                    className={`h-4 w-4 ${
                      breakdown.totalCount > 0 && starIdx <= Math.round(breakdown.average)
                        ? 'fill-amber-500 text-amber-500'
                        : 'text-slate-300'
                    }`}
                    aria-hidden="true"
                  />
                ))}
              </div>
              <p className="mt-1 text-xs text-ink-muted tabular-nums">
                {breakdown.totalCount}{' '}
                {breakdown.totalCount === 1 ? 'verified rating' : 'total reviews'}
              </p>
            </div>
          </div>

          <div className="mt-6 space-y-2.5 border-t border-border pt-5">
            {breakdown.distribution.map((row) => (
              <div key={row.stars} className="flex items-center gap-3 text-xs">
                <span className="w-10 shrink-0 font-mono font-medium tabular-nums text-ink-secondary">
                  {row.stars} star
                </span>
                <div className="h-2 flex-1 overflow-hidden rounded-full bg-surface-muted">
                  <div
                    className="h-full rounded-full bg-amber-500 transition-[width] duration-200"
                    style={{ width: `${row.percentage}%` }}
                  />
                </div>
                <span className="w-8 shrink-0 text-right font-mono tabular-nums text-ink-muted">
                  {row.count}
                </span>
              </div>
            ))}
          </div>
        </Card>

        {/* Right: Review Submission / Buyer Verification */}
        <Card padding="lg" className="lg:col-span-7">
          {submitError && (
            <div
              role="alert"
              className="mb-4 flex items-start gap-2.5 rounded-lg border border-danger/30 bg-danger-soft p-3 text-xs text-ink"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-danger" aria-hidden="true" />
              <span>{submitError}</span>
            </div>
          )}

          {submitSuccess && (
            <div
              role="status"
              className="mb-4 flex items-start gap-2.5 rounded-lg border border-success/30 bg-success-soft p-3 text-xs text-ink"
            >
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden="true" />
              <span>{submitSuccess}</span>
            </div>
          )}

          {!isAuthenticated ? (
            <div className="flex h-full flex-col justify-between gap-4">
              <div className="space-y-2">
                <div className="flex items-center gap-2 text-sm font-semibold text-ink">
                  <Lock className="h-4 w-4 text-accent" aria-hidden="true" />
                  <span>Write a Customer Review</span>
                </div>
                <p className="text-sm leading-relaxed text-ink-secondary">
                  Sign in with your SactechMart account to submit a review. To keep ratings
                  trustworthy, only registered customers who have purchased this model can post a
                  review.
                </p>
              </div>
              <div className="pt-2">
                <Button
                  variant="primary"
                  size="md"
                  onClick={() =>
                    navigate(`/login?redirect=${encodeURIComponent(`/product/${product.slug}`)}`)
                  }
                >
                  Sign in to review
                </Button>
              </div>
            </div>
          ) : eligibilityLoading ? (
            <p className="text-sm text-ink-secondary">Checking purchase eligibility...</p>
          ) : eligibility?.alreadyReviewed && eligibility.existingReview ? (
            isEditingExisting ? (
              <div>
                <h3 className="text-base font-semibold text-ink">Edit Your Review</h3>
                <div className="mt-4">{renderRatingForm('edit')}</div>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-base font-semibold text-ink">Your Published Review</h3>
                    <p className="mt-0.5 text-xs text-ink-muted">
                      One review per customer is allowed per product.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={beginEdit}
                      leftIcon={<Edit3 className="h-3.5 w-3.5" />}
                    >
                      Edit
                    </Button>
                    {!confirmingDelete ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setConfirmingDelete(true)}
                        leftIcon={<Trash2 className="h-3.5 w-3.5" />}
                      >
                        Delete
                      </Button>
                    ) : (
                      <div className="flex items-center gap-2">
                        <Button
                          variant="primary"
                          size="sm"
                          loading={isSubmitting}
                          onClick={() => void handleDeleteExisting()}
                        >
                          Confirm Delete
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={isSubmitting}
                          onClick={() => setConfirmingDelete(false)}
                        >
                          Cancel
                        </Button>
                      </div>
                    )}
                  </div>
                </div>

                <div className="rounded-lg border border-border bg-surface-muted/50 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1">
                      {[1, 2, 3, 4, 5].map((idx) => (
                        <Star
                          key={idx}
                          className={`h-4 w-4 ${
                            idx <= eligibility.existingReview!.rating
                              ? 'fill-amber-500 text-amber-500'
                              : 'text-slate-300'
                          }`}
                          aria-hidden="true"
                        />
                      ))}
                    </div>
                    <span className="text-xs text-ink-muted">
                      {formatShortDate(eligibility.existingReview.createdAt)}
                    </span>
                  </div>
                  <p className="mt-2.5 text-sm leading-relaxed text-ink">
                    {eligibility.existingReview.comment}
                  </p>
                </div>
              </div>
            )
          ) : !eligibility?.hasPurchased ? (
            <div className="flex h-full flex-col justify-between gap-4">
              <div className="space-y-2">
                <h3 className="text-base font-semibold text-ink">Verified Buyers Only</h3>
                <p className="text-sm leading-relaxed text-ink-secondary">
                  Our records do not show a completed or active order containing{' '}
                  <span className="font-medium text-ink">{product.name}</span> under your account
                  yet. Once you purchase this product, you can leave a verified review here.
                </p>
              </div>
              <div className="flex flex-wrap gap-3">
                <Button variant="outline" size="sm" onClick={() => navigate('/orders')}>
                  View My Orders
                </Button>
              </div>
            </div>
          ) : (
            <div>
              <div className="mb-4 flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-semibold text-ink">Write a Review</h3>
                  <p className="mt-0.5 inline-flex items-center gap-1.5 text-xs font-medium text-success">
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Verified purchase detected on your account</span>
                  </p>
                </div>
              </div>
              {renderRatingForm('create')}
            </div>
          )}
        </Card>
      </div>

      {/* Individual Reviews List */}
      <div className="mt-8">
        {reviews.length === 0 ? (
          <EmptyState
            title="No reviews published yet"
            description="Verified customer reviews for this product will appear here once submitted."
          />
        ) : (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            {reviews.map((review) => (
              <Card key={review.id} padding="md">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-ink">{review.authorName}</span>
                    {review.verifiedPurchase && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1 font-medium text-success">
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>Verified Purchase</span>
                        </span>
                      </>
                    )}
                  </div>
                  <time dateTime={review.createdAt}>{formatShortDate(review.createdAt)}</time>
                </div>

                <div
                  className="mt-2.5 flex items-center gap-1"
                  aria-label={`${review.rating} out of 5 stars`}
                >
                  {[1, 2, 3, 4, 5].map((idx) => (
                    <Star
                      key={idx}
                      className={`h-4 w-4 ${
                        idx <= review.rating ? 'fill-amber-500 text-amber-500' : 'text-slate-300'
                      }`}
                      aria-hidden="true"
                    />
                  ))}
                  <span className="ml-1.5 font-mono text-xs font-medium tabular-nums text-ink-secondary">
                    {review.rating}.0
                  </span>
                </div>

                {review.title && (
                  <h3 className="mt-2.5 text-base font-semibold text-ink">{review.title}</h3>
                )}
                <p className="mt-2 text-sm leading-relaxed text-ink-secondary">{review.comment}</p>
              </Card>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
