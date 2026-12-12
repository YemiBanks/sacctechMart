-- ============================================================================
-- SactechMart Initial PostgreSQL Schema, Constraints, Indexes, Triggers & RLS
-- Target: Supabase (PostgreSQL 15+)
-- ============================================================================

-- Ensure UUID generation is available
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ============================================================================
-- 1. UTILITY FUNCTIONS & SEQUENCES
-- ============================================================================

-- Sequence for human-readable unique order numbers (e.g. STM-2026-001001)
CREATE SEQUENCE IF NOT EXISTS public.order_number_seq START WITH 1001 INCREMENT BY 1;

CREATE OR REPLACE FUNCTION public.generate_order_number()
RETURNS text
LANGUAGE plpgsql
AS $$
BEGIN
  RETURN 'STM-' || to_char(timezone('UTC', now()), 'YYYY') || '-' || lpad(nextval('public.order_number_seq')::text, 6, '0');
END;
$$;

-- Trigger helper to keep updated_at current on row modifications
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- ============================================================================
-- 2. TABLES & CONSTRAINTS
-- ============================================================================

-- 2.1 profiles (1:1 with auth.users)
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  first_name text NOT NULL DEFAULT '' CHECK (char_length(first_name) <= 100),
  last_name text NOT NULL DEFAULT '' CHECK (char_length(last_name) <= 100),
  phone text CHECK (phone IS NULL OR char_length(btrim(phone)) BETWEEN 7 AND 32),
  avatar_url text CHECK (avatar_url IS NULL OR avatar_url ~* '^https?://'),
  role text NOT NULL DEFAULT 'customer' CHECK (role IN ('customer', 'admin')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 2.2 categories
CREATE TABLE IF NOT EXISTS public.categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 2 AND 120),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  description text NOT NULL DEFAULT '',
  image_url text CHECK (image_url IS NULL OR char_length(btrim(image_url)) > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 2.3 products
CREATE TABLE IF NOT EXISTS public.products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  category_id uuid NOT NULL REFERENCES public.categories(id) ON DELETE RESTRICT,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 2 AND 180),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  description text NOT NULL DEFAULT '',
  price numeric(12, 2) NOT NULL CHECK (price >= 0),
  compare_at_price numeric(12, 2) CHECK (compare_at_price IS NULL OR compare_at_price >= price),
  stock_quantity integer NOT NULL DEFAULT 0 CHECK (stock_quantity >= 0),
  sku text NOT NULL UNIQUE CHECK (char_length(btrim(sku)) BETWEEN 2 AND 64),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 2.4 product_images
