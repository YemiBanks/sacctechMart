export function formatCurrency(cents: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
  }).format(cents / 100);
}

export const formatCurrencyCents = formatCurrency;

export function formatShortDate(isoDate: string): string {
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(new Date(isoDate));
}

export function getDiscountPercent(
  priceCents: number,
  compareAtPriceCents: number | null | undefined,
): number | null {
  if (!compareAtPriceCents || compareAtPriceCents <= priceCents || compareAtPriceCents <= 0) {
    return null;
  }
  const pct = Math.round(((compareAtPriceCents - priceCents) / compareAtPriceCents) * 100);
  return pct > 0 ? pct : null;
}

export function calculateDiscountPercent(
  priceCents: number,
  compareAtPriceCents: number | null | undefined,
): number {
  return getDiscountPercent(priceCents, compareAtPriceCents) ?? 0;
}

export function getStockLabel(quantity: number): {
  label: string;
  shortLabel: string;
  tone: 'success' | 'warning' | 'danger';
} {
  if (quantity <= 0) {
    return { label: 'Out of Stock', shortLabel: 'Out of Stock', tone: 'danger' };
  }
  if (quantity <= 5) {
    return {
      label: `Low Stock (${quantity} left)`,
      shortLabel: `Low Stock (${quantity})`,
      tone: 'warning',
    };
  }
  return {
    label: `In Stock (${quantity} available)`,
    shortLabel: 'In Stock',
    tone: 'success',
  };
}

export function getStockStatusInfo(quantity: number): {
  label: 'Out of Stock' | 'Low Stock' | 'In Stock';
  tone: 'success' | 'warning' | 'danger';
} {
  if (quantity <= 0) {
    return { label: 'Out of Stock', tone: 'danger' };
  }
  if (quantity <= 5) {
    return { label: 'Low Stock', tone: 'warning' };
  }
  return { label: 'In Stock', tone: 'success' };
}
