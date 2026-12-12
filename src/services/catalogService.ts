import { CATEGORIES, SEED_PRODUCTS } from '../data/seedCatalog';
import { getSupabaseClient, isSupabaseConfigured } from '../lib/supabase';
import type {
  CatalogQueryParams,
  Category,
  PaginatedProductsResult,
  Product,
  ProductCategorySlug,
  ProductImage,
  ProductReview,
} from '../types/store';
import {
  calculateRatingBreakdown,
  mergeProductReviewsWithLocal,
} from '../utils/reviewHelpers';

function sanitizeSearchFilter(input: string): string {
  return input.replace(/[,()%_\\*"']/g, ' ').trim().slice(0, 100);
}

function toCents(amount: number | string | null | undefined): number {
  if (amount === null || amount === undefined) return 0;
  return Math.round(Number(amount) * 100);
}

function findFallbackImages(slug: string, name: string): ProductImage[] {
  const localMatch = SEED_PRODUCTS.find((p) => p.slug === slug);
  if (localMatch) return localMatch.images;
  return [
    {
      id: `fallback-${slug}`,
      url: SEED_PRODUCTS[0].imageUrl,
      alt: name,
      displayOrder: 0,
    },
  ];
}

export async function fetchCategories(): Promise<Category[]> {
  const supabase = getSupabaseClient();
  if (!isSupabaseConfigured || !supabase) {
    return CATEGORIES;
  }

  const { data, error } = await supabase
    .from('categories')
    .select('*')
    .order('name', { ascending: true });

  if (error || !data || data.length === 0) {
    return CATEGORIES;
  }

  return data
    .filter((row) => (row as { is_active?: boolean }).is_active !== false)
    .map((row) => {
      const localCat = CATEGORIES.find((c) => c.slug === row.slug);
      return {
        id: row.id,
        slug: row.slug as ProductCategorySlug,
        name: row.name,
        description: row.description,
        imageUrl: row.image_url || localCat?.imageUrl,
      };
    });
}

const LOCAL_STOCK_STORAGE_KEY = 'sactechmart_local_stock_v1';

function readLocalStockOverrides(): Record<string, number> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(LOCAL_STOCK_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, number>) : {};
  } catch {
    return {};
  }
}

export function applyLocalStockUpdates(updates: Map<string, number>): void {
  if (updates.size === 0 || typeof window === 'undefined') return;
  try {
    const current = readLocalStockOverrides();
    updates.forEach((stockQuantity, productId) => {
      current[productId] = Math.max(0, Math.floor(stockQuantity));
    });
    window.localStorage.setItem(LOCAL_STOCK_STORAGE_KEY, JSON.stringify(current));
  } catch {
    // Ignore storage errors
  }
}

export function getLocalCatalogProducts(): Product[] {
  const overrides = readLocalStockOverrides();
  return SEED_PRODUCTS.map((product) => {
    const stockQuantity = Object.prototype.hasOwnProperty.call(overrides, product.id)
      ? Math.max(0, overrides[product.id])
      : product.stockQuantity;
    const mergedReviews = mergeProductReviewsWithLocal(product.id, product.reviews);
    const hasCustomReviews = mergedReviews.length !== product.reviews.length;

    if (hasCustomReviews) {
      const breakdown = calculateRatingBreakdown(mergedReviews);
      return {
        ...product,
        stockQuantity,
        reviews: mergedReviews,
        ratingAverage: breakdown.average,
        reviewCount: breakdown.totalCount,
      };
    }

    return stockQuantity !== product.stockQuantity
      ? { ...product, stockQuantity }
      : product;
  });
}

