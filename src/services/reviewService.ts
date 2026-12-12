import { SEED_PRODUCTS } from '../data/seedCatalog';
import { getSupabaseClient, isSupabaseConfigured } from '../lib/supabase';
import type { ProductReview, ReviewEligibility } from '../types/store';
import {
  buildLocalReviewCreation,
  buildLocalReviewDeletion,
  buildLocalReviewUpdate,
  evaluateLocalReviewEligibility,
  mapReviewErrorMessage,
  mergeProductReviewsWithLocal,
  readLocalReviews,
  writeLocalReviews,
} from '../utils/reviewHelpers';
import { fetchUserOrders } from './orderService';

export function getMergedLocalReviewsForProduct(productId: string): ProductReview[] {
  const seedProduct = SEED_PRODUCTS.find((p) => p.id === productId);
  return mergeProductReviewsWithLocal(productId, seedProduct?.reviews ?? []);
}

export async function fetchProductReviews(productId: string): Promise<ProductReview[]> {
  const supabase = getSupabaseClient();
  if (!isSupabaseConfigured || !supabase) {
    return getMergedLocalReviewsForProduct(productId);
  }

  const { data, error } = await supabase
    .from('public_product_reviews')
    .select('id, product_id, rating, comment, created_at, updated_at, reviewer_name, verified_purchase')
    .eq('product_id', productId)
    .order('created_at', { ascending: false });

  if (error) {
    throw new Error(error.message || 'Unable to load product reviews.');
  }

  return (data ?? []).map((r) => ({
    id: r.id,
    authorName: r.reviewer_name,
    rating: r.rating,
    comment: r.comment,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    verifiedPurchase: r.verified_purchase,
  }));
}

interface EligibilityRpcPayload {
  authenticated: boolean;
  has_purchased: boolean;
  already_reviewed: boolean;
  eligible: boolean;
  verified_order_id: string | null;
  existing_review: {
    id: string;
    rating: number;
    comment: string;
    created_at: string;
    updated_at?: string;
  } | null;
}

export async function checkReviewEligibility(
  productId: string,
  userId: string | null,
): Promise<ReviewEligibility> {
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

  const supabase = getSupabaseClient();
  if (isSupabaseConfigured && supabase) {
    const { data, error } = await supabase.rpc('check_review_eligibility', {
      p_product_id: productId,
    });

    if (!error && data) {
      const payload = data as unknown as EligibilityRpcPayload;
      return {
        authenticated: Boolean(payload.authenticated),
        hasPurchased: Boolean(payload.has_purchased),
        alreadyReviewed: Boolean(payload.already_reviewed),
        eligible: Boolean(payload.eligible),
        verifiedOrderId: payload.verified_order_id ?? null,
        existingReview: payload.existing_review
          ? {
              id: payload.existing_review.id,
              rating: payload.existing_review.rating,
              comment: payload.existing_review.comment,
              createdAt: payload.existing_review.created_at,
              updatedAt: payload.existing_review.updated_at,
            }
          : null,
      };
    }

    // Fallback RLS check if RPC migration isn't applied yet
    const [{ data: existingReviewRow }, { data: matchingOrders }] = await Promise.all([
      supabase
        .from('reviews')
        .select('id, rating, comment, created_at, updated_at')
        .eq('product_id', productId)
        .eq('user_id', userId)
        .maybeSingle(),
      supabase
        .from('orders')
        .select('id, order_status, payment_status, order_items!inner(product_id)')
        .eq('user_id', userId)
        .eq('order_items.product_id', productId)
        .neq('order_status', 'cancelled')
        .not('payment_status', 'in', '("failed","refunded")')
        .limit(1),
    ]);

    const verifiedOrderId = matchingOrders?.[0]?.id ?? null;
    const hasPurchased = Boolean(verifiedOrderId);
    const alreadyReviewed = Boolean(existingReviewRow);

    return {
      authenticated: true,
      hasPurchased,
      alreadyReviewed,
      eligible: hasPurchased && !alreadyReviewed,
      verifiedOrderId,
      existingReview: existingReviewRow
        ? {
            id: existingReviewRow.id,
            rating: existingReviewRow.rating,
            comment: existingReviewRow.comment,
            createdAt: existingReviewRow.created_at,
            updatedAt: existingReviewRow.updated_at,
          }
        : null,
    };
  }

  const userOrders = await fetchUserOrders(userId);
  return evaluateLocalReviewEligibility({
    userId,
    productId,
    userOrders,
    localReviews: readLocalReviews(),
  });
}