CREATE TABLE IF NOT EXISTS public.product_images (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  image_url text NOT NULL CHECK (char_length(btrim(image_url)) > 0),
  alt_text text NOT NULL DEFAULT '' CHECK (char_length(alt_text) <= 255),
  display_order integer NOT NULL DEFAULT 0 CHECK (display_order >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 2.5 carts (supports authenticated user_id or guest session_id)
CREATE TABLE IF NOT EXISTS public.carts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  session_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_carts_owner_present CHECK (
    user_id IS NOT NULL
    OR (session_id IS NOT NULL AND char_length(btrim(session_id)) >= 16)
  )
);

-- 2.6 cart_items
CREATE TABLE IF NOT EXISTS public.cart_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cart_id uuid NOT NULL REFERENCES public.carts(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  quantity integer NOT NULL CHECK (quantity > 0 AND quantity <= 99),
  price_at_addition numeric(12, 2) NOT NULL CHECK (price_at_addition >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_cart_items_cart_product UNIQUE (cart_id, product_id)
);

-- 2.7 orders (supports both guest and registered customers)
CREATE TABLE IF NOT EXISTS public.orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_number text NOT NULL UNIQUE DEFAULT public.generate_order_number(),
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  email text NOT NULL CHECK (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  phone text NOT NULL CHECK (char_length(btrim(phone)) BETWEEN 7 AND 32),
  shipping_name text NOT NULL CHECK (char_length(btrim(shipping_name)) BETWEEN 2 AND 150),
  shipping_address text NOT NULL CHECK (char_length(btrim(shipping_address)) BETWEEN 4 AND 250),
  shipping_city text NOT NULL CHECK (char_length(btrim(shipping_city)) BETWEEN 2 AND 100),
  shipping_state text NOT NULL CHECK (char_length(btrim(shipping_state)) BETWEEN 2 AND 100),
  shipping_postal_code text NOT NULL CHECK (char_length(btrim(shipping_postal_code)) BETWEEN 3 AND 24),
  subtotal numeric(12, 2) NOT NULL CHECK (subtotal >= 0),
  delivery_fee numeric(12, 2) NOT NULL DEFAULT 0 CHECK (delivery_fee >= 0),
  total_amount numeric(12, 2) NOT NULL CHECK (total_amount = ROUND((subtotal + delivery_fee)::numeric, 2)),
  payment_status text NOT NULL DEFAULT 'pending' CHECK (payment_status IN ('pending', 'paid', 'failed', 'refunded')),
  order_status text NOT NULL DEFAULT 'pending' CHECK (order_status IN ('pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 2.8 order_items (immutable snapshot of product name & unit price at order time)
CREATE TABLE IF NOT EXISTS public.order_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
  product_name text NOT NULL CHECK (char_length(btrim(product_name)) > 0),
  quantity integer NOT NULL CHECK (quantity > 0),
  unit_price numeric(12, 2) NOT NULL CHECK (unit_price >= 0),
  subtotal numeric(12, 2) NOT NULL CHECK (subtotal = ROUND((unit_price * quantity)::numeric, 2)),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 2.9 reviews
CREATE TABLE IF NOT EXISTS public.reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  order_id uuid REFERENCES public.orders(id) ON DELETE SET NULL,
  rating smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment text NOT NULL CHECK (char_length(btrim(comment)) BETWEEN 5 AND 2000),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_reviews_product_user UNIQUE (product_id, user_id)
);

-- ============================================================================
-- 3. INDEXES
-- ============================================================================

-- Categories & Products
CREATE INDEX IF NOT EXISTS idx_products_category_id ON public.products (category_id);
CREATE INDEX IF NOT EXISTS idx_products_active_created_at ON public.products (is_active, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_product_images_product_order ON public.product_images (product_id, display_order ASC);

-- Carts & Cart Items
CREATE UNIQUE INDEX IF NOT EXISTS uq_carts_user_id ON public.carts (user_id) WHERE user_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_carts_session_id ON public.carts (session_id) WHERE session_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_cart_items_cart_id ON public.cart_items (cart_id);
CREATE INDEX IF NOT EXISTS idx_cart_items_product_id ON public.cart_items (product_id);

-- Orders & Order Items
CREATE INDEX IF NOT EXISTS idx_orders_user_id_created_at ON public.orders (user_id, created_at DESC) WHERE user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_orders_email_lower ON public.orders (lower(email));
CREATE INDEX IF NOT EXISTS idx_orders_status ON public.orders (order_status, payment_status);
CREATE INDEX IF NOT EXISTS idx_order_items_order_id ON public.order_items (order_id);
CREATE INDEX IF NOT EXISTS idx_order_items_product_id ON public.order_items (product_id);

-- Reviews
CREATE INDEX IF NOT EXISTS idx_reviews_product_id_created_at ON public.reviews (product_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_reviews_user_id ON public.reviews (user_id);

-- ============================================================================
-- 4. SECURITY & INTEGRITY TRIGGERS
-- ============================================================================

-- Keep updated_at timestamps accurate
CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER trg_categories_updated_at
  BEFORE UPDATE ON public.categories
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER trg_products_updated_at
  BEFORE UPDATE ON public.products
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER trg_carts_updated_at
  BEFORE UPDATE ON public.carts
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER trg_cart_items_updated_at
  BEFORE UPDATE ON public.cart_items
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER trg_orders_updated_at
  BEFORE UPDATE ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER trg_reviews_updated_at
  BEFORE UPDATE ON public.reviews
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Automatically provision a profile row when a new Supabase auth user signs up
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, first_name, last_name, avatar_url)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data ->> 'first_name', ''),
    COALESCE(NEW.raw_user_meta_data ->> 'last_name', ''),
    NULLIF(NEW.raw_user_meta_data ->> 'avatar_url', '')
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- Prevent non-admin callers from escalating their own profile role
CREATE OR REPLACE FUNCTION public.prevent_profile_role_escalation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.role IS DISTINCT FROM OLD.role THEN
    IF COALESCE(auth.role(), '') <> 'service_role' AND current_user NOT IN ('postgres', 'supabase_admin') THEN
      RAISE EXCEPTION 'Unauthorized attempt to modify profile role.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_profiles_prevent_role_escalation
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.prevent_profile_role_escalation();

-- Enforce authoritative product price & availability when adding/updating cart_items
CREATE OR REPLACE FUNCTION public.sync_cart_item_price()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_price numeric(12, 2);
  v_stock integer;
  v_active boolean;
BEGIN
  SELECT price, stock_quantity, is_active
    INTO v_price, v_stock, v_active
    FROM public.products
   WHERE id = NEW.product_id;

  IF NOT FOUND OR NOT v_active THEN
    RAISE EXCEPTION 'Product is unavailable.';
  END IF;

  IF v_stock < NEW.quantity THEN
    RAISE EXCEPTION 'Requested quantity (%) exceeds available stock (%).', NEW.quantity, v_stock;
  END IF;

  -- Never trust client-supplied price_at_addition
  NEW.price_at_addition = v_price;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_cart_items_sync_price
  BEFORE INSERT OR UPDATE OF product_id, quantity ON public.cart_items
  FOR EACH ROW EXECUTE FUNCTION public.sync_cart_item_price();

-- Verify review order_id belongs to the reviewing user and includes the reviewed product
CREATE OR REPLACE FUNCTION public.validate_review_ownership()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.order_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1
        FROM public.orders o
        JOIN public.order_items oi ON oi.order_id = o.id
       WHERE o.id = NEW.order_id
         AND o.user_id = NEW.user_id
         AND oi.product_id = NEW.product_id
    ) THEN
      RAISE EXCEPTION 'Referenced order does not belong to this user or does not contain this product.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_reviews_validate_ownership
  BEFORE INSERT OR UPDATE OF order_id, product_id ON public.reviews
  FOR EACH ROW EXECUTE FUNCTION public.validate_review_ownership();

-- Helper function to check admin role without recursive RLS lookups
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
  );
$$;

-- ============================================================================
-- 5. ROW LEVEL SECURITY (RLS) POLICIES
-- ============================================================================

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_images ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.carts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cart_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reviews ENABLE ROW LEVEL SECURITY;

-- 5.1 profiles
CREATE POLICY "Users can view own profile"
  ON public.profiles FOR SELECT
  USING (auth.uid() = id OR public.is_admin());

CREATE POLICY "Users can insert own profile"
  ON public.profiles FOR INSERT
  WITH CHECK (auth.uid() = id);

CREATE POLICY "Users can update own profile"
  ON public.profiles FOR UPDATE
  USING (auth.uid() = id OR public.is_admin())
  WITH CHECK (auth.uid() = id OR public.is_admin());

CREATE POLICY "Admins can delete profiles"
  ON public.profiles FOR DELETE
  USING (public.is_admin());

-- 5.2 categories (public read, admin write)
CREATE POLICY "Categories are publicly readable"
  ON public.categories FOR SELECT
  USING (true);

CREATE POLICY "Admins can insert categories"
  ON public.categories FOR INSERT
  WITH CHECK (public.is_admin());

CREATE POLICY "Admins can update categories"
  ON public.categories FOR UPDATE
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY "Admins can delete categories"
  ON public.categories FOR DELETE
  USING (public.is_admin());

-- 5.3 products (active products publicly readable, admin manages all)
CREATE POLICY "Active products are publicly readable"
  ON public.products FOR SELECT
  USING (is_active = true OR public.is_admin());

CREATE POLICY "Admins can insert products"
  ON public.products FOR INSERT
  WITH CHECK (public.is_admin());

CREATE POLICY "Admins can update products"
  ON public.products FOR UPDATE
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY "Admins can delete products"
  ON public.products FOR DELETE
  USING (public.is_admin());

-- 5.4 product_images (public read for active products, admin write)
CREATE POLICY "Product images for active products are publicly readable"
  ON public.product_images FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.products p
       WHERE p.id = product_id AND p.is_active = true
    )
    OR public.is_admin()
  );