function applyLocalCatalogQuery(params: CatalogQueryParams): PaginatedProductsResult {
  const query = params.search.trim().toLowerCase();

  let filtered = getLocalCatalogProducts().filter((product) => {
    if (params.category !== 'all' && product.categorySlug !== params.category) {
      return false;
    }

    if (query) {
      const searchable = [
        product.name,
        product.shortDescription,
        product.description,
        product.categoryName,
        product.sku,
      ]
        .join(' ')
        .toLowerCase();
      if (!searchable.includes(query)) return false;
    }

    if (params.minPriceCents !== null && product.priceCents < params.minPriceCents) {
      return false;
    }
    if (params.maxPriceCents !== null && product.priceCents > params.maxPriceCents) {
      return false;
    }

    if (params.minRating !== null && product.ratingAverage < params.minRating) {
      return false;
    }

    if (params.availability === 'in-stock' && product.stockQuantity <= 0) {
      return false;
    }
    if (
      params.availability === 'low-stock' &&
      (product.stockQuantity <= 0 || product.stockQuantity > 5)
    ) {
      return false;
    }
    if (params.availability === 'out-of-stock' && product.stockQuantity > 0) {
      return false;
    }

    if (
      params.discountedOnly &&
      (!product.compareAtPriceCents || product.compareAtPriceCents <= product.priceCents)
    ) {
      return false;
    }

    return true;
  });

  filtered = [...filtered].sort((a, b) => {
    switch (params.sort) {
      case 'newest':
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      case 'price-asc':
        return a.priceCents - b.priceCents;
      case 'price-desc':
        return b.priceCents - a.priceCents;
      case 'rating-desc':
        if (b.ratingAverage !== a.ratingAverage) {
          return b.ratingAverage - a.ratingAverage;
        }
        return b.reviewCount - a.reviewCount;
      case 'recommended':
      default:
        if (a.featured !== b.featured) return a.featured ? -1 : 1;
        return b.reviewCount - a.reviewCount;
    }
  });

  const totalCount = filtered.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / params.pageSize));
  const safePage = Math.min(Math.max(1, params.page), totalPages);
  const start = (safePage - 1) * params.pageSize;

  return {
    items: filtered.slice(start, start + params.pageSize),
    totalCount,
    page: safePage,
    pageSize: params.pageSize,
    totalPages,
    source: 'local',
  };
}

interface SupabaseProductRow {
  id: string;
  category_id: string;
  name: string;
  slug: string;
  description: string;
  price: number;
  compare_at_price: number | null;
  stock_quantity: number;
  sku: string;
  is_active: boolean;
  created_at: string;
  categories: { id: string; name: string; slug: string } | null;
  product_images: Array<{
    id: string;
    image_url: string;
    alt_text: string;
    display_order: number;
  }> | null;
}

