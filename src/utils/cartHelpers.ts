import type { CartAdjustmentNotice, CartItem, Product } from '../types/store';
import { formatCurrency } from './format';

export const GUEST_CART_STORAGE_KEY = 'sactechmart_guest_cart_v1';
export const FREE_DELIVERY_THRESHOLD_CENTS = 15000;
export const STANDARD_DELIVERY_FEE_CENTS = 1200;
export const MAX_ITEM_QUANTITY = 99;

export function calculateDeliveryFeeCents(subtotalCents: number): number {
  if (subtotalCents <= 0) return 0;
  return subtotalCents >= FREE_DELIVERY_THRESHOLD_CENTS ? 0 : STANDARD_DELIVERY_FEE_CENTS;
}

export function loadGuestCartFromStorage(): CartItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(GUEST_CART_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is CartItem =>
        Boolean(item) &&
        typeof item.productId === 'string' &&
        typeof item.quantity === 'number' &&
        Number.isFinite(item.quantity) &&
        item.quantity > 0,
    );
  } catch {
    return [];
  }
}

export function saveGuestCartToStorage(items: CartItem[]): void {
  if (typeof window === 'undefined') return;
  try {
    if (items.length === 0) {
      window.localStorage.removeItem(GUEST_CART_STORAGE_KEY);
    } else {
      window.localStorage.setItem(GUEST_CART_STORAGE_KEY, JSON.stringify(items));
    }
  } catch {
    // Ignore storage quota or private mode errors gracefully
  }
}

export function clearGuestCartStorage(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(GUEST_CART_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

/**
 * Reconciles cart items against authoritative product inventory and pricing.
 * Detects out-of-stock removals, quantity reductions, and unit price updates.
 */
export function reconcileCartWithCatalog(
  items: CartItem[],
  catalogMap: Map<string, Product>,
): {
  items: CartItem[];
  notices: CartAdjustmentNotice[];
  changed: boolean;
} {
  const notices: CartAdjustmentNotice[] = [];
  const nextItems: CartItem[] = [];
  let changed = false;

  const usedStockByProduct = new Map<string, number>();

  for (const item of items) {
    const authoritative = catalogMap.get(item.productId);
    if (!authoritative || authoritative.stockQuantity <= 0) {
      changed = true;
      notices.push({
        id: `removed-${item.productId}-${item.variant}`,
        productId: item.productId,
        type: 'removed',
        message: `${item.name} is currently out of stock and was removed from your cart.`,
      });
      continue;
    }

    const alreadyAllocated = usedStockByProduct.get(item.productId) ?? 0;
    const remainingStock = Math.max(0, authoritative.stockQuantity - alreadyAllocated);

    if (remainingStock <= 0) {
      changed = true;
      notices.push({
        id: `removed-cap-${item.productId}-${item.variant}`,
        productId: item.productId,
        type: 'removed',
        message: `${item.name} (${item.variant}) was removed because available inventory (${authoritative.stockQuantity}) is already allocated in your cart.`,
      });
      continue;
    }

    const maxAllowed = Math.min(MAX_ITEM_QUANTITY, remainingStock);
    const adjustedQty = Math.min(Math.max(1, Math.floor(item.quantity)), maxAllowed);

    if (adjustedQty < item.quantity) {
      changed = true;
      notices.push({
        id: `adjusted-${item.productId}-${item.variant}`,
        productId: item.productId,
        type: 'adjusted',
        message: `${item.name} quantity was adjusted from ${item.quantity} to ${adjustedQty} to match available stock (${authoritative.stockQuantity} in stock).`,
      });
    }

    if (authoritative.priceCents !== item.priceCents) {
      changed = true;
      notices.push({
        id: `price-${item.productId}-${item.variant}`,
        productId: item.productId,
        type: 'price_updated',
        message: `${item.name} unit price updated to ${formatCurrency(authoritative.priceCents)}.`,
      });
    }

    if (authoritative.stockQuantity !== item.stockQuantity) {
      changed = true;
    }

    usedStockByProduct.set(item.productId, alreadyAllocated + adjustedQty);

    nextItems.push({
      ...item,
      slug: authoritative.slug,
      name: authoritative.name,
      categoryName: authoritative.categoryName,
      priceCents: authoritative.priceCents,
      stockQuantity: authoritative.stockQuantity,
      imageUrl: authoritative.imageUrl,
      quantity: adjustedQty,
    });
  }

  return { items: nextItems, notices, changed };
}

/**
 * Merges guest cart items into an existing authenticated cart without duplicating products.
 */
export function mergeCartItems(
  dbItems: CartItem[],
  guestItems: CartItem[],
  catalogMap: Map<string, Product>,
): {
  mergedItems: CartItem[];
  notices: CartAdjustmentNotice[];
} {
  if (guestItems.length === 0) {
    const reconciled = reconcileCartWithCatalog(dbItems, catalogMap);
    return { mergedItems: reconciled.items, notices: reconciled.notices };
  }

  const combinedByProduct = new Map<string, CartItem>();

  for (const item of dbItems) {
    combinedByProduct.set(item.productId, { ...item });
  }

  let mergedCount = 0;
  for (const guestItem of guestItems) {
    const existing = combinedByProduct.get(guestItem.productId);
    if (existing) {
      existing.quantity += guestItem.quantity;
    } else {
      combinedByProduct.set(guestItem.productId, { ...guestItem });
    }
    mergedCount += 1;
  }

  const reconciled = reconcileCartWithCatalog(
    Array.from(combinedByProduct.values()),
    catalogMap,
  );

  const notices = [...reconciled.notices];
  if (mergedCount > 0 && reconciled.items.length > 0) {
    notices.unshift({
      id: 'cart-merged',
      productId: 'all',
      type: 'merged',
      message: 'Your guest cart items were merged into your account cart.',
    });
  }

  return { mergedItems: reconciled.items, notices };
}
