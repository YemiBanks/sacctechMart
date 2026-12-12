-- ============================================================================
-- SactechMart Database Verification Checks
-- Run in Supabase SQL Editor to verify tables, RLS, and constraints.
-- ============================================================================

-- 1. Confirm all 9 core tables exist and have RLS enabled
SELECT
  tablename,
  rowsecurity AS rls_enabled
FROM pg_tables
WHERE schemaname = 'public'
  AND tablename IN (
    'profiles',
    'categories',
    'products',
    'product_images',
    'carts',
    'cart_items',
    'orders',
    'order_items',
    'reviews'
  )
ORDER BY tablename;

-- 2. Inspect active RLS policies across SactechMart tables
SELECT
  tablename,
  policyname,
  cmd AS command
FROM pg_policies
WHERE schemaname = 'public'
ORDER BY tablename, policyname;

-- 3. Inspect indexes created for foreign keys and query paths
SELECT
  tablename,
  indexname
FROM pg_indexes
WHERE schemaname = 'public'
ORDER BY tablename, indexname;
