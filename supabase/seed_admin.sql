-- ============================================================================
-- SactechMart Secure Admin Promotion Helper
-- ============================================================================
-- Instructions:
-- 1. Ensure migrations 0001 through 0005 have been executed in Supabase SQL Editor.
-- 2. Register a normal user account in the app at /register (for example:
--    admin@sactechmart.test) or create the user in Supabase Authentication -> Users.
--    Never hardcode passwords inside application code or SQL files.
-- 3. Replace the email below and run this statement in the Supabase SQL Editor
--    (which executes with privileged database permissions):

SELECT public.promote_user_to_admin('admin@sactechmart.test');

-- Alternative direct SQL update (if running directly in Supabase SQL Editor):
-- UPDATE public.profiles p
--    SET role = 'admin',
--        is_active = true,
--        updated_at = now()
--   FROM auth.users u
--  WHERE u.id = p.id
--    AND lower(u.email) = lower('admin@sactechmart.test');
