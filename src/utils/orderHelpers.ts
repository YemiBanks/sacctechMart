import type {
  CheckoutCustomerInput,
  CheckoutPaymentMethod,
  OrderLineItem,
  OrderRecord,
  OrderStatus,
  PaymentStatus,
  Product,
} from '../types/store';
import { calculateDeliveryFeeCents, MAX_ITEM_QUANTITY } from './cartHelpers';

export const GUEST_RECEIPTS_STORAGE_KEY = 'sactechmart_guest_receipts_v1';

export interface GuestReceiptEntry {
  orderId: string;
  orderNumber: string;
  guestAccessToken: string;
  order?: OrderRecord;
}

export function validateCheckoutCustomerInput(
  input: CheckoutCustomerInput,
): Record<string, string> {
  const errors: Record<string, string> = {};

  const email = input.email.trim();
  const phone = input.phone.trim();
  const name = input.shippingName.trim();
  const address = input.shippingAddress.trim();
  const city = input.shippingCity.trim();
  const state = input.shippingState.trim();
  const postal = input.shippingPostalCode.trim();

  if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    errors.email = 'Please enter a valid email address.';
  }
  if (phone.length < 7 || phone.length > 32) {
    errors.phone = 'Phone number must be between 7 and 32 characters.';
  }
  if (name.length < 2 || name.length > 150) {
    errors.shippingName = 'Full name must be at least 2 characters.';
  }
  if (address.length < 4 || address.length > 250) {
    errors.shippingAddress = 'Please enter a complete street delivery address.';
  }
  if (city.length < 2 || city.length > 100) {
    errors.shippingCity = 'City is required.';
  }
  if (state.length < 2 || state.length > 100) {
    errors.shippingState = 'State or region is required.';
  }
  if (postal.length < 3 || postal.length > 24) {
    errors.shippingPostalCode = 'Postal code must be at least 3 characters.';
  }
  if (
    input.paymentMethod !== 'card_placeholder' &&
    input.paymentMethod !== 'cash_on_delivery'
  ) {
    errors.paymentMethod = 'Please choose a valid payment method.';
  }

  return errors;
}

export function mapCheckoutRpcErrorMessage(raw: unknown): string {
  const message =
    raw instanceof Error
      ? raw.message
      : typeof raw === 'string'
        ? raw
        : 'Unable to complete order placement.';

  const prefixes = [
    'EMPTY_CART:',
    'TOO_MANY_ITEMS:',
    'INVALID_INPUT:',
    'INVALID_QUANTITY:',
    'UNAVAILABLE_PRODUCT:',
    'OUT_OF_STOCK:',
    'INSUFFICIENT_STOCK:',
  ];

  for (const prefix of prefixes) {
    const idx = message.indexOf(prefix);
    if (idx !== -1) {
      return message.slice(idx + prefix.length).trim();
    }
  }

  if (message.toLowerCase().includes('failed to fetch') || message.toLowerCase().includes('network')) {
    return 'Network interruption while submitting your order. Your cart was preserved—please try again.';
  }

  return message || 'Order creation failed. Please review your cart and try again.';
}

export function generateRandomToken(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(24);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  return `${Date.now().toString(16)}${Math.random().toString(16).slice(2)}`;
}

export function formatOrderNumber(sequenceNumber: number): string {
  const safeNum = Math.max(100001, Math.floor(sequenceNumber));
  return `SACT-${String(safeNum).padStart(6, '0')}`;
}

export function saveGuestReceiptEntry(entry: GuestReceiptEntry): void {
  if (typeof window === 'undefined') return;
  try {
    const existing = loadGuestReceiptEntries();
    const filtered = existing.filter((e) => e.orderId !== entry.orderId);
    filtered.unshift(entry);
    window.sessionStorage.setItem(GUEST_RECEIPTS_STORAGE_KEY, JSON.stringify(filtered.slice(0, 10)));
  } catch {
    // Ignore storage restriction errors
  }
}

export function loadGuestReceiptEntries(): GuestReceiptEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.sessionStorage.getItem(GUEST_RECEIPTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as GuestReceiptEntry[]) : [];
  } catch {
    return [];
  }
}

export function getGuestReceiptEntry(orderIdOrNumber: string): GuestReceiptEntry | null {
  const entries = loadGuestReceiptEntries();
  return (
    entries.find(
      (entry) => entry.orderId === orderIdOrNumber || entry.orderNumber === orderIdOrNumber,
    ) ?? null
  );
}

/**
 * Authoritative local fallback order builder mirroring create_secure_order RPC rules.
 * Never reads prices, subtotals, or totals from client input.
 */