CREATE POLICY "Admins can insert product images"
  ON public.product_images FOR INSERT
  WITH CHECK (public.is_admin());

CREATE POLICY "Admins can update product images"
  ON public.product_images FOR UPDATE
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY "Admins can delete product images"
  ON public.product_images FOR DELETE
  USING (public.is_admin());

-- 5.5 carts (authenticated owner only; guest carts mediated by backend service_role)
CREATE POLICY "Users can view own carts"
  ON public.carts FOR SELECT
  USING ((auth.uid() IS NOT NULL AND auth.uid() = user_id) OR public.is_admin());

CREATE POLICY "Users can create own cart"
  ON public.carts FOR INSERT
  WITH CHECK (auth.uid() IS NOT NULL AND auth.uid() = user_id);

CREATE POLICY "Users can update own cart"
  ON public.carts FOR UPDATE
  USING ((auth.uid() IS NOT NULL AND auth.uid() = user_id) OR public.is_admin())
  WITH CHECK ((auth.uid() IS NOT NULL AND auth.uid() = user_id) OR public.is_admin());

CREATE POLICY "Users can delete own cart"
  ON public.carts FOR DELETE
  USING ((auth.uid() IS NOT NULL AND auth.uid() = user_id) OR public.is_admin());

-- 5.6 cart_items (scoped to parent cart ownership)
CREATE POLICY "Users can view own cart items"
  ON public.cart_items FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.carts c
       WHERE c.id = cart_id AND c.user_id = auth.uid()
    )
    OR public.is_admin()
  );

