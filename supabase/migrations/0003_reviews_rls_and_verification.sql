-- ============================================================================
-- SactechMart Phase 7: Reviews Validation, Verified Purchase Enforcement & RLS Hardening
-- Target: Supabase (PostgreSQL 15+)
-- ============================================================================

-- 1. Enforce valid purchase, ownership, and rating/comment bounds on public.reviews
CREATE OR REPLACE FUNCTION public.validate_review_ownership()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_valid_order_id uuid;
  v_clean_comment text;
BEGIN
  -- Enforce authenticated owner on inserts and prevent user_id tampering on updates
  IF TG_OP = 'INSERT' THEN
    IF COALESCE(auth.role(), '') <> 'service_role' AND current_user NOT IN ('postgres', 'supabase_admin') THEN
      IF auth.uid() IS NULL OR NEW.user_id IS DISTINCT FROM auth.uid() THEN
        RAISE EXCEPTION 'UNAUTHORIZED: You must be signed in to submit a review.';
      END IF;
    END IF;
  ELSIF TG_OP = 'UPDATE' THEN
    IF NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.product_id IS DISTINCT FROM OLD.product_id THEN
      RAISE EXCEPTION 'FORBIDDEN: Review ownership and product association cannot be changed.';
    END IF;
  END IF;

  -- Validate rating bounds
  IF NEW.rating IS NULL OR NEW.rating < 1 OR NEW.rating > 5 THEN
    RAISE EXCEPTION 'INVALID_RATING: Rating must be an integer between 1 and 5.';
  END IF;

  -- Validate trimmed comment length
  v_clean_comment := btrim(COALESCE(NEW.comment, ''));
  IF char_length(v_clean_comment) < 10 OR char_length(v_clean_comment) > 2000 THEN
    RAISE EXCEPTION 'INVALID_COMMENT: Review comment must be between 10 and 2000 characters.';
  END IF;
  NEW.comment := v_clean_comment;

  -- Verify user actually purchased this product in a valid, non-cancelled, non-failed order
  IF NEW.order_id IS NOT NULL THEN
    SELECT o.id
      INTO v_valid_order_id
      FROM public.orders o
      JOIN public.order_items oi ON oi.order_id = o.id
     WHERE o.id = NEW.order_id
       AND o.user_id = NEW.user_id
       AND oi.product_id = NEW.product_id
       AND o.order_status IN ('pending', 'confirmed', 'processing', 'shipped', 'delivered')
       AND o.payment_status NOT IN ('failed', 'refunded')
     LIMIT 1;
  ELSE
    SELECT o.id
      INTO v_valid_order_id
      FROM public.orders o
      JOIN public.order_items oi ON oi.order_id = o.id
     WHERE o.user_id = NEW.user_id
       AND oi.product_id = NEW.product_id
       AND o.order_status IN ('pending', 'confirmed', 'processing', 'shipped', 'delivered')
       AND o.payment_status NOT IN ('failed', 'refunded')
     ORDER BY o.created_at DESC
     LIMIT 1;
  END IF;

  IF v_valid_order_id IS NULL THEN
    RAISE EXCEPTION 'PURCHASE_REQUIRED: Only customers with a valid purchase of this product can submit a review.';
  END IF;

  -- Authoritatively bind order_id from verified order records
  NEW.order_id := v_valid_order_id;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_reviews_validate_ownership ON public.reviews;
CREATE TRIGGER trg_reviews_validate_ownership
  BEFORE INSERT OR UPDATE ON public.reviews
  FOR EACH ROW EXECUTE FUNCTION public.validate_review_ownership();

-- 2. Privacy-preserving public review projection with verified purchase derived from valid order_id
CREATE OR REPLACE VIEW public.public_product_reviews AS
SELECT
  r.id,
  r.product_id,
  r.rating,
  r.comment,
  r.created_at,
  r.updated_at,
  CASE
    WHEN NULLIF(btrim(p.first_name), '') IS NOT NULL AND NULLIF(btrim(p.last_name), '') IS NOT NULL
      THEN btrim(p.first_name) || ' ' || left(btrim(p.last_name), 1) || '.'
    WHEN NULLIF(btrim(p.first_name), '') IS NOT NULL
      THEN btrim(p.first_name)
    ELSE 'Verified Customer'
  END AS reviewer_name,
  EXISTS (
    SELECT 1
      FROM public.orders o
      JOIN public.order_items oi ON oi.order_id = o.id
     WHERE o.id = r.order_id
       AND o.user_id = r.user_id
       AND oi.product_id = r.product_id
       AND o.order_status IN ('pending', 'confirmed', 'processing', 'shipped', 'delivered')
       AND o.payment_status NOT IN ('failed', 'refunded')
  ) AS verified_purchase
FROM public.reviews r
LEFT JOIN public.profiles p ON p.id = r.user_id;

GRANT SELECT ON public.public_product_reviews TO anon, authenticated;

-- 3. RPC to check the current user's review eligibility for a product without exposing order records publicly
CREATE OR REPLACE FUNCTION public.check_review_eligibility(p_product_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_order_id uuid;
  v_existing public.reviews%ROWTYPE;
BEGIN
  IF v_user_id IS NULL THEN
    RETURN jsonb_build_object(
      'authenticated', false,
      'has_purchased', false,
      'already_reviewed', false,
      'eligible', false,
      'verified_order_id', NULL,
      'existing_review', NULL
    );
  END IF;

  SELECT o.id
    INTO v_order_id
    FROM public.orders o
    JOIN public.order_items oi ON oi.order_id = o.id
   WHERE o.user_id = v_user_id
     AND oi.product_id = p_product_id
     AND o.order_status IN ('pending', 'confirmed', 'processing', 'shipped', 'delivered')
     AND o.payment_status NOT IN ('failed', 'refunded')
   ORDER BY o.created_at DESC
   LIMIT 1;

  SELECT *
    INTO v_existing
    FROM public.reviews r
   WHERE r.product_id = p_product_id
     AND r.user_id = v_user_id
   LIMIT 1;

  RETURN jsonb_build_object(
    'authenticated', true,
    'has_purchased', v_order_id IS NOT NULL,
    'already_reviewed', v_existing.id IS NOT NULL,
    'eligible', (v_order_id IS NOT NULL AND v_existing.id IS NULL),
    'verified_order_id', v_order_id,
    'existing_review', CASE
      WHEN v_existing.id IS NOT NULL THEN jsonb_build_object(
        'id', v_existing.id,
        'rating', v_existing.rating,
        'comment', v_existing.comment,
        'created_at', v_existing.created_at,
        'updated_at', v_existing.updated_at
      )
      ELSE NULL
    END
  );
END;
$$;

REVOKE ALL ON FUNCTION public.check_review_eligibility(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.check_review_eligibility(uuid) TO anon, authenticated;
