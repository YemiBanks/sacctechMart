import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Info,
  Minus,
  Plus,
  RefreshCw,
  ShoppingBag,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useRouter } from '../context/RouterContext';
import { useStorefront } from '../context/StorefrontContext';
import {
  FREE_DELIVERY_THRESHOLD_CENTS,
  MAX_ITEM_QUANTITY,
} from '../utils/cartHelpers';
import { formatCurrency } from '../utils/format';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { SafeImage } from '../components/ui/SafeImage';
import { EmptyState, ErrorState, LoadingState } from '../components/ui/StateFeedback';

interface QuantityInputProps {
  value: number;
  max: number;
  productName: string;
  onCommit: (nextQty: number) => void;
}

function QuantityInput({ value, max, productName, onCommit }: QuantityInputProps) {
  const [draft, setDraft] = useState(String(value));

  useEffect(() => {
    setDraft(String(value));
  }, [value]);

  const commitDraft = () => {
    const parsed = Number.parseInt(draft, 10);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setDraft(String(value));
      return;
    }
    onCommit(parsed);
    setDraft(String(Math.min(parsed, max)));
  };

  return (
    <input
      type="number"
      inputMode="numeric"
      min={1}
      max={max}
      aria-label={`Quantity for ${productName}`}
      value={draft}
      onChange={(e) => {
        const nextRaw = e.target.value;
        setDraft(nextRaw);
        const parsed = Number.parseInt(nextRaw, 10);
        if (Number.isFinite(parsed) && parsed >= 1 && parsed <= max) {
          onCommit(parsed);
        }
      }}
      onBlur={commitDraft}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.currentTarget.blur();
        }
      }}
      className="h-11 w-14 border-x border-border-strong bg-surface text-center font-mono text-sm font-semibold tabular-nums text-ink focus:outline-none focus:ring-2 focus:ring-inset focus:ring-accent"
    />
  );
}

