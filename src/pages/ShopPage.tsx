import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { CATEGORIES } from '../data/seedCatalog';
import { useRouter } from '../context/RouterContext';
import { fetchCategories, fetchProductsPage } from '../services/catalogService';
import type {
  AvailabilityFilter,
  CatalogSortOption,
  Category,
  PaginatedProductsResult,
} from '../types/store';
import { ProductCard } from '../components/product/ProductCard';
import { Button } from '../components/ui/Button';
import { EmptyState, ErrorState, ProductGridSkeleton } from '../components/ui/StateFeedback';

const PAGE_SIZE = 6;

const PRICE_PRESETS = [
  { id: 'all', label: 'All prices', min: '', max: '' },
  { id: 'under-100', label: 'Under ₦100', min: '', max: '100' },
  { id: '100-200', label: '₦100 – ₦200', min: '100', max: '200' },
  { id: 'over-200', label: '₦200+', min: '200', max: '' },
];

export function ShopPage() {
  const { searchParams, navigate } = useRouter();

  const [categories, setCategories] = useState<Category[]>(CATEGORIES);
  const [selectedCategory, setSelectedCategory] = useState<string>(
    searchParams.get('category') || 'all',
  );
  const [searchInput, setSearchInput] = useState<string>(searchParams.get('q') || '');
  const [debouncedSearch, setDebouncedSearch] = useState<string>(searchParams.get('q') || '');

  const [minPriceDollars, setMinPriceDollars] = useState<string>('');
  const [maxPriceDollars, setMaxPriceDollars] = useState<string>('');
  const [minRating, setMinRating] = useState<string>('all');
  const [availability, setAvailability] = useState<AvailabilityFilter>('all');
  const [discountedOnly, setDiscountedOnly] = useState<boolean>(false);
  const [sortBy, setSortBy] = useState<CatalogSortOption>('recommended');
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState<boolean>(false);

  const [result, setResult] = useState<PaginatedProductsResult>({
    items: [],
    totalCount: 0,
    page: 1,
    pageSize: PAGE_SIZE,
    totalPages: 1,
    source: 'local',
  });
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  // Sync URL params (when navigating from header search or category links)
  useEffect(() => {
    const urlCategory = searchParams.get('category') || 'all';
    const urlQuery = searchParams.get('q') || '';
    setSelectedCategory(urlCategory);
    setSearchInput(urlQuery);
    setDebouncedSearch(urlQuery);
    setCurrentPage(1);
  }, [searchParams]);

  // Debounce keyword input
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput);
      setCurrentPage(1);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    let active = true;
    fetchCategories()
      .then((list) => {
        if (active) setCategories(list);
      })
      .catch(() => {
        // Fallback categories remain active
      });
    return () => {
      active = false;
    };
  }, []);

  const loadProducts = useCallback(async () => {
    setLoading(true);
    setError(null);

    const parsedMin = minPriceDollars.trim() !== '' ? Number(minPriceDollars) : NaN;
    const parsedMax = maxPriceDollars.trim() !== '' ? Number(maxPriceDollars) : NaN;

    try {
      const data = await fetchProductsPage({
        search: debouncedSearch,
        category: selectedCategory,
        minPriceCents: !Number.isNaN(parsedMin) && parsedMin >= 0 ? Math.round(parsedMin * 100) : null,
        maxPriceCents: !Number.isNaN(parsedMax) && parsedMax >= 0 ? Math.round(parsedMax * 100) : null,
        minRating: minRating !== 'all' ? Number(minRating) : null,
        availability,
        discountedOnly,
        sort: sortBy,
        page: currentPage,
        pageSize: PAGE_SIZE,
      });
      setResult(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load products.');
    } finally {
      setLoading(false);
    }
  }, [
    debouncedSearch,
    selectedCategory,
    minPriceDollars,
    maxPriceDollars,
    minRating,
    availability,
    discountedOnly,
    sortBy,
    currentPage,
  ]);

  useEffect(() => {
    loadProducts();
  }, [loadProducts]);

  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (selectedCategory !== 'all') count += 1;
    if (minPriceDollars.trim() !== '' || maxPriceDollars.trim() !== '') count += 1;
    if (minRating !== 'all') count += 1;
    if (availability !== 'all') count += 1;
    if (discountedOnly) count += 1;
    if (debouncedSearch.trim() !== '') count += 1;
    return count;
  }, [
    selectedCategory,
    minPriceDollars,
    maxPriceDollars,
    minRating,
    availability,
    discountedOnly,
    debouncedSearch,
  ]);

  const handleCategorySelect = (slug: string) => {
    setSelectedCategory(slug);
    setCurrentPage(1);
    const params = new URLSearchParams();
    if (slug !== 'all') params.set('category', slug);
    if (searchInput.trim()) params.set('q', searchInput.trim());
    const qs = params.toString();
    navigate(qs ? `/shop?${qs}` : '/shop');
  };

  const handleResetFilters = () => {
    setSelectedCategory('all');
    setSearchInput('');
    setDebouncedSearch('');
    setMinPriceDollars('');
    setMaxPriceDollars('');
    setMinRating('all');
    setAvailability('all');
    setDiscountedOnly(false);
    setSortBy('recommended');
    setCurrentPage(1);
    navigate('/shop');
  };

  const rangeStart = result.totalCount === 0 ? 0 : (result.page - 1) * result.pageSize + 1;
  const rangeEnd = Math.min(result.totalCount, result.page * result.pageSize);

  const filterPanelContent = (
    <div className="space-y-6">
      {/* Category Filter */}
      <div>
        <h2 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">Category</h2>
        <div className="mt-3 space-y-1">
          <button
            type="button"
            onClick={() => handleCategorySelect('all')}
            className={[
              'flex min-h-[40px] w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm font-medium cursor-pointer transition-colors',
              selectedCategory === 'all'
                ? 'bg-accent-soft text-accent'
                : 'text-ink-secondary hover:bg-surface-muted hover:text-ink',
            ].join(' ')}
          >
            <span>All Products</span>
          </button>
          {categories.map((category) => (
            <button
              key={category.id}
              type="button"
              onClick={() => handleCategorySelect(category.slug)}
              className={[
                'flex min-h-[40px] w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm font-medium cursor-pointer transition-colors',
                selectedCategory === category.slug
                  ? 'bg-accent-soft text-accent'
                  : 'text-ink-secondary hover:bg-surface-muted hover:text-ink',
              ].join(' ')}
            >
              <span>{category.name}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Price Range Filter */}
      <div className="border-t border-border pt-5">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
          Price Range
        </h2>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {PRICE_PRESETS.map((preset) => {
            const active =
              minPriceDollars === preset.min && maxPriceDollars === preset.max;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => {
                  setMinPriceDollars(preset.min);
                  setMaxPriceDollars(preset.max);
                  setCurrentPage(1);
                }}
                className={[
                  'min-h-[36px] rounded-lg border px-2.5 py-1 text-xs font-medium cursor-pointer transition-colors',
                  active
                    ? 'border-accent bg-accent-soft text-accent'
                    : 'border-border-strong bg-surface text-ink-secondary hover:bg-surface-muted hover:text-ink',
                ].join(' ')}
              >
                {preset.label}
              </button>
            );
          })}
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <div>
            <label htmlFor="filter-min-price" className="block text-xs text-ink-muted">
              Min (₦)
            </label>
            <input
              id="filter-min-price"
              type="number"
              min={0}
              inputMode="numeric"
              placeholder="0"
              value={minPriceDollars}
              onChange={(e) => {
                setMinPriceDollars(e.target.value);
                setCurrentPage(1);
              }}
              className="mt-1 min-h-[40px] w-full rounded-lg border border-border-strong bg-surface px-2.5 text-sm text-ink tabular-nums focus:border-accent focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="filter-max-price" className="block text-xs text-ink-muted">
              Max (₦)
            </label>
            <input
              id="filter-max-price"
              type="number"
              min={0}
              inputMode="numeric"
              placeholder="500"
              value={maxPriceDollars}
              onChange={(e) => {
                setMaxPriceDollars(e.target.value);
                setCurrentPage(1);
              }}
              className="mt-1 min-h-[40px] w-full rounded-lg border border-border-strong bg-surface px-2.5 text-sm text-ink tabular-nums focus:border-accent focus:outline-none"
            />
          </div>
        </div>
      </div>

      {/* Availability Filter */}
      <div className="border-t border-border pt-5">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
          Availability
        </h2>
        <div className="mt-3 space-y-1.5">
          {(
            [
              { value: 'all', label: 'All Stock Statuses' },
              { value: 'in-stock', label: 'In Stock' },
              { value: 'low-stock', label: 'Low Stock (1–5 left)' },
              { value: 'out-of-stock', label: 'Out of Stock' },
            ] as Array<{ value: AvailabilityFilter; label: string }>
          ).map((opt) => (
            <label
              key={opt.value}
              className="flex min-h-[38px] cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1 text-sm text-ink-secondary hover:bg-surface-muted hover:text-ink"
            >
              <input
                type="radio"
                name="availability-filter"
                value={opt.value}
                checked={availability === opt.value}
                onChange={() => {
                  setAvailability(opt.value);
                  setCurrentPage(1);
                }}
                className="h-4 w-4 accent-accent"
              />
              <span>{opt.label}</span>
            </label>
          ))}
        </div>
      </div>

      {/* Rating Filter */}
      <div className="border-t border-border pt-5">
        <label
          htmlFor="filter-min-rating"
          className="block text-xs font-semibold uppercase tracking-wider text-ink-muted"
        >
          Customer Rating
        </label>
        <select
          id="filter-min-rating"
          value={minRating}
          onChange={(e) => {
            setMinRating(e.target.value);
            setCurrentPage(1);
          }}
          className="mt-2.5 min-h-[44px] w-full rounded-lg border border-border-strong bg-surface px-3 text-sm text-ink focus:border-accent focus:outline-none"
        >
          <option value="all">All ratings</option>
          <option value="4.5">4.5 stars & up</option>
          <option value="4">4.0 stars & up</option>
        </select>
      </div>

      {/* Discount Filter */}
      <div className="border-t border-border pt-5">
        <label className="flex min-h-[44px] cursor-pointer items-center gap-2.5 text-sm font-medium text-ink">
          <input
            type="checkbox"
            checked={discountedOnly}
            onChange={(e) => {
              setDiscountedOnly(e.target.checked);
              setCurrentPage(1);
            }}
            className="h-4 w-4 rounded accent-accent"
          />
          <span>Discounted / On Sale only</span>
        </label>
      </div>

      {activeFilterCount > 0 && (
        <div className="border-t border-border pt-4">
          <Button variant="outline" size="sm" fullWidth onClick={handleResetFilters}>
            Reset all filters
          </Button>
        </div>
      )}
    </div>
  );

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8 lg:py-12">
      {/* Page Header */}
      <div className="flex flex-col gap-4 border-b border-border pb-6">
        <div className="space-y-1.5">
          <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">Catalog</p>
          <h1 className="text-3xl font-bold tracking-tight text-ink sm:text-4xl">
            Shop Hardware & Accessories
          </h1>
          <p className="max-w-2xl text-sm text-ink-secondary sm:text-base">
            Search specifications, filter by price, rating, discount, and live stock availability.
          </p>
        </div>

        {/* Search + Sort + Mobile Filter Trigger */}
        <div className="flex flex-col gap-3 pt-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative flex-1 sm:max-w-md">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search by product name, spec, or SKU..."
              aria-label="Search products"
              className="min-h-[44px] w-full rounded-lg border border-border-strong bg-surface pl-10 pr-3.5 text-sm text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setMobileFiltersOpen((prev) => !prev)}
              aria-expanded={mobileFiltersOpen}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-border-strong bg-surface px-4 text-sm font-medium text-ink hover:bg-surface-muted lg:hidden cursor-pointer"
            >
              <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
              <span>Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}</span>
            </button>

            <div className="flex flex-1 items-center gap-2 sm:flex-initial">
              <label htmlFor="shop-sort" className="sr-only">
                Sort products
              </label>
              <select
                id="shop-sort"
                value={sortBy}
                onChange={(e) => {
                  setSortBy(e.target.value as CatalogSortOption);
                  setCurrentPage(1);
                }}
                className="min-h-[44px] w-full rounded-lg border border-border-strong bg-surface px-3.5 text-sm text-ink focus:border-accent focus:outline-none sm:w-auto"
              >
                <option value="recommended">Sort: Recommended</option>
                <option value="newest">Sort: Newest</option>
                <option value="price-asc">Price: Low to High</option>
                <option value="price-desc">Price: High to Low</option>
                <option value="rating-desc">Sort: Highest Rated</option>
              </select>
            </div>
          </div>
        </div>
      </div>

      {/* Mobile & Tablet Collapsible Filter Drawer */}
      {mobileFiltersOpen && (
        <div className="mt-5 rounded-xl border border-border bg-surface p-5 lg:hidden">
          <div className="mb-4 flex items-center justify-between border-b border-border pb-3">
            <span className="text-sm font-semibold text-ink">Filter Products</span>
            <button
              type="button"
              onClick={() => setMobileFiltersOpen(false)}
              aria-label="Close filters"
              className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-ink-muted hover:bg-surface-muted hover:text-ink cursor-pointer"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          {filterPanelContent}
        </div>
      )}

      {/* Main Catalog Layout: Sidebar Filters + Product Grid */}
      <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-12">
        <aside
          aria-label="Catalog filters"
          className="hidden lg:block lg:col-span-3"
        >
          <div className="sticky top-24 rounded-xl border border-border bg-surface p-5">
            {filterPanelContent}
          </div>
        </aside>

        <div className="lg:col-span-9">
          {/* Active Summary Bar */}
          <div className="mb-5 flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
            <span className="tabular-nums">
              {result.totalCount === 0
                ? '0 products found'
                : `Showing ${rangeStart}–${rangeEnd} of ${result.totalCount} products`}
            </span>
            {activeFilterCount > 0 && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="font-medium text-accent hover:underline cursor-pointer"
              >
                Clear all filters
              </button>
            )}
          </div>

          {loading ? (
            <ProductGridSkeleton count={PAGE_SIZE} />
          ) : error ? (
            <ErrorState
              title="Unable to load catalog"
              message={error}
              onRetry={loadProducts}
            />
          ) : result.items.length === 0 ? (
            <EmptyState
              title="No matching products found"
              description="Try adjusting your search keywords, price range, or availability filter."
              action={
                <Button variant="primary" onClick={handleResetFilters}>
                  Reset filters
                </Button>
              }
            />
          ) : (
            <>
              <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 xl:grid-cols-3">
                {result.items.map((product) => (
                  <ProductCard key={product.id} product={product} />
                ))}
              </div>

              {/* Pagination Controls */}
              {result.totalPages > 1 && (
                <nav
                  aria-label="Catalog pagination"
                  className="mt-10 flex flex-wrap items-center justify-between gap-4 border-t border-border pt-6"
                >
                  <p className="text-xs text-ink-muted tabular-nums">
                    Page {result.page} of {result.totalPages}
                  </p>
                  <div className="flex items-center gap-1.5">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={result.page <= 1}
                      onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                      leftIcon={<ChevronLeft className="h-4 w-4" />}
                    >
                      Previous
                    </Button>

                    {Array.from({ length: result.totalPages }).map((_, index) => {
                      const pageNum = index + 1;
                      const isCurrent = pageNum === result.page;
                      return (
                        <button
                          key={pageNum}
                          type="button"
                          aria-label={`Page ${pageNum}`}
                          aria-current={isCurrent ? 'page' : undefined}
                          onClick={() => setCurrentPage(pageNum)}
                          className={[
                            'inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg px-3 text-sm font-medium tabular-nums cursor-pointer transition-colors',
                            isCurrent
                              ? 'bg-ink text-white'
                              : 'border border-border-strong bg-surface text-ink hover:bg-surface-muted',
                          ].join(' ')}
                        >
                          {pageNum}
                        </button>
                      );
                    })}

                    <Button
                      variant="outline"
                      size="sm"
                      disabled={result.page >= result.totalPages}
                      onClick={() =>
                        setCurrentPage((p) => Math.min(result.totalPages, p + 1))
                      }
                      rightIcon={<ChevronRight className="h-4 w-4" />}
                    >
                      Next
                    </Button>
                  </div>
                </nav>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