export async function fetchProductsPage(
  params: CatalogQueryParams,
): Promise<PaginatedProductsResult> {
  const supabase = getSupabaseClient();
  if (!isSupabaseConfigured || !supabase) {
    return applyLocalCatalogQuery(params);
  }

  let categoryIdFilter: string | null = null;
  if (params.category !== 'all') {
    const { data: catRow } = await supabase
      .from('categories')
      .select('id')
      .eq('slug', params.category)
      .maybeSingle();

    if (!catRow) {
      return {
        items: [],
        totalCount: 0,
        page: 1,
        pageSize: params.pageSize,
        totalPages: 1,
        source: 'supabase',
      };
    }
    categoryIdFilter = catRow.id;
  }

  let query = supabase
    .from('products')
    .select(
      'id, category_id, name, slug, description, price, compare_at_price, stock_quantity, sku, is_active, created_at, categories(id, name, slug), product_images(id, image_url, alt_text, display_order)',
      { count: 'exact' },
    )
    .eq('is_active', true);

  if (categoryIdFilter) {
    query = query.eq('category_id', categoryIdFilter);
  }

  const sanitizedSearch = sanitizeSearchFilter(params.search);
  if (sanitizedSearch) {
    query = query.or(
      `name.ilike.%${sanitizedSearch}%,description.ilike.%${sanitizedSearch}%,sku.ilike.%${sanitizedSearch}%`,
    );
  }

  if (params.minPriceCents !== null) {
    query = query.gte('price', params.minPriceCents / 100);
  }
  if (params.maxPriceCents !== null) {
    query = query.lte('price', params.maxPriceCents / 100);
  }

  if (params.availability === 'in-stock') {
    query = query.gt('stock_quantity', 0);
  } else if (params.availability === 'low-stock') {
    query = query.gte('stock_quantity', 1).lte('stock_quantity', 5);
  } else if (params.availability === 'out-of-stock') {
    query = query.eq('stock_quantity', 0);
  }

  if (params.discountedOnly) {
    query = query.not('compare_at_price', 'is', null);
  }

  if (params.sort === 'newest') {
    query = query.order('created_at', { ascending: false });
  } else if (params.sort === 'price-asc') {
    query = query.order('price', { ascending: true });
  } else if (params.sort === 'price-desc') {
    query = query.order('price', { ascending: false });
  } else {
    query = query.order('created_at', { ascending: false });
  }

  // When rating filters/sorting are active we need aggregated ratings across matched items
  const needsRatingPostProcess = params.minRating !== null || params.sort === 'rating-desc';
  const from = (Math.max(1, params.page) - 1) * params.pageSize;
  const to = from + params.pageSize - 1;

  if (!needsRatingPostProcess) {
    query = query.range(from, to);
  }

  const { data, count, error } = await query;

  if (error) {
    throw new Error(error.message || 'Failed to load products from catalog.');
  }

  const rows = (data ?? []) as unknown as SupabaseProductRow[];
  if (rows.length === 0) {
    return {
      items: [],
      totalCount: count ?? 0,
      page: 1,
      pageSize: params.pageSize,
      totalPages: 1,
      source: 'supabase',
    };
  }

  const productIds = rows.map((r) => r.id);
  const { data: reviewRows } = await supabase
    .from('public_product_reviews')
    .select('product_id, rating')
    .in('product_id', productIds);

  const ratingStats = new Map<string, { sum: number; count: number }>();
  for (const r of reviewRows ?? []) {
    const existing = ratingStats.get(r.product_id) ?? { sum: 0, count: 0 };
    ratingStats.set(r.product_id, {
      sum: existing.sum + r.rating,
      count: existing.count + 1,
    });
  }

  let mapped: Product[] = rows.map((row) => {
    const localSeed = SEED_PRODUCTS.find((p) => p.slug === row.slug);
    const dbImages = (row.product_images ?? [])
      .slice()
      .sort((a, b) => a.display_order - b.display_order)
      .map((img) => ({
        id: img.id,
        url: img.image_url,
        alt: img.alt_text || row.name,
        displayOrder: img.display_order,
      }));
    const gallery = dbImages.length > 0 ? dbImages : findFallbackImages(row.slug, row.name);
    const stats = ratingStats.get(row.id);

    const priceCents = toCents(row.price);
    const compareAtPriceCents =
      row.compare_at_price !== null ? toCents(row.compare_at_price) : null;

    return {
      id: row.id,
      slug: row.slug,
      sku: row.sku,
      name: row.name,
      categorySlug: (row.categories?.slug || 'connectivity') as ProductCategorySlug,
      categoryName: row.categories?.name || 'Hardware',
      shortDescription:
        localSeed?.shortDescription ||
        (row.description.length > 110
          ? `${row.description.slice(0, 107).trim()}...`
          : row.description),
      description: row.description,
      priceCents,
      compareAtPriceCents:
        compareAtPriceCents && compareAtPriceCents > priceCents ? compareAtPriceCents : null,
      stockQuantity: row.stock_quantity,
      imageUrl: gallery[0].url,
      images: gallery,
      variants: localSeed?.variants ?? ['Standard'],
      ratingAverage:
        stats && stats.count > 0
          ? Number((stats.sum / stats.count).toFixed(1))
          : localSeed?.ratingAverage ?? 0,
      reviewCount: stats && stats.count > 0 ? stats.count : 0,
      featured: localSeed?.featured ?? false,
      createdAt: row.created_at,
      specs: localSeed?.specs ?? [],
      reviews: [],
    };
  });

  if (params.minRating !== null) {
    mapped = mapped.filter((p) => p.ratingAverage >= (params.minRating ?? 0));
  }

  if (params.sort === 'rating-desc') {
    mapped = mapped.sort((a, b) => {
      if (b.ratingAverage !== a.ratingAverage) return b.ratingAverage - a.ratingAverage;
      return b.reviewCount - a.reviewCount;
    });
  }

  const totalCount = needsRatingPostProcess ? mapped.length : count ?? mapped.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / params.pageSize));
  const safePage = Math.min(Math.max(1, params.page), totalPages);
  const items = needsRatingPostProcess
    ? mapped.slice((safePage - 1) * params.pageSize, safePage * params.pageSize)
    : mapped;

  return {
    items,
    totalCount,
    page: safePage,
    pageSize: params.pageSize,
    totalPages,
    source: 'supabase',
  };
}

