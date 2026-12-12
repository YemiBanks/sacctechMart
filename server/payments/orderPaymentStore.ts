import crypto from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../../src/types/database';
import type {
  CheckoutCustomerInput,
  CheckoutPaymentMethod,
  OrderLineItem,
  OrderRecord,
  OrderStatus,
  PaymentStatus,
  Product,
} from '../../src/types/store';
import { buildAuthoritativeLocalOrder } from '../../src/utils/orderHelpers';
import { FALLBACK_CATALOG_ITEMS } from '../data/catalogSnapshot';
import type {
  PaymentProviderName,
  PaymentTransactionRecord,
  PaymentTransactionStatus,
  VerifiedProviderOutcome,
} from './types';
import {
  PaymentVerificationError,
  verifyAndApplyPaymentOutcome,
  type VerificationApplyResult,
} from './verificationCore';

export interface CallerIdentity {
  userId: string | null;
  guestToken: string | null;
}

function getSupabaseServerCredentials(): { url: string; serviceRoleKey: string } | null {
  const url =
    process.env.SUPABASE_URL?.trim() || process.env.VITE_SUPABASE_URL?.trim() || '';
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || '';
  if (!url || !serviceRoleKey) return null;
  return { url, serviceRoleKey };
}

let cachedAdminClient: SupabaseClient<Database> | null = null;

export function isSupabaseServerConfigured(): boolean {
  return getSupabaseServerCredentials() !== null;
}

export function getSupabaseAdminClient(): SupabaseClient<Database> | null {
  const creds = getSupabaseServerCredentials();
  if (!creds) return null;
  if (!cachedAdminClient) {
    cachedAdminClient = createClient<Database>(creds.url, creds.serviceRoleKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });
  }
  return cachedAdminClient;
}

function hashGuestToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

function constantTimeHexMatch(aHex: string, bHex: string): boolean {
  if (!aHex || !bHex || aHex.length !== bHex.length) return false;
  return crypto.timingSafeEqual(Buffer.from(aHex, 'utf8'), Buffer.from(bHex, 'utf8'));
}

function toCents(amount: number | string | null | undefined): number {
  if (amount === null || amount === undefined) return 0;
  return Math.round(Number(amount) * 100);
}

// ============================================================================
// Server Fallback Store (used when Supabase service-role credentials aren't set)
// ============================================================================

interface StoredFallbackOrder {
  order: OrderRecord;
  idempotencyKey: string;
  guestTokenHash: string | null;
}

const fallbackCatalogStock = new Map<string, number>(
  FALLBACK_CATALOG_ITEMS.map((item) => [item.id, item.stockQuantity]),
);
const fallbackOrders = new Map<string, StoredFallbackOrder>();
const fallbackTransactionsByReference = new Map<string, PaymentTransactionRecord>();
const fallbackTransactionsByIdempotency = new Map<string, PaymentTransactionRecord>();
let fallbackOrderSequence = 100001;

function getFallbackCatalogById(): Map<string, Product> {
  const map = new Map<string, Product>();
  for (const item of FALLBACK_CATALOG_ITEMS) {
    const liveStock = fallbackCatalogStock.get(item.id) ?? item.stockQuantity;
    map.set(item.id, {
      id: item.id,
      slug: item.slug,
      sku: item.sku,
      name: item.name,
      categorySlug: item.categorySlug,
      categoryName: item.categoryName,
      shortDescription: item.name,
      description: item.name,
      priceCents: item.priceCents,
      compareAtPriceCents: item.compareAtPriceCents,
      stockQuantity: liveStock,
      imageUrl: '',
      images: [],
      variants: item.variants,
      ratingAverage: 0,
      reviewCount: 0,
      featured: false,
      createdAt: new Date(0).toISOString(),
      specs: [],
      reviews: [],
    });
  }
  return map;
}

export function getFallbackCatalogStockSnapshot(): Record<string, number> {
  const snapshot: Record<string, number> = {};
  fallbackCatalogStock.forEach((stock, id) => {
    snapshot[id] = stock;
  });
  return snapshot;
}

