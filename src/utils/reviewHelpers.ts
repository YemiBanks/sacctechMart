import type {
  OrderRecord,
  ProductReview,
  RatingDistributionBucket,
  ReviewEligibility,
} from '../types/store';

export const REVIEW_COMMENT_MIN_LENGTH = 10;
export const REVIEW_COMMENT_MAX_LENGTH = 2000;
export const LOCAL_REVIEWS_STORAGE_KEY = 'sactechmart_local_reviews_v1';

export type StoredLocalReview = ProductReview & {
  productId: string;
  userId: string;
  orderId: string | null;
};

export function readLocalReviews(): StoredLocalReview[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(LOCAL_REVIEWS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as StoredLocalReview[]) : [];
  } catch {
    return [];
  }
}

export function writeLocalReviews(reviews: StoredLocalReview[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LOCAL_REVIEWS_STORAGE_KEY, JSON.stringify(reviews));
  } catch {
    // Ignore storage errors
  }
}

export function mergeProductReviewsWithLocal(
  productId: string,
  seedReviews: ProductReview[],
): ProductReview[] {
  const customReviews = readLocalReviews().filter((r) => r.productId === productId);
  return [...customReviews, ...seedReviews].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );
}

export function validateReviewInput(input: {
  rating: number;
  comment: string;
}): { rating?: string; comment?: string } {
  const errors: { rating?: string; comment?: string } = {};

  if (
    typeof input.rating !== 'number' ||
    !Number.isFinite(input.rating) ||
    !Number.isInteger(input.rating) ||
    input.rating < 1 ||
    input.rating > 5
  ) {
    errors.rating = 'Rating must be a whole number between 1 and 5 stars.';
  }

  const trimmed = typeof input.comment === 'string' ? input.comment.trim() : '';
  if (!trimmed) {
    errors.comment = 'Please write a review comment before submitting.';
  } else if (trimmed.length < REVIEW_COMMENT_MIN_LENGTH) {
    errors.comment = `Review comment must be at least ${REVIEW_COMMENT_MIN_LENGTH} characters.`;
  } else if (trimmed.length > REVIEW_COMMENT_MAX_LENGTH) {
    errors.comment = `Review comment must be ${REVIEW_COMMENT_MAX_LENGTH} characters or fewer.`;
  }

  return errors;
}

export function calculateRatingBreakdown(reviews: ProductReview[]): {
  average: number;
  totalCount: number;
  distribution: RatingDistributionBucket[];
} {
  const totalCount = reviews.length;
  const counts: Record<1 | 2 | 3 | 4 | 5, number> = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
  let sum = 0;

  for (const review of reviews) {
    const rounded = Math.min(5, Math.max(1, Math.round(review.rating))) as 1 | 2 | 3 | 4 | 5;
    counts[rounded] += 1;
    sum += rounded;
  }

  const average = totalCount > 0 ? Number((sum / totalCount).toFixed(1)) : 0;
  const starsList: Array<5 | 4 | 3 | 2 | 1> = [5, 4, 3, 2, 1];
  const distribution: RatingDistributionBucket[] = starsList.map((stars) => ({
    stars,
    count: counts[stars],
    percentage: totalCount > 0 ? Math.round((counts[stars] / totalCount) * 100) : 0,
  }));

  return { average, totalCount, distribution };
}

export function mapReviewErrorMessage(raw: unknown): string {
  const message =
    raw instanceof Error
      ? raw.message
      : typeof raw === 'string'
        ? raw
        : 'Unable to save review.';

  const prefixes = [
    'UNAUTHORIZED:',
    'PURCHASE_REQUIRED:',
    'DUPLICATE_REVIEW:',
    'INVALID_RATING:',
    'INVALID_COMMENT:',
    'FORBIDDEN:',
  ];

  for (const prefix of prefixes) {
    const idx = message.indexOf(prefix);
    if (idx !== -1) {
      return message.slice(idx + prefix.length).trim();
    }
  }

  if (
    message.includes('uq_reviews_product_user') ||
    message.toLowerCase().includes('duplicate key')
  ) {
    return 'You have already submitted a review for this product. You can edit your existing review below.';
  }

  if (message.toLowerCase().includes('row-level security')) {
    return 'You do not have permission to modify this review.';
  }

  return message || 'Unable to process review request.';
}

export function findVerifiedOrderForProduct(
  userId: string | null,
  productId: string,
  userOrders: OrderRecord[],
): OrderRecord | null {
  if (!userId) return null;

  for (const order of userOrders) {
    if (order.isGuest || order.userId !== userId) continue;
    if (order.status === 'cancelled') continue;
    if (order.paymentStatus === 'failed' || order.paymentStatus === 'refunded') continue;
    if (order.items.some((item) => item.productId === productId)) {
      return order;
    }
  }

  return null;
}

