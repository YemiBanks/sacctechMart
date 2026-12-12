-- ============================================================================
-- SactechMart Phase 8: Modular Payment Transactions & Server Verification RPC
-- Target: Supabase (PostgreSQL 15+)
-- ============================================================================

-- 1. Payment transactions audit & idempotency ledger
CREATE TABLE IF NOT EXISTS public.payment_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider IN ('paystack', 'sandbox')),
  reference text NOT NULL UNIQUE CHECK (char_length(btrim(reference)) BETWEEN 4 AND 255),
  idempotency_key text UNIQUE,
  expected_amount numeric(12, 2) NOT NULL CHECK (expected_amount >= 0),
  currency text NOT NULL DEFAULT 'USD' CHECK (currency ~ '^[A-Z]{3}$'),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'failed', 'cancelled', 'refunded')),
  provider_session_id text,
  provider_payment_intent_id text,
  failure_reason text,
  verified_at timestamptz,
  raw_metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_payment_transactions_order_id
  ON public.payment_transactions (order_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_payment_transactions_status
  ON public.payment_transactions (status);

DROP TRIGGER IF EXISTS trg_payment_transactions_updated_at ON public.payment_transactions;
CREATE TRIGGER trg_payment_transactions_updated_at
  BEFORE UPDATE ON public.payment_transactions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.payment_transactions ENABLE ROW LEVEL SECURITY;

-- Users can only inspect payment records tied to their own orders; all writes are server/admin only
CREATE POLICY "Users can view own order payment transactions"
  ON public.payment_transactions FOR SELECT
  USING (
    EXISTS (
      SELECT 1
        FROM public.orders o
       WHERE o.id = order_id
         AND ((auth.uid() IS NOT NULL AND o.user_id = auth.uid()) OR public.is_admin())
    )
  );

CREATE POLICY "Admins can manage payment transactions"
  ON public.payment_transactions FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- 2. Atomic server-only payment verification & order update RPC
--    Invoked strictly by the backend server (service_role) after provider verification.
CREATE OR REPLACE FUNCTION public.apply_verified_payment_result(
  p_order_id uuid,
  p_reference text,
  p_provider text,
  p_verified_status text,
  p_verified_amount numeric(12, 2),
  p_verified_currency text,
  p_provider_session_id text DEFAULT NULL,
  p_provider_payment_intent_id text DEFAULT NULL,
  p_failure_reason text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_tx public.payment_transactions%ROWTYPE;
  v_norm_currency text := upper(btrim(COALESCE(p_verified_currency, 'USD')));
  v_norm_status text := lower(btrim(COALESCE(p_verified_status, 'failed')));
  v_next_order_status text;
  v_next_payment_status text;
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role' AND current_user NOT IN ('postgres', 'supabase_admin') THEN
    RAISE EXCEPTION 'FORBIDDEN: Payment verification must execute on the server.';
  END IF;

  SELECT *
    INTO v_order
    FROM public.orders
   WHERE id = p_order_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'ORDER_NOT_FOUND: Order does not exist.';
  END IF;

  SELECT *
    INTO v_tx
    FROM public.payment_transactions
   WHERE reference = p_reference
     AND order_id = p_order_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'INVALID_REFERENCE: Payment reference does not match this order.';
  END IF;

  -- Idempotency: if order is already paid, never downgrade or double-process
  IF v_order.payment_status = 'paid' OR v_tx.status = 'paid' THEN
    RETURN jsonb_build_object(
      'already_processed', true,
      'order_id', v_order.id,
      'order_number', v_order.order_number,
      'order_status', v_order.order_status,
      'payment_status', v_order.payment_status,
      'reference', v_tx.reference
    );
  END IF;

  -- Verify currency and amount strictly for paid confirmations
  IF v_norm_status = 'paid' THEN
    IF v_norm_currency <> upper(v_tx.currency) THEN
      RAISE EXCEPTION 'CURRENCY_MISMATCH: Verified currency (%) does not match expected (%).', v_norm_currency, v_tx.currency;
    END IF;

    IF ROUND(p_verified_amount, 2) <> ROUND(v_order.total_amount, 2) THEN
      RAISE EXCEPTION 'AMOUNT_MISMATCH: Verified amount (%) does not match order total (%).', p_verified_amount, v_order.total_amount;
    END IF;

    v_next_payment_status := 'paid';
    v_next_order_status := CASE
      WHEN v_order.order_status = 'pending' THEN 'processing'
      ELSE v_order.order_status
    END;
  ELSIF v_norm_status = 'cancelled' THEN
    v_next_payment_status := CASE
      WHEN v_order.payment_status = 'failed' THEN 'failed'
      ELSE 'pending'
    END;
    v_next_order_status := v_order.order_status;
  ELSE
    v_next_payment_status := 'failed';
    v_next_order_status := v_order.order_status;
  END IF;

  UPDATE public.payment_transactions
     SET status = v_norm_status,
         provider_session_id = COALESCE(p_provider_session_id, provider_session_id),
         provider_payment_intent_id = COALESCE(p_provider_payment_intent_id, provider_payment_intent_id),
         failure_reason = p_failure_reason,
         verified_at = CASE WHEN v_norm_status = 'paid' THEN now() ELSE verified_at END
   WHERE id = v_tx.id;

  UPDATE public.orders
     SET payment_status = v_next_payment_status,
         order_status = v_next_order_status
   WHERE id = v_order.id;

  RETURN jsonb_build_object(
    'already_processed', false,
    'order_id', v_order.id,
    'order_number', v_order.order_number,
    'order_status', v_next_order_status,
    'payment_status', v_next_payment_status,
    'reference', v_tx.reference
  );
END;
$$;

REVOKE ALL ON FUNCTION public.apply_verified_payment_result(uuid, text, text, text, numeric, text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.apply_verified_payment_result(uuid, text, text, text, numeric, text, text, text, text) TO service_role;