export function createFallbackOrder(params: {
  items: Array<{ productId: string; quantity: number; variant?: string }>;
  customer: CheckoutCustomerInput;
  userId: string | null;
  idempotencyKey: string;
}): {
  order: OrderRecord;
  updatedStock: Record<string, number>;
} {
  const existingOrders = Array.from(fallbackOrders.values()).map((entry) => ({
    ...entry.order,
    idempotencyKey: entry.idempotencyKey,
  }));

  const built = buildAuthoritativeLocalOrder({
    requestedItems: params.items,
    catalogById: getFallbackCatalogById(),
    customer: params.customer,
    userId: params.userId,
    idempotencyKey: params.idempotencyKey,
    existingOrders,
    nextSequenceNumber: fallbackOrderSequence,
  });

  if (!built.deduplicated) {
    fallbackOrderSequence += 1;
    built.updatedStockByProductId.forEach((nextStock, productId) => {
      fallbackCatalogStock.set(productId, Math.max(0, nextStock));
    });

    const rawGuestToken = built.order.guestAccessToken || null;
    const { idempotencyKey: usedKey, ...cleanOrder } = built.order;
    fallbackOrders.set(cleanOrder.id, {
      order: cleanOrder,
      idempotencyKey: usedKey,
      guestTokenHash: rawGuestToken ? hashGuestToken(rawGuestToken) : null,
    });
  }

  return {
    order: built.order,
    updatedStock: getFallbackCatalogStockSnapshot(),
  };
}

export function listFallbackOrdersForUser(userId: string): OrderRecord[] {
  const results: OrderRecord[] = [];
  for (const entry of fallbackOrders.values()) {
    if (!entry.order.isGuest && entry.order.userId === userId) {
      results.push({ ...entry.order, guestAccessToken: undefined });
    }
  }
  return results.sort(
    (a, b) => new Date(b.placedAt).getTime() - new Date(a.placedAt).getTime(),
  );
}

// ============================================================================
// Unified Caller Extraction & Order Authorization
// ============================================================================

export async function extractCallerIdentity(headers: {
  authorization?: string | string[];
  'x-guest-token'?: string | string[];
}): Promise<CallerIdentity> {
  const rawAuth = Array.isArray(headers.authorization)
    ? headers.authorization[0]
    : headers.authorization;
  const rawGuest = Array.isArray(headers['x-guest-token'])
    ? headers['x-guest-token'][0]
    : headers['x-guest-token'];

  const guestToken = rawGuest?.trim() || null;
  let userId: string | null = null;

  if (rawAuth && rawAuth.toLowerCase().startsWith('bearer ')) {
    const jwt = rawAuth.slice(7).trim();
    const admin = getSupabaseAdminClient();
    if (admin && jwt) {
      const { data, error } = await admin.auth.getUser(jwt);
      if (!error && data?.user?.id) {
        userId = data.user.id;
      }
    }
  }

  return { userId, guestToken };
}

interface SupabaseOrderWithItems {
  id: string;
  order_number: string;
  user_id: string | null;
  email: string;
  phone: string;
  shipping_name: string;
  shipping_address: string;
  shipping_city: string;
  shipping_state: string;
  shipping_postal_code: string;
  shipping_country: string;
  subtotal: number;
  delivery_fee: number;
  total_amount: number;
  payment_status: PaymentStatus;
  order_status: OrderStatus;
  payment_method: string;
  guest_token_hash: string | null;
  created_at: string;
  order_items: Array<{
    id: string;
    product_id: string;
    product_name: string;
    quantity: number;
    unit_price: number;
    subtotal: number;
  }> | null;
}

