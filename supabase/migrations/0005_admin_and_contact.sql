-- ============================================================================
-- SactechMart Phases 9-20: Admin RBAC Hardening, Categories/Reviews Moderation,
-- Customer Account Status, Contact Messages & Secure Admin Promotion
-- Target: Supabase (PostgreSQL 15+)
-- ============================================================================

-- 1. Profiles: Account Active Status & Privilege Escalation Protection
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true;

-- Update is_admin() so deactivated admin accounts immediately lose admin access
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM public.profiles
     WHERE id = auth.uid()
       AND role = 'admin'
       AND is_active = true
  );
$$;

-- Prevent non-privileged callers from modifying role or is_active directly,
-- and prevent any authenticated user from demoting or deactivating themselves.
CREATE OR REPLACE FUNCTION public.prevent_profile_role_escalation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_is_privileged_db boolean :=
    COALESCE(auth.role(), '') = 'service_role'
    OR current_user IN ('postgres', 'supabase_admin');
  v_caller_is_admin boolean := public.is_admin();
BEGIN
  IF NEW.role IS DISTINCT FROM OLD.role THEN
    IF NOT v_is_privileged_db THEN
      RAISE EXCEPTION 'Unauthorized attempt to modify profile role.';
    END IF;
  END IF;

  IF NEW.is_active IS DISTINCT FROM OLD.is_active THEN
    IF NOT v_is_privileged_db AND NOT v_caller_is_admin THEN
      RAISE EXCEPTION 'Unauthorized attempt to modify account active status.';
    END IF;
    IF NOT v_is_privileged_db AND NEW.id = auth.uid() AND NEW.is_active = false THEN
      RAISE EXCEPTION 'Administrators cannot deactivate their own active account.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_prevent_role_escalation ON public.profiles;
CREATE TRIGGER trg_profiles_prevent_role_escalation
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.prevent_profile_role_escalation();

-- 2. Categories: Active Status & Storefront Read Policy
ALTER TABLE public.categories
  ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true;

DROP POLICY IF EXISTS "Categories are publicly readable" ON public.categories;
DROP POLICY IF EXISTS "Active categories are publicly readable" ON public.categories;
CREATE POLICY "Active categories are publicly readable"
  ON public.categories FOR SELECT
  USING (is_active = true OR public.is_admin());

-- 3. Reviews: Moderation Visibility (is_hidden) + Trigger Protection
ALTER TABLE public.reviews
  ADD COLUMN IF NOT EXISTS is_hidden boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS moderated_at timestamptz;

CREATE OR REPLACE FUNCTION public.validate_review_ownership()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_valid_order_id uuid;
  v_clean_comment text;
  v_is_privileged_db boolean :=
    COALESCE(auth.role(), '') = 'service_role'
    OR current_user IN ('postgres', 'supabase_admin');
  v_caller_is_admin boolean := public.is_admin();
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NOT v_is_privileged_db THEN
      IF auth.uid() IS NULL OR NEW.user_id IS DISTINCT FROM auth.uid() THEN
        RAISE EXCEPTION 'UNAUTHORIZED: You must be signed in to submit a review.';
      END IF;
    END IF;

    -- Customers cannot pre-set moderation fields on creation
    NEW.is_hidden := false;
    NEW.moderated_at := NULL;
  ELSIF TG_OP = 'UPDATE' THEN
    IF NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.product_id IS DISTINCT FROM OLD.product_id THEN
      RAISE EXCEPTION 'FORBIDDEN: Review ownership and product association cannot be changed.';
    END IF;

    -- Prevent non-admin customers from tampering with moderation visibility
    IF (NEW.is_hidden IS DISTINCT FROM OLD.is_hidden OR NEW.moderated_at IS DISTINCT FROM OLD.moderated_at)
       AND NOT v_is_privileged_db
       AND NOT v_caller_is_admin THEN
      RAISE EXCEPTION 'FORBIDDEN: Only administrators can moderate review visibility.';
    END IF;

    -- Allow admin / server moderation updates without re-running customer purchase checks
    IF (v_is_privileged_db OR v_caller_is_admin)
       AND NEW.rating IS NOT DISTINCT FROM OLD.rating
       AND btrim(COALESCE(NEW.comment, '')) IS NOT DISTINCT FROM btrim(COALESCE(OLD.comment, '')) THEN
      IF NEW.is_hidden IS DISTINCT FROM OLD.is_hidden THEN
        NEW.moderated_at := CASE WHEN NEW.is_hidden THEN now() ELSE NULL END;
      END IF;
      RETURN NEW;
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

  NEW.order_id := v_valid_order_id;
  RETURN NEW;
