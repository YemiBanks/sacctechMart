-- ============================================================================
-- SactechMart Phase 9: Security Audit Hardening Migration
-- Target: Supabase (PostgreSQL 15+)
--
-- Fixes & Hardening:
--  1. Prevent profile role / is_active privilege escalation on INSERT (not only UPDATE)
--  2. Lock search_path on utility & trigger functions (generate_order_number, set_updated_at)
--  3. Harden create_secure_order RPC against malformed UUID/integer cast error leakage
--     and block deactivated accounts from placing authenticated orders
--  4. Enforce active-account check in validate_review_ownership()
-- ============================================================================

-- 1. Lock search_path on utility functions
CREATE OR REPLACE FUNCTION public.generate_order_number()
RETURNS text
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  RETURN 'SACT-' || lpad(nextval('public.order_number_seq')::text, 6, '0');
END;
$$;

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- 2. Close profile INSERT privilege escalation gap:
--    "Users can insert own profile" allows INSERT WITH CHECK (auth.uid() = id).
--    Previously, trg_profiles_prevent_role_escalation only ran BEFORE UPDATE.
--    This trigger forces least-privilege defaults on INSERT for non-privileged callers.
CREATE OR REPLACE FUNCTION public.enforce_profile_insert_defaults()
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
  IF NOT v_is_privileged_db THEN
    IF auth.uid() IS NULL OR NEW.id IS DISTINCT FROM auth.uid() THEN
      RAISE EXCEPTION 'Unauthorized profile creation attempt.';
    END IF;
    NEW.role := 'customer';
    NEW.is_active := true;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_enforce_insert_defaults ON public.profiles;
CREATE TRIGGER trg_profiles_enforce_insert_defaults
  BEFORE INSERT ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.enforce_profile_insert_defaults();

