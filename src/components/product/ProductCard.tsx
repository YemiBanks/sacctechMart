import React from 'react';
import { CheckCircle2, Clock, ShoppingBag, Star, XCircle } from 'lucide-react';
import type { Product } from '../../types/store';
import { formatCurrency, getDiscountPercent, getStockLabel } from '../../utils/format';
import { useRouter } from '../../context/RouterContext';
import { useStorefront } from '../../context/StorefrontContext';
import { Button } from '../ui/Button';
import { SafeImage } from '../ui/SafeImage';

interface ProductCardProps {
  product: Product;
}

export function ProductCard({ product }: ProductCardProps) {
  const { navigate } = useRouter();
  const { addToCart, getProductCartQuantity } = useStorefront();

  const stock = getStockLabel(product.stockQuantity);
  const outOfStock = product.stockQuantity <= 0;
  const inCartQty = getProductCartQuantity(product.id);
  const maxInCart = !outOfStock && inCartQty >= product.stockQuantity;
  const discountPercent = getDiscountPercent(product.priceCents, product.compareAtPriceCents);

  const handleOpenProduct = () => {
    navigate(`/product/${product.slug}`);
  };

  return (
    <article className="group flex h-full flex-col overflow-hidden rounded-xl border border-border bg-surface shadow-[var(--shadow-card)] transition-[transform,box-shadow] duration-150 ease-out hover:-translate-y-0.5 hover:shadow-[var(--shadow-card-hover)]">
      <a
        href={`/product/${product.slug}`}
        onClick={(e) => {
          e.preventDefault();
          handleOpenProduct();
        }}
        className="block aspect-[4/3] w-full overflow-hidden bg-surface-muted focus-visible:outline-offset-[-2px]"
      >
        <SafeImage
          src={product.imageUrl}
          alt={product.name}
          fallbackTitle={product.name}
          loading="lazy"
          className="h-full w-full object-cover transition-transform duration-200 ease-out group-hover:scale-[1.02]"
        />
      </a>

      <div className="flex flex-1 flex-col justify-between gap-4 p-5">
        <div className="space-y-2">
          {/* Row 1: Category & Stock Status */}
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-medium uppercase tracking-wider text-ink-muted truncate">
              {product.categoryName}
            </span>
            <span
              className={[
                'inline-flex items-center gap-1 font-medium whitespace-nowrap shrink-0',
                stock.tone === 'success'
                  ? 'text-success'
                  : stock.tone === 'warning'
                    ? 'text-warning'
                    : 'text-danger',
              ].join(' ')}
            >
              {stock.tone === 'success' && (
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              )}
              {stock.tone === 'warning' && (
                <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              )}
              {stock.tone === 'danger' && (
                <XCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              )}
              <span>{stock.shortLabel}</span>
            </span>
          </div>

          {/* Row 2: Product Name */}
          <h3 className="text-base font-semibold leading-snug text-ink">
            <a
              href={`/product/${product.slug}`}
              onClick={(e) => {
                e.preventDefault();
                handleOpenProduct();
              }}
              className="hover:text-accent transition-colors"
            >
              {product.name}
            </a>
          </h3>

          {/* Row 3: Rating & Review Count */}
          <div className="flex items-center gap-1.5 text-xs text-ink-muted tabular-nums">
            <Star
              className={`h-3.5 w-3.5 shrink-0 ${
                product.reviewCount > 0
                  ? 'fill-amber-500 text-amber-500'
                  : 'text-slate-300'
              }`}
              aria-hidden="true"
            />
            <span className="font-semibold text-ink">
              {product.reviewCount > 0 ? product.ratingAverage.toFixed(1) : 'New'}
            </span>
            <span>
              ({product.reviewCount} {product.reviewCount === 1 ? 'review' : 'reviews'})
            </span>
            {discountPercent !== null && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-semibold text-accent">Save {discountPercent}%</span>
              </>
            )}
          </div>

          <p className="line-clamp-2 text-sm leading-relaxed text-ink-secondary">
            {product.shortDescription}
          </p>
        </div>

        {/* Row 4: Price (+ Compare-at Price) & Add to Cart */}
        <div className="flex items-center justify-between gap-3 border-t border-border pt-4">
          <div className="flex flex-col">
            <div className="flex items-baseline gap-2">
              <span className="font-mono text-[15px] font-semibold tabular-nums text-ink">
                {formatCurrency(product.priceCents)}
              </span>
              {product.compareAtPriceCents &&
                product.compareAtPriceCents > product.priceCents && (
                  <span className="font-mono text-xs tabular-nums text-ink-muted line-through">
                    {formatCurrency(product.compareAtPriceCents)}
                  </span>
                )}
            </div>
          </div>

          <Button
            variant={outOfStock || maxInCart ? 'outline' : 'primary'}
            size="sm"
            disabled={outOfStock || maxInCart}
            onClick={() => addToCart(product)}
            leftIcon={!outOfStock ? <ShoppingBag className="h-3.5 w-3.5" /> : undefined}
          >
            {outOfStock ? 'Out of Stock' : maxInCart ? 'Max in Cart' : 'Add to Cart'}
          </Button>
        </div>
      </div>
    </article>
  );
}
