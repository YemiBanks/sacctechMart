import { SEED_ORDERS, SEED_PRODUCTS } from '../data/seedCatalog';
import { getSupabaseClient, isSupabaseConfigured } from '../lib/supabase';
import type {
  CheckoutCustomerInput,
  CheckoutPaymentMethod,
  OrderLineItem,
  OrderRecord,
  OrderStatus,
  PaymentStatus,
} from '../types/store';
import {
  getGuestReceiptEntry,
  mapCheckoutRpcErrorMessage,
  saveGuestReceiptEntry,
} from '../utils/orderHelpers';
import { applyLocalStockUpdates } from './catalogService';
import { buildPaymentAuthHeaders } from './paymentService';

function toCents(amount: number | string | null | undefined): number {
  if (amount === null || amount === undefined) return 0;
  return Math.round(Number(amount) * 100);
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value,
  );
}

function enrichOrderProductSlugs(order: OrderRecord): OrderRecord {
  return {
    ...order,
    items: order.items.map((item) => {
      if (item.productSlug) return item;
      const seed = SEED_PRODUCTS.find((p) => p.id === item.productId);
      return seed ? { ...item, productSlug: seed.slug } : item;
    }),
  };
}

interface RpcOrderItemJson {
  id: string;
  product_id: string;
  product_slug?: string;
  product_name: string;
  quantity: number;
  unit_price: number | string;
  subtotal: number | string;
}

interface RpcOrderJson {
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
  shipping_country?: string;
  subtotal: number | string;
  delivery_fee: number | string;
  total_amount: number | string;
  payment_status: PaymentStatus;
  order_status: OrderStatus;
  payment_method?: CheckoutPaymentMethod;
  created_at: string;
  guest_access_token?: string | null;
  items?: RpcOrderItemJson[];
}

function mapRpcPayloadToOrderRecord(
  payload: RpcOrderJson,
  variantHints?: Array<{ productId: string; variant?: string }>,
): OrderRecord {
  const variantByProduct = new Map<string, string>();
  if (variantHints) {
    for (const hint of variantHints) {
      if (hint.variant && !variantByProduct.has(hint.productId)) {
        variantByProduct.set(hint.productId, hint.variant);
      }
    }
  }

  const items: OrderLineItem[] = (payload.items ?? []).map((item) => ({
    id: item.id,
    productId: item.product_id,
    productSlug: item.product_slug || '',
    name: item.product_name,
    variant: variantByProduct.get(item.product_id) || 'Standard',
    unitPriceCents: toCents(item.unit_price),
    quantity: item.quantity,
  }));

  return {
    id: payload.id,
    orderNumber: payload.order_number,
    userId: payload.user_id,
    placedAt: payload.created_at,
    status: payload.order_status,
    paymentStatus: payload.payment_status,
    paymentMethod: payload.payment_method ?? 'card_placeholder',
    customerName: payload.shipping_name,
    customerEmail: payload.email,
    customerPhone: payload.phone,
    isGuest: payload.user_id === null,
    guestAccessToken: payload.guest_access_token ?? undefined,
    shippingAddress: {
      line1: payload.shipping_address,
      city: payload.shipping_city,
      state: payload.shipping_state,
      postalCode: payload.shipping_postal_code,
      country: payload.shipping_country || 'United States',
    },
    subtotalCents: toCents(payload.subtotal),
    shippingCents: toCents(payload.delivery_fee),
    totalCents: toCents(payload.total_amount),
    items,
  };
}

interface SupabaseOrderRow {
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
  shipping_country?: string;
  subtotal: number;
  delivery_fee: number;
  total_amount: number;
  payment_status: PaymentStatus;
  order_status: OrderStatus;
  payment_method?: CheckoutPaymentMethod;
  created_at: string;
  order_items: Array<{
    id: string;
    product_id: string;
    product_name: string;
    quantity: number;
    unit_price: number;
    subtotal: number;
    products: { slug: string } | null;
  }> | null;
}

function mapSupabaseOrderRow(row: SupabaseOrderRow): OrderRecord {
  return {
    id: row.id,
    orderNumber: row.order_number,
    userId: row.user_id,
    placedAt: row.created_at,
    status: row.order_status,
    paymentStatus: row.payment_status,
    paymentMethod: row.payment_method ?? 'card_placeholder',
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
    items: (row.order_items ?? []).map((item) => ({
      id: item.id,
      productId: item.product_id,
      productSlug: item.products?.slug || '',
      name: item.product_name,
      variant: 'Standard',
      unitPriceCents: toCents(item.unit_price),
      quantity: item.quantity,
    })),
  };
}

