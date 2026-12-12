import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  Minus,
  Plus,
  ShoppingBag,
  Star,
  XCircle,
} from 'lucide-react';
import { useRouter } from '../context/RouterContext';
import { useStorefront } from '../context/StorefrontContext';
import { fetchProductBySlug } from '../services/catalogService';
import type { Product } from '../types/store';
import {
  formatCurrency,
  getDiscountPercent,
  getStockLabel,
} from '../utils/format';
import { ProductReviewsSection } from '../components/product/ProductReviewsSection';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { SafeImage } from '../components/ui/SafeImage';
import { ErrorState, LoadingState } from '../components/ui/StateFeedback';

export function ProductDetailsPage({ slug }: { slug: string }) {
  const { navigate } = useRouter();
  const { addToCart, getProductCartQuantity } = useStorefront();

  const [product, setProduct] = useState<Product | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const [activeImageIndex, setActiveImageIndex] = useState(0);
  const [selectedVariant, setSelectedVariant] = useState<string>('Standard');
  const [quantity, setQuantity] = useState(1);

  const loadProduct = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const found = await fetchProductBySlug(slug);
      setProduct(found);
      if (found) {
        setSelectedVariant(found.variants[0] || 'Standard');
        setActiveImageIndex(0);
        setQuantity(1);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load product details.');
    } finally {
      setLoading(false);
    }
  }, [slug]);

  useEffect(() => {
    loadProduct();
  }, [loadProduct]);

  if (loading) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-14 sm:px-6 lg:px-8">
        <LoadingState
          label="Loading product details"
          description="Fetching gallery images, specifications, and stock availability."
        />
      </div>
    );
  }

  if (error) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 sm:px-6 lg:px-8">
        <ErrorState
          title="Unable to load product"
          message={error}
          onRetry={loadProduct}
        />
      </div>
    );
  }

  if (!product) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 sm:px-6 lg:px-8">
        <ErrorState
          title="Product not found"
          message="The requested item could not be found or is no longer active."
          onRetry={() => navigate('/shop')}
          retryLabel="Back to Shop"
        />
      </div>
    );
  }

  const stock = getStockLabel(product.stockQuantity);
  const outOfStock = product.stockQuantity <= 0;
  const inCartQty = getProductCartQuantity(product.id);
  const remainingAvailable = Math.max(0, product.stockQuantity - inCartQty);
  const maxReached = !outOfStock && remainingAvailable <= 0;
  const discountPercent = getDiscountPercent(product.priceCents, product.compareAtPriceCents);

  const gallery =
    product.images.length > 0
      ? product.images
      : [{ id: 'primary', url: product.imageUrl, alt: product.name, displayOrder: 0 }];
  const activeImage = gallery[activeImageIndex] || gallery[0];

  const clampedQuantity = Math.min(Math.max(1, quantity), Math.max(1, remainingAvailable));

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8 lg:py-12">
      <button
        type="button"
        onClick={() => navigate('/shop')}
        className="inline-flex min-h-[44px] items-center gap-2 text-sm font-medium text-ink-secondary hover:text-ink cursor-pointer"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        <span>Back to Shop</span>
      </button>

      {/* Contiguous Purchase Module */}
      <div className="mt-4 grid grid-cols-1 gap-8 lg:grid-cols-12 lg:gap-12">
        {/* Left: Product Gallery */}
        <div className="lg:col-span-7">
          <div className="space-y-3 lg:sticky lg:top-24">
            <div className="aspect-[4/3] overflow-hidden rounded-xl border border-border bg-surface-muted">
              <SafeImage
                src={activeImage.url}
                alt={activeImage.alt || product.name}
                fallbackTitle={product.name}
                loading="eager"
                className="h-full w-full object-cover"
              />
            </div>

            {gallery.length > 1 && (
              <div className="flex flex-wrap gap-3" role="group" aria-label="Product gallery thumbnails">
                {gallery.map((img, index) => {
                  const selected = index === activeImageIndex;
                  return (
                    <button
                      key={img.id}
                      type="button"
                      onClick={() => setActiveImageIndex(index)}
                      aria-label={`View image ${index + 1} of ${gallery.length}`}
                      aria-pressed={selected}
                      className={[
                        'h-20 w-24 overflow-hidden rounded-lg border bg-surface-muted cursor-pointer transition-colors',
                        selected
                          ? 'border-accent ring-2 ring-accent/25'
                          : 'border-border hover:border-border-strong',
                      ].join(' ')}
                    >
                      <SafeImage
                        src={img.url}
                        alt={img.alt || `${product.name} view ${index + 1}`}
                        loading="lazy"
                        className="h-full w-full object-cover"
                      />
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Right: Purchase & Spec Details */}
        <div className="lg:col-span-5">
          <div className="space-y-6">
            <div className="space-y-2 border-b border-border pb-6">
              <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
                <a
                  href={`/shop?category=${product.categorySlug}`}
                  onClick={(e) => {
                    e.preventDefault();
                    navigate(`/shop?category=${product.categorySlug}`);
                  }}
                  className="font-semibold uppercase tracking-wider hover:text-accent"
                >
                  {product.categoryName}
                </a>
                <span aria-hidden="true">·</span>
                <span className="font-mono">{product.sku}</span>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1 tabular-nums text-ink">
                  <Star
                    className={`h-3.5 w-3.5 ${
                      product.reviewCount > 0
                        ? 'fill-amber-500 text-amber-500'
                        : 'text-slate-300'
                    }`}
                    aria-hidden="true"
                  />
                  <span>
                    {product.reviewCount > 0 ? product.ratingAverage.toFixed(1) : 'No ratings'}
                  </span>
                  <span className="text-ink-muted">({product.reviewCount} reviews)</span>
                </span>
              </div>

              <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">
                {product.name}
              </h1>

              <div className="flex flex-wrap items-baseline justify-between gap-3 pt-2">
                <div className="flex flex-wrap items-baseline gap-2.5">
                  <span className="font-mono text-2xl font-semibold tabular-nums text-ink">
                    {formatCurrency(product.priceCents)}
                  </span>
                  {product.compareAtPriceCents &&
                    product.compareAtPriceCents > product.priceCents && (
                      <span className="font-mono text-base tabular-nums text-ink-muted line-through">
                        {formatCurrency(product.compareAtPriceCents)}
                      </span>
                    )}
                  {discountPercent !== null && (
                    <span className="text-sm font-semibold text-accent">
                      Save {discountPercent}%
                    </span>
                  )}
                </div>

                <span
                  className={[
                    'inline-flex items-center gap-1.5 text-sm font-medium',
                    stock.tone === 'success'
                      ? 'text-success'
                      : stock.tone === 'warning'
                        ? 'text-warning'
                        : 'text-danger',
                  ].join(' ')}
                >
                  {stock.tone === 'success' && (
                    <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                  )}
                  {stock.tone === 'warning' && (
                    <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />
                  )}
                  {stock.tone === 'danger' && (
                    <XCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                  )}
                  <span>{stock.label}</span>
                </span>
              </div>

              {inCartQty > 0 && (
                <p className="text-xs font-medium text-ink-secondary tabular-nums">
                  You currently have {inCartQty} {inCartQty === 1 ? 'unit' : 'units'} in your cart
                  {remainingAvailable > 0 ? ` (${remainingAvailable} more available)` : ' (maximum available)'}.
                </p>
              )}
            </div>

            <p className="text-sm leading-relaxed text-ink-secondary sm:text-base">
              {product.description}
            </p>

            {/* Variant Selection */}
            {product.variants.length > 0 && (
              <div className="space-y-2.5">
                <p className="text-sm font-medium text-ink">
                  Finish: <span className="text-ink-secondary">{selectedVariant}</span>
                </p>
                <div className="flex flex-wrap gap-2">
                  {product.variants.map((variant) => (
                    <button
                      key={variant}
                      type="button"
                      onClick={() => setSelectedVariant(variant)}
                      className={[
                        'min-h-[44px] rounded-lg border px-4 py-2 text-sm font-medium cursor-pointer transition-colors',
                        selectedVariant === variant
                          ? 'border-accent bg-accent-soft text-accent'
                          : 'border-border-strong bg-surface text-ink hover:bg-surface-muted',
                      ].join(' ')}
                    >
                      {variant}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Quantity Selector & Add to Cart */}
            <div className="flex flex-col gap-3 pt-2 sm:flex-row sm:items-center">
              <div className="inline-flex items-center rounded-lg border border-border-strong bg-surface self-start">
                <button
                  type="button"
                  aria-label="Decrease quantity"
                  disabled={outOfStock || maxReached || clampedQuantity <= 1}
                  onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                  className="inline-flex h-11 w-11 items-center justify-center text-ink hover:bg-surface-muted disabled:opacity-40 cursor-pointer"
                >
                  <Minus className="h-4 w-4" aria-hidden="true" />
                </button>
                <span className="w-10 text-center font-mono text-sm font-semibold tabular-nums text-ink">
                  {outOfStock || maxReached ? 0 : clampedQuantity}
                </span>
                <button
                  type="button"
                  aria-label="Increase quantity"
                  disabled={outOfStock || maxReached || clampedQuantity >= remainingAvailable}
                  onClick={() =>
                    setQuantity((q) => Math.min(remainingAvailable, q + 1))
                  }
                  className="inline-flex h-11 w-11 items-center justify-center text-ink hover:bg-surface-muted disabled:opacity-40 cursor-pointer"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              <Button
                variant={outOfStock || maxReached ? 'outline' : 'primary'}
                size="lg"
                fullWidth
                disabled={outOfStock || maxReached}
                onClick={() => {
                  addToCart(product, selectedVariant, clampedQuantity);
                  setQuantity(1);
                }}
                leftIcon={!outOfStock ? <ShoppingBag className="h-4 w-4" /> : undefined}
              >
                {outOfStock
                  ? 'Out of Stock'
                  : maxReached
                    ? 'Maximum Stock in Cart'
                    : 'Add to Cart'}
              </Button>
            </div>

            {/* Technical Specifications */}
            {product.specs.length > 0 && (
              <Card padding="md" className="mt-6">
                <h2 className="text-sm font-semibold text-ink">Technical Specifications</h2>
                <dl className="mt-3 divide-y divide-border text-sm">
                  {product.specs.map((spec) => (
                    <div key={spec.label} className="flex items-center justify-between gap-4 py-2.5">
                      <dt className="text-ink-muted">{spec.label}</dt>
                      <dd className="text-right font-medium text-ink">{spec.value}</dd>
                    </div>
                  ))}
                </dl>
              </Card>
            )}
          </div>
        </div>
      </div>

      {/* Customer Reviews & Verified Rating Breakdown */}
      <ProductReviewsSection
        product={product}
        onReviewsChanged={(nextReviews, nextAvg, nextCount) =>
          setProduct((prev) =>
            prev
              ? {
                  ...prev,
                  reviews: nextReviews,
                  ratingAverage: nextAvg,
                  reviewCount: nextCount,
                }
              : prev,
          )
        }
      />
    </div>
  );
}