function mapSupabaseOrderWithItems(row: SupabaseOrderWithItems): OrderRecord {
  const items: OrderLineItem[] = (row.order_items ?? []).map((item) => ({
    id: item.id,
    productId: item.product_id,
    productSlug: '',
    name: item.product_name,
    variant: 'Standard',
    unitPriceCents: toCents(item.unit_price),
    quantity: item.quantity,
  }));

  return {
    id: row.id,
    orderNumber: row.order_number,
    userId: row.user_id,
    placedAt: row.created_at,
    status: row.order_status,
    paymentStatus: row.payment_status,
    paymentMethod: (row.payment_method === 'cash_on_delivery'
      ? 'cash_on_delivery'
      : 'card_placeholder') as CheckoutPaymentMethod,
    customerName: row.shipping_name,
    customerEmail: row.email,
    customerPhone: row.phone,
    isGuest: row.user_id === null,
    shippingAddress: {
      line1: row.shipping_address,
      city: row.shipping_city,
      state: row.shipping_state,
      postalCode: row.shipping_postal_code,
      country: row.shipping_country || 'United States',
    },
    subtotalCents: toCents(row.subtotal),
    shippingCents: toCents(row.delivery_fee),
    totalCents: toCents(row.total_amount),
    items,
  };
}

export async function fetchAuthorizedOrder(
  orderIdOrNumber: string,
  caller: CallerIdentity,
): Promise<OrderRecord> {
  const cleanId = orderIdOrNumber.trim();
  const admin = getSupabaseAdminClient();

  if (admin) {
    const isUuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        cleanId,
      );

    let query = admin
      .from('orders')
      .select(
        'id, order_number, user_id, email, phone, shipping_name, shipping_address, shipping_city, shipping_state, shipping_postal_code, shipping_country, subtotal, delivery_fee, total_amount, payment_status, order_status, payment_method, guest_token_hash, created_at, order_items(id, product_id, product_name, quantity, unit_price, subtotal)',
      );

    query = isUuid ? query.eq('id', cleanId) : query.eq('order_number', cleanId);
    const { data, error } = await query.maybeSingle();

    if (error) {
      console.error('[fetchAuthorizedOrder]', error.message);
      throw new PaymentVerificationError('ORDER_LOOKUP_FAILED', 'Unable to load order details.', 500);
    }
    if (!data) {
      throw new PaymentVerificationError('ORDER_NOT_FOUND', 'Order was not found.', 404);
    }

    const row = data as unknown as SupabaseOrderWithItems;
    const isOwner = Boolean(row.user_id && caller.userId && row.user_id === caller.userId);
    const isGuestAuthorized = Boolean(
      !row.user_id &&
        row.guest_token_hash &&
        caller.guestToken &&
        constantTimeHexMatch(hashGuestToken(caller.guestToken), row.guest_token_hash),
    );

    if (!isOwner && !isGuestAuthorized) {
      throw new PaymentVerificationError(
        'FORBIDDEN',
        'You are not authorized to access or pay for this order.',
        403,
      );
    }

    return mapSupabaseOrderWithItems(row);
  }

  // Fallback server store
  let found: StoredFallbackOrder | undefined = fallbackOrders.get(cleanId);
  if (!found) {
    for (const candidate of fallbackOrders.values()) {
      if (candidate.order.orderNumber === cleanId) {
        found = candidate;
        break;
      }
    }
  }

  if (!found) {
    throw new PaymentVerificationError('ORDER_NOT_FOUND', 'Order was not found.', 404);
  }

  const isOwner = Boolean(
    !found.order.isGuest && found.order.userId && caller.userId === found.order.userId,
  );
  const isGuestAuthorized = Boolean(
    found.order.isGuest &&
      found.guestTokenHash &&
      caller.guestToken &&
      constantTimeHexMatch(hashGuestToken(caller.guestToken), found.guestTokenHash),
  );

  if (!isOwner && !isGuestAuthorized) {
    throw new PaymentVerificationError(
      'FORBIDDEN',
      'You are not authorized to access or pay for this order.',
      403,
    );
  }

  return { ...found.order, guestAccessToken: undefined };
}

export async function fetchOrderInternal(orderId: string): Promise<OrderRecord | null> {
  const cleanId = orderId.trim();
  const isUuid =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      cleanId,
    );
  const admin = getSupabaseAdminClient();
  if (admin) {
    if (!isUuid) return null;
    const { data, error } = await admin
      .from('orders')
      .select(
        'id, order_number, user_id, email, phone, shipping_name, shipping_address, shipping_city, shipping_state, shipping_postal_code, shipping_country, subtotal, delivery_fee, total_amount, payment_status, order_status, payment_method, guest_token_hash, created_at, order_items(id, product_id, product_name, quantity, unit_price, subtotal)',
      )
      .eq('id', cleanId)
      .maybeSingle();
    if (error || !data) return null;
    return mapSupabaseOrderWithItems(data as unknown as SupabaseOrderWithItems);
  }

  const entry = fallbackOrders.get(cleanId);
  return entry ? { ...entry.order, guestAccessToken: undefined } : null;
}