END;
$$;

-- Update public review view so hidden reviews never appear publicly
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
LEFT JOIN public.profiles p ON p.id = r.user_id
WHERE COALESCE(r.is_hidden, false) = false;

GRANT SELECT ON public.public_product_reviews TO anon, authenticated;

-- 4. Contact Us Messages Table & Strict RLS
CREATE TABLE IF NOT EXISTS public.contact_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 2 AND 120),
  email text NOT NULL CHECK (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  subject text NOT NULL CHECK (char_length(btrim(subject)) BETWEEN 2 AND 180),
  message text NOT NULL CHECK (char_length(btrim(message)) BETWEEN 10 AND 4000),
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'reviewed', 'resolved')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_contact_messages_created_at
  ON public.contact_messages (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_contact_messages_status
  ON public.contact_messages (status);

DROP TRIGGER IF EXISTS trg_contact_messages_updated_at ON public.contact_messages;
CREATE TRIGGER trg_contact_messages_updated_at
  BEFORE UPDATE ON public.contact_messages
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE FUNCTION public.sanitize_contact_message_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_is_privileged_db boolean :=
    COALESCE(auth.role(), '') = 'service_role'
    OR current_user IN ('postgres', 'supabase_admin');
BEGIN
  NEW.name := btrim(COALESCE(NEW.name, ''));
  NEW.email := lower(btrim(COALESCE(NEW.email, '')));
  NEW.subject := btrim(COALESCE(NEW.subject, ''));
  NEW.message := btrim(COALESCE(NEW.message, ''));
  NEW.status := 'new';

  IF NOT v_is_privileged_db THEN
    NEW.user_id := auth.uid();
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_contact_messages_sanitize ON public.contact_messages;
CREATE TRIGGER trg_contact_messages_sanitize
  BEFORE INSERT ON public.contact_messages
  FOR EACH ROW EXECUTE FUNCTION public.sanitize_contact_message_insert();

ALTER TABLE public.contact_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public can submit contact messages" ON public.contact_messages;
CREATE POLICY "Public can submit contact messages"
  ON public.contact_messages FOR INSERT
  WITH CHECK (true);

DROP POLICY IF EXISTS "Admins can view contact messages" ON public.contact_messages;
CREATE POLICY "Admins can view contact messages"
  ON public.contact_messages FOR SELECT
  USING (public.is_admin());

DROP POLICY IF EXISTS "Admins can update contact messages" ON public.contact_messages;
CREATE POLICY "Admins can update contact messages"
  ON public.contact_messages FOR UPDATE
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Admins can delete contact messages" ON public.contact_messages;
CREATE POLICY "Admins can delete contact messages"
  ON public.contact_messages FOR DELETE
  USING (public.is_admin());

-- 5. Secure Admin Promotion Helper (Executable ONLY from SQL Editor / service_role)
CREATE OR REPLACE FUNCTION public.promote_user_to_admin(p_email text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_user_id uuid;
  v_clean_email text := lower(btrim(COALESCE(p_email, '')));
BEGIN
  IF v_clean_email = '' THEN
    RAISE EXCEPTION 'Email address is required.';
  END IF;

  SELECT id
    INTO v_user_id
    FROM auth.users
   WHERE lower(email) = v_clean_email
   LIMIT 1;

  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'No Supabase Auth user found for email "%". Register the account first via /register or Supabase Auth.', v_clean_email;
  END IF;

  INSERT INTO public.profiles (id, role, is_active)
  VALUES (v_user_id, 'admin', true)
  ON CONFLICT (id) DO UPDATE
    SET role = 'admin',
        is_active = true,
        updated_at = now();

  RETURN jsonb_build_object(
    'user_id', v_user_id,
    'email', v_clean_email,
    'role', 'admin',
    'is_active', true
  );
END;
$$;

REVOKE ALL ON FUNCTION public.promote_user_to_admin(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.promote_user_to_admin(text) TO service_role;