export async function placeOrder(params: {
  items: Array<{ productId: string; quantity: number; variant?: string }>;
  customer: CheckoutCustomerInput;
  userId: string | null;
  idempotencyKey: string;
}): Promise<OrderRecord> {
  const { items, customer, idempotencyKey } = params;
  const supabase = getSupabaseClient();

  if (isSupabaseConfigured && supabase) {
    const rpcItems = items.map((item) => ({
      product_id: item.productId,
      quantity: item.quantity,
    }));

    const { data, error } = await supabase.rpc('create_secure_order', {
      p_items: rpcItems,
      p_email: customer.email.trim(),
      p_phone: customer.phone.trim(),
      p_shipping_name: customer.shippingName.trim(),
      p_shipping_address: customer.shippingAddress.trim(),
      p_shipping_city: customer.shippingCity.trim(),
      p_shipping_state: customer.shippingState.trim(),
      p_shipping_postal_code: customer.shippingPostalCode.trim(),
      p_shipping_country: customer.shippingCountry.trim() || 'United States',
      p_payment_method: customer.paymentMethod,
      p_idempotency_key: idempotencyKey || null,
    });

    if (error || !data) {
      throw new Error(mapCheckoutRpcErrorMessage(error?.message || 'Order creation failed.'));
    }

    const order = mapRpcPayloadToOrderRecord(data as unknown as RpcOrderJson, items);

    if (order.isGuest && order.guestAccessToken) {
      saveGuestReceiptEntry({
        orderId: order.id,
        orderNumber: order.orderNumber,
        guestAccessToken: order.guestAccessToken,
        order,
      });
    }

    return order;
  }

  // Server fallback order creation (mirrors Supabase RPC rules inside server.ts)
  const headers = await buildPaymentAuthHeaders();
  const response = await fetch('/api/orders', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      items,
      customer,
      idempotencyKey,
    }),
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok || !payload?.order) {
    throw new Error(mapCheckoutRpcErrorMessage(payload?.error || 'Order creation failed.'));
  }

  const createdOrder = enrichOrderProductSlugs(payload.order as OrderRecord);

  if (payload.updatedStock && typeof payload.updatedStock === 'object') {
    const stockMap = new Map<string, number>();
    for (const [prodId, qty] of Object.entries(payload.updatedStock)) {
      if (typeof qty === 'number') {
        stockMap.set(prodId, qty);
      }
    }
    applyLocalStockUpdates(stockMap);
  }

  if (createdOrder.isGuest && createdOrder.guestAccessToken) {
    saveGuestReceiptEntry({
      orderId: createdOrder.id,
      orderNumber: createdOrder.orderNumber,
      guestAccessToken: createdOrder.guestAccessToken,
      order: createdOrder,
    });
  }

  return createdOrder;
}

export async function fetchUserOrders(userId: string | null): Promise<OrderRecord[]> {
  if (!userId) return [];

  const supabase = getSupabaseClient();
  if (isSupabaseConfigured && supabase) {
    const { data, error } = await supabase
      .from('orders')
      .select(
        'id, order_number, user_id, email, phone, shipping_name, shipping_address, shipping_city, shipping_state, shipping_postal_code, shipping_country, subtotal, delivery_fee, total_amount, payment_status, order_status, payment_method, created_at, order_items(id, product_id, product_name, quantity, unit_price, subtotal, products(slug))',
      )
      .eq('user_id', userId)
      .order('created_at', { ascending: false });

    if (error) {
      throw new Error(error.message || 'Unable to load order history.');
    }

    return ((data ?? []) as unknown as SupabaseOrderRow[]).map(mapSupabaseOrderRow);
  }

  const headers = await buildPaymentAuthHeaders();
  const response = await fetch('/api/orders', { headers });
  const payload = await response.json().catch(() => ({}));
  const serverOrders = Array.isArray(payload?.orders)
    ? (payload.orders as OrderRecord[]).map(enrichOrderProductSlugs)
    : [];

  if (userId === 'seed-user') {
    return [...serverOrders, ...SEED_ORDERS];
  }
  return serverOrders;
}

export async function fetchOrderById(
  orderIdOrNumber: string,
  userId: string | null,
): Promise<OrderRecord | null> {
  const cleanId = orderIdOrNumber.trim();
  if (!cleanId) return null;

  const supabase = getSupabaseClient();

  if (userId && isSupabaseConfigured && supabase) {
    const query = supabase
      .from('orders')
      .select(
        'id, order_number, user_id, email, phone, shipping_name, shipping_address, shipping_city, shipping_state, shipping_postal_code, shipping_country, subtotal, delivery_fee, total_amount, payment_status, order_status, payment_method, created_at, order_items(id, product_id, product_name, quantity, unit_price, subtotal, products(slug))',
      )
      .eq('user_id', userId);

    const { data, error } = isUuid(cleanId)
      ? await query.eq('id', cleanId).maybeSingle()
      : await query.eq('order_number', cleanId).maybeSingle();

    if (error) {
      throw new Error(error.message || 'Unable to load order details.');
    }

    if (data) {
      return mapSupabaseOrderRow(data as unknown as SupabaseOrderRow);
    }
  }

  // Scoped guest receipt access (only accessible in the browser session holding the matching token)
  const guestEntry = getGuestReceiptEntry(cleanId);

  if (isSupabaseConfigured && supabase) {
    if (!guestEntry) return null;
    const { data, error } = await supabase.rpc('get_guest_order_receipt', {
      p_order_id: guestEntry.orderId,
      p_guest_token: guestEntry.guestAccessToken,
    });

    if (!error && data) {
      return mapRpcPayloadToOrderRecord(data as unknown as RpcOrderJson);
    }
    return null;
  }

  // Fallback server store lookup (reflects live paymentStatus updates from verification)
  if (!userId && !guestEntry) {
    return null;
  }

  const headers = await buildPaymentAuthHeaders(cleanId);
  const response = await fetch(`/api/orders/${encodeURIComponent(cleanId)}`, {
    method: 'GET',
    headers,
  });

  if (response.status === 404 || response.status === 403) {
    return null;
  }

  const payload = await response.json().catch(() => ({}));
  if (response.ok && payload?.order) {
    return enrichOrderProductSlugs(payload.order as OrderRecord);
  }

  return guestEntry?.order ?? null;
}