export async function fetchProductBySlug(slug: string): Promise<Product | null> {
  const supabase = getSupabaseClient();
  if (!isSupabaseConfigured || !supabase) {
    return getLocalCatalogProducts().find((p) => p.slug === slug) ?? null;
  }

  const { data, error } = await supabase
    .from('products')
    .select(
      'id, category_id, name, slug, description, price, compare_at_price, stock_quantity, sku, is_active, created_at, categories(id, name, slug), product_images(id, image_url, alt_text, display_order)',
    )
    .eq('slug', slug)
    .eq('is_active', true)
    .maybeSingle();

  if (error) {
    throw new Error(error.message || 'Unable to load product details.');
  }
  if (!data) return null;

  const row = data as unknown as SupabaseProductRow;
  const localSeed = SEED_PRODUCTS.find((p) => p.slug === row.slug);

  const { data: reviewRows } = await supabase
    .from('public_product_reviews')
    .select('id, product_id, rating, comment, created_at, reviewer_name, verified_purchase')
    .eq('product_id', row.id)
    .order('created_at', { ascending: false });

  const reviews: ProductReview[] = (reviewRows ?? []).map((r) => ({
    id: r.id,
    authorName: r.reviewer_name,
    rating: r.rating,
    comment: r.comment,
    createdAt: r.created_at,
    verifiedPurchase: r.verified_purchase,
  }));

  const ratingAverage =
    reviews.length > 0
      ? Number(
          (reviews.reduce((sum, item) => sum + item.rating, 0) / reviews.length).toFixed(1),
        )
      : 0;

  const dbImages = (row.product_images ?? [])
    .slice()
    .sort((a, b) => a.display_order - b.display_order)
    .map((img) => ({
      id: img.id,
      url: img.image_url,
      alt: img.alt_text || row.name,
      displayOrder: img.display_order,
    }));
  const gallery = dbImages.length > 0 ? dbImages : findFallbackImages(row.slug, row.name);

  const priceCents = toCents(row.price);
  const compareAtPriceCents =
    row.compare_at_price !== null ? toCents(row.compare_at_price) : null;

  return {
    id: row.id,
    slug: row.slug,
    sku: row.sku,
    name: row.name,
    categorySlug: (row.categories?.slug || 'connectivity') as ProductCategorySlug,
    categoryName: row.categories?.name || 'Hardware',
    shortDescription: localSeed?.shortDescription || row.description,
    description: row.description,
    priceCents,
    compareAtPriceCents:
      compareAtPriceCents && compareAtPriceCents > priceCents ? compareAtPriceCents : null,
    stockQuantity: row.stock_quantity,
    imageUrl: gallery[0].url,
    images: gallery,
    variants: localSeed?.variants ?? ['Standard'],
    ratingAverage,
    reviewCount: reviews.length,
    featured: localSeed?.featured ?? false,
    createdAt: row.created_at,
    specs: localSeed?.specs ?? [],
    reviews,
  };
}

export async function fetchProductsByIds(
  productIds: string[],
): Promise<Map<string, Product>> {
  const uniqueIds = Array.from(new Set(productIds.filter(Boolean)));
  const result = new Map<string, Product>();
  if (uniqueIds.length === 0) return result;

  const supabase = getSupabaseClient();
  if (!isSupabaseConfigured || !supabase) {
    const localProducts = getLocalCatalogProducts();
    for (const id of uniqueIds) {
      const found = localProducts.find((p) => p.id === id);
      if (found) result.set(found.id, found);
    }
    return result;
  }

  const { data, error } = await supabase
    .from('products')
    .select(
      'id, category_id, name, slug, description, price, compare_at_price, stock_quantity, sku, is_active, created_at, categories(id, name, slug), product_images(id, image_url, alt_text, display_order)',
    )
    .in('id', uniqueIds)
    .eq('is_active', true);

  if (error) {
    throw new Error(error.message || 'Unable to verify product stock availability.');
  }

  const rows = (data ?? []) as unknown as SupabaseProductRow[];
  for (const row of rows) {
    const localSeed = SEED_PRODUCTS.find((p) => p.slug === row.slug);
    const dbImages = (row.product_images ?? [])
      .slice()
      .sort((a, b) => a.display_order - b.display_order)
      .map((img) => ({
        id: img.id,
        url: img.image_url,
        alt: img.alt_text || row.name,
        displayOrder: img.display_order,
      }));
    const gallery = dbImages.length > 0 ? dbImages : findFallbackImages(row.slug, row.name);
    const priceCents = toCents(row.price);
    const compareAtPriceCents =
      row.compare_at_price !== null ? toCents(row.compare_at_price) : null;

    result.set(row.id, {
      id: row.id,
      slug: row.slug,
      sku: row.sku,
      name: row.name,
      categorySlug: (row.categories?.slug || 'connectivity') as ProductCategorySlug,
      categoryName: row.categories?.name || 'Hardware',
      shortDescription: localSeed?.shortDescription || row.description,
      description: row.description,
      priceCents,
      compareAtPriceCents:
        compareAtPriceCents && compareAtPriceCents > priceCents ? compareAtPriceCents : null,
      stockQuantity: row.stock_quantity,
      imageUrl: gallery[0].url,
      images: gallery,
      variants: localSeed?.variants ?? ['Standard'],
      ratingAverage: localSeed?.ratingAverage ?? 0,
      reviewCount: localSeed?.reviewCount ?? 0,
      featured: localSeed?.featured ?? false,
      createdAt: row.created_at,
      specs: localSeed?.specs ?? [],
      reviews: [],
    });
  }

  return result;
}