CREATE POLICY "Users can insert own cart items"
  ON public.cart_items FOR INSERT
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.carts c
       WHERE c.id = cart_id AND c.user_id = auth.uid()
    )
  );

CREATE POLICY "Users can update own cart items"
  ON public.cart_items FOR UPDATE
  USING (
    EXISTS (
      SELECT 1 FROM public.carts c
       WHERE c.id = cart_id AND c.user_id = auth.uid()
    )
    OR public.is_admin()
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.carts c
       WHERE c.id = cart_id AND c.user_id = auth.uid()
    )
    OR public.is_admin()
  );

CREATE POLICY "Users can delete own cart items"
  ON public.cart_items FOR DELETE
  USING (
    EXISTS (
      SELECT 1 FROM public.carts c
       WHERE c.id = cart_id AND c.user_id = auth.uid()
    )
    OR public.is_admin()
  );

-- 5.7 orders (customers read only their own; writes restricted to server service_role/admin)
CREATE POLICY "Users can view own orders"
  ON public.orders FOR SELECT
  USING ((auth.uid() IS NOT NULL AND auth.uid() = user_id) OR public.is_admin());

CREATE POLICY "Admins can insert orders"
  ON public.orders FOR INSERT
  WITH CHECK (public.is_admin());

CREATE POLICY "Admins can update orders"
  ON public.orders FOR UPDATE
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY "Admins can delete orders"
  ON public.orders FOR DELETE
  USING (public.is_admin());

-- 5.8 order_items (customers read only items for their own orders; writes restricted)
CREATE POLICY "Users can view own order items"
  ON public.order_items FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.orders o
       WHERE o.id = order_id
         AND ((auth.uid() IS NOT NULL AND o.user_id = auth.uid()) OR public.is_admin())
    )
  );

CREATE POLICY "Admins can insert order items"
  ON public.order_items FOR INSERT
  WITH CHECK (public.is_admin());

CREATE POLICY "Admins can update order items"
  ON public.order_items FOR UPDATE
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY "Admins can delete order items"
  ON public.order_items FOR DELETE
  USING (public.is_admin());

-- 5.9 reviews (customers can only view/manage their own rows on reviews table;
-- public product reviews are exposed safely via public_product_reviews view without user_id/order_id)
CREATE POLICY "Users can view own reviews"
  ON public.reviews FOR SELECT
  USING (auth.uid() = user_id OR public.is_admin());

CREATE POLICY "Users can insert own reviews"
  ON public.reviews FOR INSERT
  WITH CHECK (auth.uid() IS NOT NULL AND auth.uid() = user_id);

CREATE POLICY "Users can update own reviews"
  ON public.reviews FOR UPDATE
  USING (auth.uid() = user_id OR public.is_admin())
  WITH CHECK (auth.uid() = user_id OR public.is_admin());

CREATE POLICY "Users can delete own reviews"
  ON public.reviews FOR DELETE
  USING (auth.uid() = user_id OR public.is_admin());

-- Public read-only product review projection (masks private user_id and order_id)
CREATE OR REPLACE VIEW public.public_product_reviews AS
SELECT
  r.id,
  r.product_id,
  r.rating,
  r.comment,
  r.created_at,
  r.updated_at,
  COALESCE(NULLIF(btrim(p.first_name), ''), 'Verified Customer') AS reviewer_name,
  (r.order_id IS NOT NULL) AS verified_purchase
FROM public.reviews r
LEFT JOIN public.profiles p ON p.id = r.user_id;

GRANT SELECT ON public.public_product_reviews TO anon, authenticated;