export async function submitProductReview(params: {
  productId: string;
  userId: string | null;
  authorName: string;
  rating: number;
  comment: string;
}): Promise<void> {
  const { productId, userId, authorName, rating, comment } = params;

  if (!userId) {
    throw new Error('Please sign in to submit a review.');
  }

  const supabase = getSupabaseClient();
  if (isSupabaseConfigured && supabase) {
    // Do NOT pass a client-claimed order_id or verified_purchase flag;
    // trg_reviews_validate_ownership resolves verified purchase strictly on the server.
    const { error } = await supabase.from('reviews').insert({
      product_id: productId,
      user_id: userId,
      rating,
      comment: comment.trim(),
    });

    if (error) {
      throw new Error(mapReviewErrorMessage(error.message));
    }
    return;
  }

  const userOrders = await fetchUserOrders(userId);
  const existingReviews = readLocalReviews();

  try {
    const newReview = buildLocalReviewCreation({
      userId,
      productId,
      authorName,
      rating,
      comment,
      userOrders,
      existingReviews,
    });
    writeLocalReviews([newReview, ...existingReviews]);
  } catch (err) {
    throw new Error(mapReviewErrorMessage(err));
  }
}

export async function updateProductReview(params: {
  reviewId: string;
  userId: string | null;
  rating: number;
  comment: string;
}): Promise<void> {
  const { reviewId, userId, rating, comment } = params;

  if (!userId) {
    throw new Error('Please sign in to update your review.');
  }

  const supabase = getSupabaseClient();
  if (isSupabaseConfigured && supabase) {
    const { data, error } = await supabase
      .from('reviews')
      .update({
        rating,
        comment: comment.trim(),
      })
      .eq('id', reviewId)
      .eq('user_id', userId)
      .select('id')
      .maybeSingle();

    if (error) {
      throw new Error(mapReviewErrorMessage(error.message));
    }
    if (!data) {
      throw new Error('You do not have permission to edit this review.');
    }
    return;
  }

  try {
    const updated = buildLocalReviewUpdate({
      reviewId,
      userId,
      rating,
      comment,
      existingReviews: readLocalReviews(),
    });
    writeLocalReviews(updated);
  } catch (err) {
    throw new Error(mapReviewErrorMessage(err));
  }
}

export async function deleteProductReview(params: {
  reviewId: string;
  userId: string | null;
}): Promise<void> {
  const { reviewId, userId } = params;

  if (!userId) {
    throw new Error('Please sign in to delete your review.');
  }

  const supabase = getSupabaseClient();
  if (isSupabaseConfigured && supabase) {
    const { data, error } = await supabase
      .from('reviews')
      .delete()
      .eq('id', reviewId)
      .eq('user_id', userId)
      .select('id')
      .maybeSingle();

    if (error) {
      throw new Error(mapReviewErrorMessage(error.message));
    }
    if (!data) {
      throw new Error('You do not have permission to delete this review.');
    }
    return;
  }

  try {
    const remaining = buildLocalReviewDeletion({
      reviewId,
      userId,
      existingReviews: readLocalReviews(),
    });
    writeLocalReviews(remaining);
  } catch (err) {
    throw new Error(mapReviewErrorMessage(err));
  }
}