export function evaluateLocalReviewEligibility(params: {
  userId: string | null;
  productId: string;
  userOrders: OrderRecord[];
  localReviews: StoredLocalReview[];
}): ReviewEligibility {
  const { userId, productId, userOrders, localReviews } = params;

  if (!userId) {
    return {
      authenticated: false,
      hasPurchased: false,
      alreadyReviewed: false,
      eligible: false,
      verifiedOrderId: null,
      existingReview: null,
    };
  }

  const verifiedOrder = findVerifiedOrderForProduct(userId, productId, userOrders);
  const existing =
    localReviews.find((r) => r.productId === productId && r.userId === userId) ?? null;

  return {
    authenticated: true,
    hasPurchased: verifiedOrder !== null,
    alreadyReviewed: existing !== null,
    eligible: verifiedOrder !== null && existing === null,
    verifiedOrderId: verifiedOrder?.id ?? null,
    existingReview: existing
      ? {
          id: existing.id,
          rating: existing.rating,
          comment: existing.comment,
          createdAt: existing.createdAt,
          updatedAt: existing.updatedAt,
        }
      : null,
  };
}

export function buildLocalReviewCreation(params: {
  userId: string | null;
  productId: string;
  authorName: string;
  rating: number;
  comment: string;
  userOrders: OrderRecord[];
  existingReviews: StoredLocalReview[];
}): StoredLocalReview {
  const { userId, productId, authorName, rating, comment, userOrders, existingReviews } = params;

  if (!userId) {
    throw new Error('UNAUTHORIZED: Please sign in to submit a review.');
  }

  const validation = validateReviewInput({ rating, comment });
  if (validation.rating) throw new Error(`INVALID_RATING: ${validation.rating}`);
  if (validation.comment) throw new Error(`INVALID_COMMENT: ${validation.comment}`);

  const duplicate = existingReviews.find(
    (r) => r.productId === productId && r.userId === userId,
  );
  if (duplicate) {
    throw new Error(
      'DUPLICATE_REVIEW: You have already submitted a review for this product. You can edit your existing review instead.',
    );
  }

  const verifiedOrder = findVerifiedOrderForProduct(userId, productId, userOrders);
  if (!verifiedOrder) {
    throw new Error(
      'PURCHASE_REQUIRED: Only customers with a valid purchase of this product can submit a review.',
    );
  }

  const now = new Date().toISOString();
  const id =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `rev-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;

  return {
    id,
    productId,
    userId,
    orderId: verifiedOrder.id,
    authorName: authorName.trim() || 'Verified Customer',
    rating,
    comment: comment.trim(),
    createdAt: now,
    updatedAt: now,
    verifiedPurchase: true,
  };
}

export function buildLocalReviewUpdate(params: {
  reviewId: string;
  userId: string | null;
  rating: number;
  comment: string;
  existingReviews: StoredLocalReview[];
}): StoredLocalReview[] {
  const { reviewId, userId, rating, comment, existingReviews } = params;

  if (!userId) {
    throw new Error('UNAUTHORIZED: Please sign in to update your review.');
  }

  const validation = validateReviewInput({ rating, comment });
  if (validation.rating) throw new Error(`INVALID_RATING: ${validation.rating}`);
  if (validation.comment) throw new Error(`INVALID_COMMENT: ${validation.comment}`);

  const target = existingReviews.find((r) => r.id === reviewId);
  if (!target) {
    throw new Error('FORBIDDEN: Review not found.');
  }
  if (target.userId !== userId) {
    throw new Error('FORBIDDEN: You can only modify your own reviews.');
  }

  const now = new Date().toISOString();
  return existingReviews.map((r) =>
    r.id === reviewId
      ? {
          ...r,
          rating,
          comment: comment.trim(),
          updatedAt: now,
        }
      : r,
  );
}

export function buildLocalReviewDeletion(params: {
  reviewId: string;
  userId: string | null;
  existingReviews: StoredLocalReview[];
}): StoredLocalReview[] {
  const { reviewId, userId, existingReviews } = params;

  if (!userId) {
    throw new Error('UNAUTHORIZED: Please sign in to delete your review.');
  }

  const target = existingReviews.find((r) => r.id === reviewId);
  if (!target) {
    throw new Error('FORBIDDEN: Review not found.');
  }
  if (target.userId !== userId) {
    throw new Error('FORBIDDEN: You can only delete your own reviews.');
  }

  return existingReviews.filter((r) => r.id !== reviewId);
}