export function buildAuthoritativeLocalOrder(params: {
  requestedItems: Array<{ productId: string; quantity: number; variant?: string }>;
  catalogById: Map<string, Product>;
  customer: CheckoutCustomerInput;
  userId: string | null;
  idempotencyKey: string;
  existingOrders: Array<OrderRecord & { idempotencyKey?: string }>;
  nextSequenceNumber: number;
}): {
  order: OrderRecord & { idempotencyKey: string };
  updatedStockByProductId: Map<string, number>;
  deduplicated: boolean;
} {
  const {
    requestedItems,
    catalogById,
    customer,
    userId,
    idempotencyKey,
    existingOrders,
    nextSequenceNumber,
  } = params;

  if (!Array.isArray(requestedItems) || requestedItems.length === 0) {
    throw new Error('EMPTY_CART: Your shopping cart is empty.');
  }

  const validationErrors = validateCheckoutCustomerInput(customer);
  const firstError = Object.values(validationErrors)[0];
  if (firstError) {
    throw new Error(`INVALID_INPUT: ${firstError}`);
  }

  const normalizedEmail = customer.email.trim().toLowerCase();

  if (idempotencyKey) {
    const duplicate = existingOrders.find(
      (o) =>
        o.idempotencyKey === idempotencyKey &&
        ((userId !== null && o.userId === userId) ||
          (userId === null && o.isGuest && o.customerEmail.toLowerCase() === normalizedEmail)),
    );
    if (duplicate) {
      return {
        order: { ...duplicate, idempotencyKey },
        updatedStockByProductId: new Map(),
        deduplicated: true,
      };
    }
  }

  // Consolidate requested quantities per productId
  const consolidated = new Map<string, { quantity: number; variants: Set<string> }>();
  for (const item of requestedItems) {
    if (!item || typeof item.productId !== 'string' || !item.productId) {
      throw new Error('UNAVAILABLE_PRODUCT: Invalid product identifier in cart.');
    }
    if (
      typeof item.quantity !== 'number' ||
      !Number.isFinite(item.quantity) ||
      !Number.isInteger(item.quantity) ||
      item.quantity <= 0 ||
      item.quantity > MAX_ITEM_QUANTITY
    ) {
      throw new Error('INVALID_QUANTITY: Item quantities must be whole numbers between 1 and 99.');
    }

    const existing = consolidated.get(item.productId) ?? {
      quantity: 0,
      variants: new Set<string>(),
    };
    existing.quantity += item.quantity;
    if (item.variant) existing.variants.add(item.variant);
    if (existing.quantity > MAX_ITEM_QUANTITY) {
      throw new Error('INVALID_QUANTITY: Quantity cannot exceed 99 units per product.');
    }
    consolidated.set(item.productId, existing);
  }

  const orderId =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `ord-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;

  const orderItems: OrderLineItem[] = [];
  const updatedStockByProductId = new Map<string, number>();
  let subtotalCents = 0;

  let index = 0;
  for (const [productId, req] of consolidated.entries()) {
    const product = catalogById.get(productId);
    if (!product) {
      throw new Error('UNAVAILABLE_PRODUCT: One or more items in your cart are no longer available.');
    }
    if (product.stockQuantity <= 0) {
      throw new Error(`OUT_OF_STOCK: "${product.name}" is currently out of stock.`);
    }
    if (product.stockQuantity < req.quantity) {
      throw new Error(
        `INSUFFICIENT_STOCK: Only ${product.stockQuantity} unit(s) of "${product.name}" are available.`,
      );
    }

    const authoritativePriceCents = product.priceCents;
    subtotalCents += authoritativePriceCents * req.quantity;
    updatedStockByProductId.set(productId, product.stockQuantity - req.quantity);

    index += 1;
    orderItems.push({
      id: `${orderId}-item-${index}`,
      productId: product.id,
      productSlug: product.slug,
      name: product.name,
      variant: Array.from(req.variants).join(', ') || product.variants[0] || 'Standard',
      unitPriceCents: authoritativePriceCents,
      quantity: req.quantity,
    });
  }

  const deliveryFeeCents = calculateDeliveryFeeCents(subtotalCents);
  const totalCents = subtotalCents + deliveryFeeCents;

  const order: OrderRecord & { idempotencyKey: string } = {
    id: orderId,
    orderNumber: formatOrderNumber(nextSequenceNumber),
    userId,
    placedAt: new Date().toISOString(),
    status: 'pending' as OrderStatus,
    paymentStatus: 'pending' as PaymentStatus,
    paymentMethod: customer.paymentMethod as CheckoutPaymentMethod,
    customerName: customer.shippingName.trim(),
    customerEmail: normalizedEmail,
    customerPhone: customer.phone.trim(),
    isGuest: userId === null,
    guestAccessToken: userId === null ? generateRandomToken() : undefined,
    shippingAddress: {
      line1: customer.shippingAddress.trim(),
      city: customer.shippingCity.trim(),
      state: customer.shippingState.trim(),
      postalCode: customer.shippingPostalCode.trim(),
      country: customer.shippingCountry.trim() || 'United States',
    },
    subtotalCents,
    shippingCents: deliveryFeeCents,
    totalCents,
    items: orderItems,
    idempotencyKey,
  };

  return { order, updatedStockByProductId, deduplicated: false };
}

export function filterOrdersForAuthenticatedUser(
  orders: OrderRecord[],
  userId: string | null,
): OrderRecord[] {
  if (!userId) return [];
  return orders.filter((order) => !order.isGuest && order.userId === userId);
}