// ============================================================================
// Payment Transaction Ledger Operations
// ============================================================================

interface SupabaseTxRow {
  id: string;
  order_id: string;
  provider: PaymentProviderName;
  reference: string;
  idempotency_key: string | null;
  expected_amount: number;
  currency: string;
  status: PaymentTransactionStatus;
  provider_session_id: string | null;
  provider_payment_intent_id: string | null;
  failure_reason: string | null;
  verified_at: string | null;
  created_at: string;
}

function mapSupabaseTxRow(row: SupabaseTxRow): PaymentTransactionRecord {
  return {
    id: row.id,
    orderId: row.order_id,
    provider: row.provider,
    reference: row.reference,
    idempotencyKey: row.idempotency_key || row.reference,
    expectedAmountCents: toCents(row.expected_amount),
    currency: row.currency,
    status: row.status,
    providerSessionId: row.provider_session_id,
    providerPaymentIntentId: row.provider_payment_intent_id,
    failureReason: row.failure_reason,
    verifiedAt: row.verified_at,
    createdAt: row.created_at,
  };
}

function isMissingRelationOrRpcError(
  error: { code?: string; message?: string } | null | undefined,
): boolean {
  if (!error) return false;
  const code = error.code || '';
  const msg = (error.message || '').toLowerCase();
  return (
    code === 'PGRST205' ||
    code === 'PGRST202' ||
    code === '42P01' ||
    code === '42883' ||
    msg.includes('schema cache') ||
    msg.includes('does not exist')
  );
}

export async function findPaymentTransactionByIdempotencyKey(
  idempotencyKey: string,
): Promise<PaymentTransactionRecord | null> {
  if (!idempotencyKey) return null;
  const admin = getSupabaseAdminClient();
  if (admin) {
    const { data, error } = await admin
      .from('payment_transactions')
      .select('*')
      .eq('idempotency_key', idempotencyKey)
      .maybeSingle();
    if (!error && data) {
      return mapSupabaseTxRow(data as unknown as SupabaseTxRow);
    }
    if (error && !isMissingRelationOrRpcError(error)) {
      return null;
    }
  }
  return fallbackTransactionsByIdempotency.get(idempotencyKey) ?? null;
}

export async function findPaymentTransactionByReference(
  reference: string,
): Promise<PaymentTransactionRecord | null> {
  if (!reference) return null;
  const admin = getSupabaseAdminClient();
  if (admin) {
    const { data, error } = await admin
      .from('payment_transactions')
      .select('*')
      .eq('reference', reference)
      .maybeSingle();
    if (!error && data) {
      return mapSupabaseTxRow(data as unknown as SupabaseTxRow);
    }
    if (error && !isMissingRelationOrRpcError(error)) {
      return null;
    }
  }
  return fallbackTransactionsByReference.get(reference) ?? null;
}