export function CartPage() {
  const { navigate } = useRouter();
  const { isAuthenticated, isConfigured } = useAuth();
  const {
    cartItems,
    cartCount,
    cartSubtotalCents,
    deliveryFeeCents,
    cartTotalCents,
    cartLoading,
    cartSyncing,
    cartError,
    cartNotices,
    getProductCartQuantity,
    updateCartQuantity,
    removeFromCart,
    clearCart,
    dismissCartNotice,
    dismissAllCartNotices,
    clearCartError,
    refreshAndValidateCart,
  } = useStorefront();

  useEffect(() => {
    if (!cartLoading && cartItems.length > 0) {
      void refreshAndValidateCart();
    }
    // Only validate live inventory when the customer opens /cart
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const remainingForFreeDeliveryCents = Math.max(
    0,
    FREE_DELIVERY_THRESHOLD_CENTS - cartSubtotalCents,
  );
  const freeDeliveryProgressPct = Math.min(
    100,
    Math.round((cartSubtotalCents / FREE_DELIVERY_THRESHOLD_CENTS) * 100),
  );

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8 lg:py-14">
      <div className="flex flex-col gap-4 border-b border-border pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">Bag</p>
          <h1 className="mt-1 text-3xl font-bold tracking-tight text-ink">Shopping Cart</h1>
          <p className="mt-1.5 text-sm text-ink-secondary">
            {cartCount === 0
              ? 'No items currently in your cart.'
              : `${cartCount} ${cartCount === 1 ? 'item' : 'items'} · ${
                  isAuthenticated && isConfigured
                    ? 'Synced with your SactechMart account'
                    : 'Saved in your browser for guest shopping'
                }`}
          </p>
        </div>

        {cartItems.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              loading={cartSyncing}
              onClick={() => void refreshAndValidateCart()}
              leftIcon={<RefreshCw className="h-4 w-4" />}
            >
              Verify Stock
            </Button>
            <Button variant="ghost" size="sm" onClick={clearCart}>
              Clear cart
            </Button>
          </div>
        )}
      </div>

      {cartError && cartItems.length > 0 && (
        <div
          role="alert"
          className="mt-6 flex items-start justify-between gap-4 rounded-xl border border-danger/30 bg-danger-soft/60 p-4"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-danger" aria-hidden="true" />
            <div className="text-sm">
              <p className="font-semibold text-ink">Cart synchronization notice</p>
              <p className="mt-0.5 text-ink-secondary">{cartError}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={clearCartError}
            aria-label="Dismiss error"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-ink-muted hover:bg-surface cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {cartNotices.length > 0 && (
        <div className="mt-6 space-y-2.5" aria-live="polite">
          {cartNotices.length > 1 && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={dismissAllCartNotices}
                className="text-xs font-medium text-accent hover:underline cursor-pointer"
              >
                Dismiss all notices ({cartNotices.length})
              </button>
            </div>
          )}
          {cartNotices.map((notice) => {
            const isMerged = notice.type === 'merged';
            const isWarning = notice.type === 'adjusted' || notice.type === 'removed';
            return (
              <div
                key={notice.id}
                role="status"
                className={[
                  'flex items-start justify-between gap-4 rounded-xl border p-4 text-sm',
                  isMerged
                    ? 'border-success/30 bg-success-soft/70'
                    : isWarning
                      ? 'border-amber-500/30 bg-amber-50'
                      : 'border-accent/25 bg-accent-soft/60',
                ].join(' ')}
              >
                <div className="flex items-start gap-3">
                  {isMerged ? (
                    <CheckCircle2
                      className="mt-0.5 h-5 w-5 shrink-0 text-success"
                      aria-hidden="true"
                    />
                  ) : isWarning ? (
                    <AlertTriangle
                      className="mt-0.5 h-5 w-5 shrink-0 text-warning"
                      aria-hidden="true"
                    />
                  ) : (
                    <Info className="mt-0.5 h-5 w-5 shrink-0 text-accent" aria-hidden="true" />
                  )}
                  <p className="text-ink">{notice.message}</p>
                </div>
                <button
                  type="button"
                  onClick={() => dismissCartNotice(notice.id)}
                  aria-label="Dismiss notice"
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-ink-muted hover:bg-surface/80 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            );
          })}
        </div>
      )}

      <div className="mt-8">
        {cartLoading ? (
          <LoadingState
            label="Loading your shopping cart"
            description="Checking latest stock availability and synchronizing cart items."
          />
        ) : cartError && cartItems.length === 0 ? (
          <ErrorState
            title="Unable to load your cart"
            message={cartError}
            onRetry={() => void refreshAndValidateCart()}
            retryLabel="Retry"
          />
        ) : cartItems.length === 0 ? (
          <EmptyState
            icon={<ShoppingBag className="h-6 w-6" aria-hidden="true" />}
            title="Your shopping cart is empty"
            description="Browse the SactechMart catalog to add keyboards, headphones, docks, and carry gear."
            action={
              <Button variant="primary" onClick={() => navigate('/shop')}>
                Browse Products
              </Button>
            }
          />
        ) : (
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
            <div className="space-y-4 lg:col-span-8">
              {cartItems.map((item) => {
                const totalProductQty = getProductCartQuantity(item.productId);
                const otherVariantsQty = Math.max(0, totalProductQty - item.quantity);
                const maxForLine = Math.min(
                  MAX_ITEM_QUANTITY,
                  Math.max(1, item.stockQuantity - otherVariantsQty),
                );
                const atStockLimit = totalProductQty >= item.stockQuantity;

                return (
                  <Card key={`${item.productId}-${item.variant}`} padding="sm">
                    <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                      <a
                        href={`/product/${item.slug}`}
                        onClick={(e) => {
                          e.preventDefault();
                          navigate(`/product/${item.slug}`);
                        }}
                        className="aspect-[4/3] w-full shrink-0 overflow-hidden rounded-lg bg-surface-muted sm:w-36"
                      >
                        <SafeImage
                          src={item.imageUrl}
                          alt={item.name}
                          fallbackTitle={item.name}
                          className="h-full w-full object-cover"
                        />
                      </a>

                      <div className="flex flex-1 flex-col justify-between gap-3">
                        <div className="flex items-start justify-between gap-4">
                          <div className="min-w-0">
                            <p className="text-xs text-ink-muted">
                              {item.categoryName} · {item.variant}
                            </p>
                            <h2 className="mt-0.5 text-base font-semibold text-ink">
                              <a
                                href={`/product/${item.slug}`}
                                onClick={(e) => {
                                  e.preventDefault();
                                  navigate(`/product/${item.slug}`);
                                }}
                                className="hover:text-accent transition-colors"
                              >
                                {item.name}
                              </a>
                            </h2>
                            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                              <span className="font-mono tabular-nums text-ink-secondary">
                                {formatCurrency(item.priceCents)} each
                              </span>
                              <span className="text-ink-muted" aria-hidden="true">
                                ·
                              </span>
                              <span
                                className={
                                  item.stockQuantity <= 5
                                    ? 'font-medium text-warning'
                                    : 'text-ink-muted'
                                }
                              >
                                {item.stockQuantity <= 5
                                  ? `Only ${item.stockQuantity} left in stock`
                                  : `${item.stockQuantity} in stock`}
                              </span>
                            </div>
                          </div>

                          <div className="text-right shrink-0">
                            <span className="font-mono text-base font-semibold tabular-nums text-ink">
                              {formatCurrency(item.priceCents * item.quantity)}
                            </span>
                            <p className="text-[11px] text-ink-muted">Item subtotal</p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                          <div className="inline-flex items-center overflow-hidden rounded-lg border border-border-strong bg-surface">
                            <button
                              type="button"
                              aria-label={`Decrease quantity of ${item.name}`}
                              onClick={() =>
                                updateCartQuantity(item.productId, item.variant, item.quantity - 1)
                              }
                              className="inline-flex h-11 w-11 items-center justify-center text-ink hover:bg-surface-muted cursor-pointer transition-colors"
                            >
                              <Minus className="h-4 w-4" aria-hidden="true" />
                            </button>

                            <QuantityInput
                              value={item.quantity}
                              max={maxForLine}
                              productName={item.name}
                              onCommit={(nextQty) =>
                                updateCartQuantity(item.productId, item.variant, nextQty)
                              }
                            />

                            <button
                              type="button"
                              aria-label={`Increase quantity of ${item.name}`}
                              disabled={atStockLimit || item.quantity >= maxForLine}
                              onClick={() =>
                                updateCartQuantity(item.productId, item.variant, item.quantity + 1)
                              }
                              className="inline-flex h-11 w-11 items-center justify-center text-ink hover:bg-surface-muted disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer transition-colors"
                            >
                              <Plus className="h-4 w-4" aria-hidden="true" />
                            </button>
                          </div>

                          <button
                            type="button"
                            onClick={() => removeFromCart(item.productId, item.variant)}
                            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-3 text-sm font-medium text-ink-muted hover:bg-danger-soft hover:text-danger cursor-pointer transition-colors"
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                            <span>Remove</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  </Card>
                );
              })}
            </div>

            <div className="lg:col-span-4">
              <Card padding="md" className="lg:sticky lg:top-24">
                <h2 className="text-lg font-semibold text-ink">Order Summary</h2>

                <div className="mt-4 rounded-lg border border-border bg-surface-muted/60 p-3">
                  <p className="text-xs font-medium text-ink-secondary">
                    {remainingForFreeDeliveryCents === 0 ? (
                      <span className="text-success font-semibold">
                        Your order qualifies for free standard delivery.
                      </span>
                    ) : (
                      <>
                        Add{' '}
                        <span className="font-mono font-semibold tabular-nums text-ink">
                          {formatCurrency(remainingForFreeDeliveryCents)}
                        </span>{' '}
                        more for free standard delivery (orders $150+).
                      </>
                    )}
                  </p>
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-border">
                    <div
                      className="h-full rounded-full bg-accent transition-[width] duration-200"
                      style={{ width: `${freeDeliveryProgressPct}%` }}
                    />
                  </div>
                </div>

                <dl className="mt-4 space-y-3 border-t border-border pt-4 text-sm">
                  <div className="flex items-center justify-between">
                    <dt className="text-ink-secondary">
                      Subtotal ({cartCount} {cartCount === 1 ? 'item' : 'items'})
                    </dt>
                    <dd className="font-mono font-medium tabular-nums text-ink">
                      {formatCurrency(cartSubtotalCents)}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between">
                    <dt className="text-ink-secondary">Delivery Estimate</dt>
                    <dd className="font-mono font-medium tabular-nums text-ink">
                      {deliveryFeeCents === 0 ? 'Free' : formatCurrency(deliveryFeeCents)}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between text-xs text-ink-muted">
                    <dt>Estimated Arrival</dt>
                    <dd>3–5 business days</dd>
                  </div>
                  <div className="flex items-center justify-between border-t border-border pt-3 text-base font-semibold text-ink">
                    <dt>Estimated Total</dt>
                    <dd className="font-mono tabular-nums">{formatCurrency(cartTotalCents)}</dd>
                  </div>
                </dl>

                <p className="mt-3 text-xs leading-relaxed text-ink-muted">
                  Authoritative prices, stock availability, and final order totals are verified
                  server-side from the database at checkout.
                </p>

                <div className="mt-6 space-y-3">
                  <Button
                    variant="primary"
                    size="lg"
                    fullWidth
                    disabled={cartSyncing}
                    onClick={() => navigate('/checkout')}
                    rightIcon={<ArrowRight className="h-4 w-4" />}
                  >
                    Proceed to Checkout
                  </Button>
                  <Button
                    variant="outline"
                    size="md"
                    fullWidth
                    onClick={() => navigate('/shop')}
                  >
                    Continue Shopping
                  </Button>
                </div>
              </Card>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