-- 3. Harden create_secure_order RPC:
--    - Validate UUID & integer formats inside JSONB before casting (prevents raw SQL syntax leaks)
--    - Reject deactivated authenticated user accounts
CREATE OR REPLACE FUNCTION public.create_secure_order(
  p_items jsonb,
  p_email text,
  p_phone text,
  p_shipping_name text,
  p_shipping_address text,
  p_shipping_city text,
  p_shipping_state text,
  p_shipping_postal_code text,
  p_shipping_country text DEFAULT 'United States',
  p_payment_method text DEFAULT 'card_placeholder',
  p_idempotency_key text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_user_is_active boolean := true;
  v_email text := lower(btrim(COALESCE(p_email, '')));
  v_phone text := btrim(COALESCE(p_phone, ''));
  v_name text := btrim(COALESCE(p_shipping_name, ''));
  v_address text := btrim(COALESCE(p_shipping_address, ''));
  v_city text := btrim(COALESCE(p_shipping_city, ''));
  v_state text := btrim(COALESCE(p_shipping_state, ''));
  v_postal text := btrim(COALESCE(p_shipping_postal_code, ''));
  v_country text := left(COALESCE(NULLIF(btrim(COALESCE(p_shipping_country, '')), ''), 'United States'), 100);
  v_payment_method text := COALESCE(NULLIF(btrim(COALESCE(p_payment_method, '')), ''), 'card_placeholder');
  v_idempotency_key text := left(NULLIF(btrim(COALESCE(p_idempotency_key, '')), ''), 128);

  v_existing_order public.orders%ROWTYPE;
  v_existing_items jsonb;

  v_req_count integer;
  v_subtotal numeric(12, 2) := 0;
  v_delivery_fee numeric(12, 2) := 0;
  v_total_amount numeric(12, 2) := 0;

  v_order public.orders%ROWTYPE;
  v_guest_token text := NULL;
  v_guest_token_hash text := NULL;
  v_items_json jsonb := '[]'::jsonb;

  v_elem jsonb;
  v_raw_pid text;
  v_raw_qty text;
  v_rec record;
  v_product public.products%ROWTYPE;
  v_line_subtotal numeric(12, 2);
BEGIN
  -- Block deactivated authenticated accounts from placing orders
  IF v_user_id IS NOT NULL THEN
    SELECT COALESCE(p.is_active, true)
      INTO v_user_is_active
      FROM public.profiles p
     WHERE p.id = v_user_id;

    IF v_user_is_active = false THEN
      RAISE EXCEPTION 'INVALID_INPUT: This account has been deactivated.';
    END IF;
  END IF;

  -- Input validation
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'EMPTY_CART: Your shopping cart is empty.';
  END IF;

  IF jsonb_array_length(p_items) > 50 THEN
    RAISE EXCEPTION 'TOO_MANY_ITEMS: Maximum 50 distinct line items per order.';
  END IF;

  IF v_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' OR char_length(v_email) > 254 THEN
    RAISE EXCEPTION 'INVALID_INPUT: Please provide a valid email address.';
  END IF;

  IF char_length(v_phone) < 7 OR char_length(v_phone) > 32 THEN
    RAISE EXCEPTION 'INVALID_INPUT: Phone number must be between 7 and 32 characters.';
  END IF;

  IF char_length(v_name) < 2 OR char_length(v_name) > 150 THEN
    RAISE EXCEPTION 'INVALID_INPUT: Full name must be between 2 and 150 characters.';
  END IF;

  IF char_length(v_address) < 4 OR char_length(v_address) > 250 THEN
    RAISE EXCEPTION 'INVALID_INPUT: Delivery address must be between 4 and 250 characters.';
  END IF;

  IF char_length(v_city) < 2 OR char_length(v_city) > 100 THEN
    RAISE EXCEPTION 'INVALID_INPUT: City is required.';
  END IF;

  IF char_length(v_state) < 2 OR char_length(v_state) > 100 THEN
    RAISE EXCEPTION 'INVALID_INPUT: State or region is required.';
  END IF;

  IF char_length(v_postal) < 3 OR char_length(v_postal) > 24 THEN
    RAISE EXCEPTION 'INVALID_INPUT: Postal code is required.';
  END IF;

  IF v_payment_method NOT IN ('card_placeholder', 'cash_on_delivery') THEN
    RAISE EXCEPTION 'INVALID_INPUT: Unsupported payment method.';
  END IF;

  -- Pre-validate JSONB line item shapes before UUID/integer casts
  FOR v_elem IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    IF jsonb_typeof(v_elem) <> 'object' THEN
      RAISE EXCEPTION 'INVALID_INPUT: Malformed cart item payload.';
    END IF;
    v_raw_pid := btrim(COALESCE(v_elem ->> 'product_id', ''));
    v_raw_qty := btrim(COALESCE(v_elem ->> 'quantity', ''));

    IF v_raw_pid !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' THEN
      RAISE EXCEPTION 'UNAVAILABLE_PRODUCT: One or more items in your cart are invalid or unavailable.';
    END IF;

    IF v_raw_qty !~ '^[0-9]{1,3}$' THEN
      RAISE EXCEPTION 'INVALID_QUANTITY: Item quantities must be whole numbers between 1 and 99.';
    END IF;
  END LOOP;

  -- Idempotency check (prevents duplicate order creation on double-clicks/retries)
  IF v_idempotency_key IS NOT NULL THEN
    SELECT *
      INTO v_existing_order
      FROM public.orders o
     WHERE o.idempotency_key = v_idempotency_key
       AND (
         (v_user_id IS NOT NULL AND o.user_id = v_user_id)
         OR (v_user_id IS NULL AND o.user_id IS NULL AND lower(o.email) = v_email)
       );

    IF FOUND THEN
      SELECT COALESCE(
        jsonb_agg(
          jsonb_build_object(
            'id', oi.id,
            'product_id', oi.product_id,
            'product_slug', COALESCE(pr.slug, ''),
            'product_name', oi.product_name,
            'quantity', oi.quantity,
            'unit_price', oi.unit_price,
            'subtotal', oi.subtotal
          )
          ORDER BY oi.created_at ASC
        ),
        '[]'::jsonb
      )
        INTO v_existing_items
        FROM public.order_items oi
        LEFT JOIN public.products pr ON pr.id = oi.product_id
       WHERE oi.order_id = v_existing_order.id;

      RETURN jsonb_build_object(
        'id', v_existing_order.id,
        'order_number', v_existing_order.order_number,
        'user_id', v_existing_order.user_id,
        'email', v_existing_order.email,
        'phone', v_existing_order.phone,
        'shipping_name', v_existing_order.shipping_name,
        'shipping_address', v_existing_order.shipping_address,
        'shipping_city', v_existing_order.shipping_city,
        'shipping_state', v_existing_order.shipping_state,
        'shipping_postal_code', v_existing_order.shipping_postal_code,
        'shipping_country', v_existing_order.shipping_country,
        'subtotal', v_existing_order.subtotal,
        'delivery_fee', v_existing_order.delivery_fee,
        'total_amount', v_existing_order.total_amount,
        'payment_status', v_existing_order.payment_status,
        'order_status', v_existing_order.order_status,
        'payment_method', v_existing_order.payment_method,
        'created_at', v_existing_order.created_at,
        'items', v_existing_items
      );
    END IF;
  END IF;

  -- Consolidate quantities per product_id & lock product rows deterministically
  CREATE TEMP TABLE IF NOT EXISTS _checkout_req_items (
    product_id uuid PRIMARY KEY,
    quantity integer NOT NULL,
    product_name text NOT NULL,
    product_slug text NOT NULL,
    unit_price numeric(12, 2) NOT NULL,
    line_subtotal numeric(12, 2) NOT NULL
  ) ON COMMIT DROP;

  TRUNCATE TABLE _checkout_req_items;

  FOR v_rec IN
    SELECT
      (elem ->> 'product_id')::uuid AS pid,
      SUM((elem ->> 'quantity')::integer)::integer AS qty
    FROM jsonb_array_elements(p_items) AS elem
    GROUP BY (elem ->> 'product_id')::uuid
    ORDER BY (elem ->> 'product_id')::uuid ASC
  LOOP
    IF v_rec.qty IS NULL OR v_rec.qty <= 0 OR v_rec.qty > 99 THEN
      RAISE EXCEPTION 'INVALID_QUANTITY: Item quantities must be between 1 and 99.';
    END IF;

    SELECT *
      INTO v_product
      FROM public.products p
     WHERE p.id = v_rec.pid
     FOR UPDATE;

    IF NOT FOUND OR NOT v_product.is_active THEN
      RAISE EXCEPTION 'UNAVAILABLE_PRODUCT: One or more items in your cart are no longer available.';
    END IF;

    IF v_product.stock_quantity <= 0 THEN
      RAISE EXCEPTION 'OUT_OF_STOCK: "%" is currently out of stock.', v_product.name;
    END IF;

    IF v_product.stock_quantity < v_rec.qty THEN
      RAISE EXCEPTION 'INSUFFICIENT_STOCK: Only % unit(s) of "%" are available.', v_product.stock_quantity, v_product.name;
    END IF;

    v_line_subtotal := ROUND((v_product.price * v_rec.qty)::numeric, 2);
    v_subtotal := v_subtotal + v_line_subtotal;

    INSERT INTO _checkout_req_items (
      product_id, quantity, product_name, product_slug, unit_price, line_subtotal
    ) VALUES (
      v_product.id, v_rec.qty, v_product.name, v_product.slug, v_product.price, v_line_subtotal
    );
  END LOOP;

  SELECT COUNT(*) INTO v_req_count FROM _checkout_req_items;
  IF v_req_count = 0 THEN
    RAISE EXCEPTION 'EMPTY_CART: Your shopping cart is empty.';
  END IF;

  -- Authoritative server-side delivery & total calculation
  v_subtotal := ROUND(v_subtotal, 2);
  v_delivery_fee := CASE WHEN v_subtotal >= 150.00 THEN 0.00 ELSE 12.00 END;
  v_total_amount := ROUND((v_subtotal + v_delivery_fee)::numeric, 2);

  -- Generate hashed guest access token for anonymous confirmation receipt
  IF v_user_id IS NULL THEN
    v_guest_token := encode(gen_random_bytes(24), 'hex');
    v_guest_token_hash := encode(digest(v_guest_token, 'sha256'), 'hex');
  END IF;

  INSERT INTO public.orders (
    user_id,
    email,
    phone,
    shipping_name,
    shipping_address,
    shipping_city,
    shipping_state,
    shipping_postal_code,
    shipping_country,
    subtotal,
    delivery_fee,
    total_amount,
    payment_status,
    order_status,
    payment_method,
    idempotency_key,
    guest_token_hash
  ) VALUES (
    v_user_id,
    v_email,
    v_phone,
    v_name,
    v_address,
    v_city,
    v_state,
    v_postal,
    v_country,
    v_subtotal,
    v_delivery_fee,
    v_total_amount,
    'pending',
    'pending',
    v_payment_method,
    v_idempotency_key,
    v_guest_token_hash
  )
  RETURNING * INTO v_order;

  -- Snapshot order items and decrement stock atomically
  FOR v_rec IN SELECT * FROM _checkout_req_items LOOP
    WITH inserted_item AS (
      INSERT INTO public.order_items (
        order_id, product_id, product_name, quantity, unit_price, subtotal
      ) VALUES (
        v_order.id, v_rec.product_id, v_rec.product_name, v_rec.quantity, v_rec.unit_price, v_rec.line_subtotal
      )
      RETURNING id, product_id, product_name, quantity, unit_price, subtotal
    )
    SELECT v_items_json || jsonb_build_object(
      'id', ii.id,
      'product_id', ii.product_id,
      'product_slug', v_rec.product_slug,
      'product_name', ii.product_name,
      'quantity', ii.quantity,
      'unit_price', ii.unit_price,
      'subtotal', ii.subtotal
    )
      INTO v_items_json
      FROM inserted_item ii;

    UPDATE public.products
       SET stock_quantity = stock_quantity - v_rec.quantity
     WHERE id = v_rec.product_id;
  END LOOP;

  -- Clear authenticated user's DB cart on successful checkout
  IF v_user_id IS NOT NULL THEN
    DELETE FROM public.cart_items ci
     USING public.carts c
     WHERE ci.cart_id = c.id
       AND c.user_id = v_user_id;
  END IF;

  RETURN jsonb_build_object(
    'id', v_order.id,
    'order_number', v_order.order_number,
    'user_id', v_order.user_id,
    'email', v_order.email,
    'phone', v_order.phone,
    'shipping_name', v_order.shipping_name,
    'shipping_address', v_order.shipping_address,
    'shipping_city', v_order.shipping_city,
    'shipping_state', v_order.shipping_state,
    'shipping_postal_code', v_order.shipping_postal_code,
    'shipping_country', v_order.shipping_country,
    'subtotal', v_order.subtotal,
    'delivery_fee', v_order.delivery_fee,
    'total_amount', v_order.total_amount,
    'payment_status', v_order.payment_status,
    'order_status', v_order.order_status,
    'payment_method', v_order.payment_method,
    'created_at', v_order.created_at,
    'guest_access_token', v_guest_token,
    'items', v_items_json
  );
END;
$$;

-- 4. Prevent deactivated users from submitting/editing reviews directly via Supabase RLS
CREATE OR REPLACE FUNCTION public.validate_review_ownership()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_valid_order_id uuid;
  v_clean_comment text;
  v_user_is_active boolean := true;
  v_is_privileged_db boolean :=
    COALESCE(auth.role(), '') = 'service_role'
    OR current_user IN ('postgres', 'supabase_admin');
  v_caller_is_admin boolean := public.is_admin();
BEGIN
  IF NOT v_is_privileged_db AND auth.uid() IS NOT NULL THEN
    SELECT COALESCE(p.is_active, true)
      INTO v_user_is_active
      FROM public.profiles p
     WHERE p.id = auth.uid();

    IF v_user_is_active = false THEN
      RAISE EXCEPTION 'FORBIDDEN: Deactivated accounts cannot submit or modify reviews.';
    END IF;
  END IF;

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