export async function saveNewPaymentTransaction(params: {
  orderId: string;
  provider: PaymentProviderName;
  reference: string;
  idempotencyKey: string;
  expectedAmountCents: number;
  currency: string;
  providerSessionId: string;
}): Promise<PaymentTransactionRecord> {
  const admin = getSupabaseAdminClient();
  if (admin) {
    const { data, error } = await admin
      .from('payment_transactions')
      .insert({
        order_id: params.orderId,
        provider: params.provider,
        reference: params.reference,
        idempotency_key: params.idempotencyKey,
        expected_amount: Number((params.expectedAmountCents / 100).toFixed(2)),
        currency: params.currency.toUpperCase(),
        status: 'pending',
        provider_session_id: params.providerSessionId,
      })
      .select('*')
      .single();

    if (!error && data) {
      return mapSupabaseTxRow(data as unknown as SupabaseTxRow);
    }

    if (error && !isMissingRelationOrRpcError(error)) {
      throw new Error(error.message || 'Failed to record payment transaction.');
    }
  }

  const record: PaymentTransactionRecord = {
    id: crypto.randomUUID(),
    orderId: params.orderId,
    provider: params.provider,
    reference: params.reference,
    idempotencyKey: params.idempotencyKey,
    expectedAmountCents: params.expectedAmountCents,
    currency: params.currency.toUpperCase(),
    status: 'pending',
    providerSessionId: params.providerSessionId,
    providerPaymentIntentId: null,
    failureReason: null,
    verifiedAt: null,
    createdAt: new Date().toISOString(),
  };

  fallbackTransactionsByReference.set(record.reference, record);
  fallbackTransactionsByIdempotency.set(record.idempotencyKey, record);
  return record;
}

export async function finalizeVerifiedPayment(params: {
  order: OrderRecord;
  transaction: PaymentTransactionRecord;
  outcome: VerifiedProviderOutcome;
}): Promise<VerificationApplyResult> {
  const { order, transaction, outcome } = params;
  const admin = getSupabaseAdminClient();

  if (admin) {
    // Run pure validation first to give consistent typed errors before DB updates
    const checked = verifyAndApplyPaymentOutcome({ order, transaction, outcome });

    const { data, error } = await admin.rpc('apply_verified_payment_result', {
      p_order_id: order.id,
      p_reference: transaction.reference,
      p_provider: outcome.provider,
      p_verified_status: outcome.status,
      p_verified_amount: Number((outcome.amountCents / 100).toFixed(2)),
      p_verified_currency: outcome.currency.toUpperCase(),
      p_provider_session_id: outcome.providerSessionId ?? null,
      p_provider_payment_intent_id: outcome.providerPaymentIntentId ?? null,
      p_failure_reason: outcome.failureReason ?? null,
    });

    if (!error) {
      const rpcResult = (data ?? {}) as { already_processed?: boolean };
      const refreshedOrder = (await fetchOrderInternal(order.id)) ?? checked.order;
      const refreshedTx =
        (await findPaymentTransactionByReference(transaction.reference)) ?? checked.transaction;

      return {
        alreadyProcessed: Boolean(rpcResult.already_processed),
        order: refreshedOrder,
        transaction: refreshedTx,
      };
    }

    if (!isMissingRelationOrRpcError(error)) {
      throw new PaymentVerificationError('PAYMENT_RPC_FAILED', error.message, 400);
    }

    // Fallback if 0004_payment_transactions.sql hasn't been executed yet: update orders row directly
    if (!checked.alreadyProcessed) {
      const { error: orderUpdateError } = await admin
        .from('orders')
        .update({
          payment_status: checked.order.paymentStatus,
          order_status: checked.order.status,
        })
        .eq('id', order.id);

      if (orderUpdateError) {
        console.error('[finalizeVerifiedPayment]', orderUpdateError.message);
        throw new PaymentVerificationError(
          'ORDER_UPDATE_FAILED',
          'Unable to persist payment status update.',
          500,
        );
      }

      fallbackTransactionsByReference.set(checked.transaction.reference, checked.transaction);
      fallbackTransactionsByIdempotency.set(
        checked.transaction.idempotencyKey,
        checked.transaction,
      );
    }

    const refreshedOrder = (await fetchOrderInternal(order.id)) ?? checked.order;
    return {
      alreadyProcessed: checked.alreadyProcessed,
      order: refreshedOrder,
      transaction: checked.transaction,
    };
  }

  // Fallback server store atomic update
  const applied = verifyAndApplyPaymentOutcome({ order, transaction, outcome });
  const storedOrderEntry = fallbackOrders.get(order.id);
  if (storedOrderEntry && !applied.alreadyProcessed) {
    storedOrderEntry.order = applied.order;
    fallbackTransactionsByReference.set(applied.transaction.reference, applied.transaction);
    fallbackTransactionsByIdempotency.set(
      applied.transaction.idempotencyKey,
      applied.transaction,
    );
  }

  return applied;
}
