import crypto from 'node:crypto';
import type {
  AdminCategoryRecord,
  AdminCustomerRecord,
  AdminOverviewData,
  AdminProductImageInput,
  AdminProductRecord,
  AdminReviewRecord,
  ContactMessageRecord,
  ContactMessageStatus,
  OrderLineItem,
  OrderRecord,
  OrderStatus,
  PaymentStatus,
} from '../../src/types/store';
import { getSupabaseAdminClient, isSupabaseServerConfigured } from '../payments/orderPaymentStore';

export class AdminApiError extends Error {
  httpStatus: number;
  code: string;

  constructor(code: string, message: string, httpStatus = 400) {
    super(message);
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

export interface VerifiedAdminCaller {
  userId: string;
  email: string;
  role: 'admin';
}

const ALLOWED_ORDER_STATUSES: readonly OrderStatus[] = [
  'pending',
  'confirmed',
  'processing',
  'shipped',
  'delivered',
  'cancelled',
];

const ALLOWED_MESSAGE_STATUSES: readonly ContactMessageStatus[] = ['new', 'reviewed', 'resolved'];

function toCents(amount: number | string | null | undefined): number {
  if (amount === null || amount === undefined) return 0;
  return Math.round(Number(amount) * 100);
}

function centsToDecimal(cents: number): number {
  return Number((cents / 100).toFixed(2));
}

function isMissingColumnOrRelationError(
  error: { code?: string; message?: string } | null | undefined,
): boolean {
  if (!error) return false;
  const code = error.code || '';
  const msg = (error.message || '').toLowerCase();
  return (
    code === 'PGRST205' ||
    code === 'PGRST204' ||
    code === '42P01' ||
    code === '42703' ||
    msg.includes('schema cache') ||
    msg.includes('does not exist') ||
    msg.includes('could not find the')
  );
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function assertUuid(value: unknown, label = 'Record ID'): string {
  const clean = typeof value === 'string' ? value.trim() : '';
  if (!UUID_REGEX.test(clean)) {
    throw new AdminApiError('INVALID_INPUT', `${label} is invalid.`, 400);
  }
  return clean;
}

export function isValidSlug(slug: string): boolean {
  return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug);
}

export function slugifyText(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120);
}

export function isSafeAssetOrHttpUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function normalizeImages(
  images: unknown,
  fallbackAlt: string,
): AdminProductImageInput[] {
  if (!Array.isArray(images)) return [];
  const cleaned: AdminProductImageInput[] = [];
  for (let i = 0; i < Math.min(images.length, 10); i += 1) {
    const item = images[i];
    if (!item || typeof item !== 'object') continue;
    const rawUrl = typeof (item as { url?: unknown }).url === 'string' ? (item as { url: string }).url.trim() : '';
    if (!rawUrl) continue;
    if (!isSafeAssetOrHttpUrl(rawUrl)) {
      throw new AdminApiError(
        'INVALID_IMAGE_URL',
        'Product image URLs must use http://, https://, or a valid local / asset path.',
        400,
      );
    }
    const rawAlt =
      typeof (item as { alt?: unknown }).alt === 'string'
        ? (item as { alt: string }).alt.trim()
        : '';
    cleaned.push({
      id: typeof (item as { id?: unknown }).id === 'string' ? (item as { id: string }).id : undefined,
      url: rawUrl,
      alt: (rawAlt || fallbackAlt).slice(0, 255),
      displayOrder: i,
    });
  }
  return cleaned;
}

function requireAdminSupabase() {
  const admin = getSupabaseAdminClient();
  if (!isSupabaseServerConfigured() || !admin) {
    throw new AdminApiError(
      'SUPABASE_NOT_CONFIGURED',
      'Supabase server credentials are required for admin management operations.',
      503,
    );
  }
  return admin;
}

export async function requireAdminCaller(headers: {
  authorization?: string | string[];
}): Promise<VerifiedAdminCaller> {
  const rawAuth = Array.isArray(headers.authorization)
    ? headers.authorization[0]
    : headers.authorization;

  if (!rawAuth || !rawAuth.toLowerCase().startsWith('bearer ')) {
    throw new AdminApiError('UNAUTHORIZED', 'Authentication token is required.', 401);
  }

  const jwt = rawAuth.slice(7).trim();
  if (!jwt) {
    throw new AdminApiError('UNAUTHORIZED', 'Authentication token is required.', 401);
  }

  const admin = requireAdminSupabase();
  const { data: userData, error: userError } = await admin.auth.getUser(jwt);
  if (userError || !userData?.user?.id) {
    throw new AdminApiError('UNAUTHORIZED', 'Your session is invalid or has expired.', 401);
  }

  const { data: profile, error: profileError } = await admin
    .from('profiles')
    .select('*')
    .eq('id', userData.user.id)
    .maybeSingle();

  if (profileError) {
    throw new AdminApiError('PROFILE_LOOKUP_FAILED', 'Unable to verify administrator privileges.', 500);
  }

  if (!profile || profile.role !== 'admin') {
    throw new AdminApiError(
      'FORBIDDEN',
      'Administrator access is required for this operation.',
      403,
    );
  }

  if ((profile as { is_active?: boolean }).is_active === false) {
    throw new AdminApiError(
      'ACCOUNT_DISABLED',
      'This administrator account is currently deactivated.',
      403,
    );
  }

  return {
    userId: userData.user.id,
    email: userData.user.email || '',
    role: 'admin',
  };
}

// ============================================================================
// Helper: Paginated Auth Users Lookup (Sanitized — No Passwords/Tokens)
// ============================================================================

interface SafeAuthUserMeta {
  id: string;
  email: string;
  emailConfirmed: boolean;
  createdAt: string;
  lastSignInAt: string | null;
}

async function listSafeAuthUsersMap(): Promise<Map<string, SafeAuthUserMeta>> {
  const admin = requireAdminSupabase();
  const map = new Map<string, SafeAuthUserMeta>();

  let page = 1;
  const perPage = 200;
  // Cap iterations safely to avoid unbounded loops
  for (let i = 0; i < 20; i += 1) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage });
    if (error || !data?.users || data.users.length === 0) break;

    for (const u of data.users) {
      map.set(u.id, {
        id: u.id,
        email: u.email || '',
        emailConfirmed: Boolean(u.email_confirmed_at),
        createdAt: u.created_at,
        lastSignInAt: u.last_sign_in_at ?? null,
      });
    }

    if (data.users.length < perPage) break;
    page += 1;
  }

  return map;
}

// ============================================================================
// Categories CRUD
// ============================================================================

export async function listAdminCategories(): Promise<AdminCategoryRecord[]> {
  const admin = requireAdminSupabase();
  const [{ data: categories, error: catErr }, { data: products, error: prodErr }] =
    await Promise.all([
      admin.from('categories').select('*').order('name', { ascending: true }),
      admin.from('products').select('id, category_id'),
    ]);

  if (catErr) {
    throw new AdminApiError('CATEGORY_LOAD_FAILED', catErr.message, 500);
  }
  if (prodErr) {
    throw new AdminApiError('PRODUCT_LOAD_FAILED', prodErr.message, 500);
  }

  const counts = new Map<string, number>();
  for (const p of products ?? []) {
    counts.set(p.category_id, (counts.get(p.category_id) ?? 0) + 1);
  }

  return (categories ?? []).map((row) => ({
    id: row.id,
    name: row.name,
    slug: row.slug,
    description: row.description || '',
    imageUrl: row.image_url ?? null,
    isActive: (row as { is_active?: boolean }).is_active ?? true,
    productCount: counts.get(row.id) ?? 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));
}

export async function createAdminCategory(input: {
  name?: string;
  slug?: string;
  description?: string;
  imageUrl?: string | null;
  isActive?: boolean;
}): Promise<AdminCategoryRecord> {
  const admin = requireAdminSupabase();
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  if (name.length < 2 || name.length > 120) {
    throw new AdminApiError('INVALID_INPUT', 'Category name must be between 2 and 120 characters.', 400);
  }

  const slug = typeof input.slug === 'string' && input.slug.trim() ? slugifyText(input.slug) : slugifyText(name);
  if (!isValidSlug(slug)) {
    throw new AdminApiError(
      'INVALID_SLUG',
      'Category slug must contain lowercase letters, numbers, and hyphens only.',
      400,
    );
  }

  const description = typeof input.description === 'string' ? input.description.trim() : '';
  const rawImg = typeof input.imageUrl === 'string' ? input.imageUrl.trim() : '';
  if (rawImg && !isSafeAssetOrHttpUrl(rawImg)) {
    throw new AdminApiError(
      'INVALID_IMAGE_URL',
      'Category image URL must use http://, https://, or a valid / path.',
      400,
    );
  }

  const isActive = input.isActive !== false;
  const insertPayload: Record<string, unknown> = {
    name,
    slug,
    description,
    image_url: rawImg || null,
    is_active: isActive,
  };

  let { data, error } = await admin
    .from('categories')
    .insert(insertPayload as never)
    .select('*')
    .single();

  if (error && isMissingColumnOrRelationError(error)) {
    delete insertPayload.is_active;
    const retry = await admin
      .from('categories')
      .insert(insertPayload as never)
      .select('*')
      .single();
    data = retry.data;
    error = retry.error;
  }

  if (error || !data) {
    if (error?.code === '23505') {
      throw new AdminApiError('DUPLICATE_SLUG', 'A category with this slug already exists.', 409);
    }
    throw new AdminApiError('CATEGORY_CREATE_FAILED', error?.message || 'Unable to create category.', 400);
  }

  return {
    id: data.id,
    name: data.name,
    slug: data.slug,
    description: data.description || '',
    imageUrl: data.image_url ?? null,
    isActive: (data as { is_active?: boolean }).is_active ?? true,
    productCount: 0,
    createdAt: data.created_at,
    updatedAt: data.updated_at,
  };
}

export async function updateAdminCategory(
  categoryId: string,
  input: {
    name?: string;
    slug?: string;
    description?: string;
    imageUrl?: string | null;
    isActive?: boolean;
  },
): Promise<AdminCategoryRecord> {
  const admin = requireAdminSupabase();
  const validCategoryId = assertUuid(categoryId, 'Category ID');

  const patch: Record<string, unknown> = {};

  if (input.name !== undefined) {
    const name = input.name.trim();
    if (name.length < 2 || name.length > 120) {
      throw new AdminApiError('INVALID_INPUT', 'Category name must be between 2 and 120 characters.', 400);
    }
    patch.name = name;
  }

  if (input.slug !== undefined) {
    const slug = slugifyText(input.slug);
    if (!isValidSlug(slug)) {
      throw new AdminApiError(
        'INVALID_SLUG',
        'Category slug must contain lowercase letters, numbers, and hyphens only.',
        400,
      );
    }
    patch.slug = slug;
  }

  if (input.description !== undefined) {
    patch.description = input.description.trim();
  }

  if (input.imageUrl !== undefined) {
    const rawImg = typeof input.imageUrl === 'string' ? input.imageUrl.trim() : '';
    if (rawImg && !isSafeAssetOrHttpUrl(rawImg)) {
      throw new AdminApiError(
        'INVALID_IMAGE_URL',
        'Category image URL must use http://, https://, or a valid / path.',
        400,
      );
    }
    patch.image_url = rawImg || null;
  }

  if (input.isActive !== undefined) {
    patch.is_active = Boolean(input.isActive);
  }

  const { data, error } = await admin
    .from('categories')
    .update(patch as never)
    .eq('id', validCategoryId)
    .select('*')
    .maybeSingle();

  if (error) {
    if (isMissingColumnOrRelationError(error) && 'is_active' in patch) {
      throw new AdminApiError(
        'MIGRATION_REQUIRED',
        'Run migration 0005_admin_and_contact.sql in Supabase to enable category activation toggling.',
        400,
      );
    }
    if (error.code === '23505') {
      throw new AdminApiError('DUPLICATE_SLUG', 'Another category already uses this slug.', 409);
    }
    throw new AdminApiError('CATEGORY_UPDATE_FAILED', error.message, 400);
  }

  if (!data) {
    throw new AdminApiError('NOT_FOUND', 'Category not found.', 404);
  }

  const { count } = await admin
    .from('products')
    .select('id', { count: 'exact', head: true })
    .eq('category_id', validCategoryId);

  return {
    id: data.id,
    name: data.name,
    slug: data.slug,
    description: data.description || '',
    imageUrl: data.image_url ?? null,
    isActive: (data as { is_active?: boolean }).is_active ?? true,
    productCount: count ?? 0,
    createdAt: data.created_at,
    updatedAt: data.updated_at,
  };
}

export async function deleteAdminCategory(categoryId: string): Promise<void> {
  const admin = requireAdminSupabase();
  const validCategoryId = assertUuid(categoryId, 'Category ID');

  const { count, error: countErr } = await admin
    .from('products')
    .select('id', { count: 'exact', head: true })
    .eq('category_id', validCategoryId);

  if (countErr) {
    console.error('[deleteAdminCategory:count]', countErr.message);
    throw new AdminApiError('CATEGORY_CHECK_FAILED', 'Unable to verify category usage.', 500);
  }

  if ((count ?? 0) > 0) {
    throw new AdminApiError(
      'CATEGORY_IN_USE',
      `Cannot delete this category because ${count} product${count === 1 ? ' still belongs' : 's still belong'} to it. Reassign those products or deactivate the category instead.`,
      409,
    );
  }

  const { data, error } = await admin
    .from('categories')
    .delete()
    .eq('id', validCategoryId)
    .select('id')
    .maybeSingle();

  if (error) {
    if (error.code === '23503') {
      throw new AdminApiError(
        'CATEGORY_IN_USE',
        'This category is referenced by existing products and cannot be deleted.',
        409,
      );
    }
    throw new AdminApiError('CATEGORY_DELETE_FAILED', error.message, 400);
  }

  if (!data) {
    throw new AdminApiError('NOT_FOUND', 'Category not found.', 404);
  }
}

// ============================================================================
// Products & Inventory CRUD
// ============================================================================

interface RawAdminProductRow {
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
  updated_at: string;
  categories: { id: string; name: string; slug: string } | null;
  product_images: Array<{
    id: string;
    image_url: string;
    alt_text: string;
    display_order: number;
  }> | null;
}

function mapAdminProductRow(
  row: RawAdminProductRow,
  reviewStats?: { sum: number; count: number },
): AdminProductRecord {
  const priceCents = toCents(row.price);
  const compareCents =
    row.compare_at_price !== null ? toCents(row.compare_at_price) : null;

  return {
    id: row.id,
    categoryId: row.category_id,
    categoryName: row.categories?.name || 'Uncategorized',
    categorySlug: row.categories?.slug || 'hardware',
    name: row.name,
    slug: row.slug,
    sku: row.sku,
    description: row.description || '',
    priceCents,
    compareAtPriceCents: compareCents && compareCents > priceCents ? compareCents : null,
    stockQuantity: row.stock_quantity,
    isActive: row.is_active,
    images: (row.product_images ?? [])
      .slice()
      .sort((a, b) => a.display_order - b.display_order)
      .map((img) => ({
        id: img.id,
        url: img.image_url,
        alt: img.alt_text || row.name,
        displayOrder: img.display_order,
      })),
    ratingAverage:
      reviewStats && reviewStats.count > 0
        ? Number((reviewStats.sum / reviewStats.count).toFixed(1))
        : 0,
    reviewCount: reviewStats?.count ?? 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function listAdminProducts(): Promise<AdminProductRecord[]> {
  const admin = requireAdminSupabase();
  const [{ data: products, error: prodErr }, { data: reviews }] = await Promise.all([
    admin
      .from('products')
      .select(
        'id, category_id, name, slug, description, price, compare_at_price, stock_quantity, sku, is_active, created_at, updated_at, categories(id, name, slug), product_images(id, image_url, alt_text, display_order)',
      )
      .order('created_at', { ascending: false }),
    admin.from('reviews').select('product_id, rating'),
  ]);

  if (prodErr) {
    throw new AdminApiError('PRODUCT_LOAD_FAILED', prodErr.message, 500);
  }

  const statsMap = new Map<string, { sum: number; count: number }>();
  for (const r of reviews ?? []) {
    const existing = statsMap.get(r.product_id) ?? { sum: 0, count: 0 };
    statsMap.set(r.product_id, {
      sum: existing.sum + r.rating,
      count: existing.count + 1,
    });
  }

  return ((products ?? []) as unknown as RawAdminProductRow[]).map((row) =>
    mapAdminProductRow(row, statsMap.get(row.id)),
  );
}

export async function createAdminProduct(input: {
  name?: string;
  slug?: string;
  sku?: string;
  categoryId?: string;
  description?: string;
  priceCents?: number;
  compareAtPriceCents?: number | null;
  stockQuantity?: number;
  isActive?: boolean;
  images?: AdminProductImageInput[];
}): Promise<AdminProductRecord> {
  const admin = requireAdminSupabase();

  const name = typeof input.name === 'string' ? input.name.trim() : '';
  if (name.length < 2 || name.length > 180) {
    throw new AdminApiError('INVALID_INPUT', 'Product name must be between 2 and 180 characters.', 400);
  }

  const slug =
    typeof input.slug === 'string' && input.slug.trim()
      ? slugifyText(input.slug)
      : slugifyText(name);
  if (!isValidSlug(slug)) {
    throw new AdminApiError(
      'INVALID_SLUG',
      'Product slug must contain lowercase letters, numbers, and hyphens only.',
      400,
    );
  }

  const sku = typeof input.sku === 'string' ? input.sku.trim().toUpperCase() : '';
  if (sku.length < 2 || sku.length > 64) {
    throw new AdminApiError('INVALID_INPUT', 'SKU must be between 2 and 64 characters.', 400);
  }

  const categoryId = assertUuid(input.categoryId, 'Category ID');

  const priceCents = Number(input.priceCents);
  if (!Number.isFinite(priceCents) || priceCents < 0) {
    throw new AdminApiError('INVALID_PRICE', 'Price must be 0 or greater.', 400);
  }

  const compareAtPriceCents =
    input.compareAtPriceCents !== null && input.compareAtPriceCents !== undefined
      ? Number(input.compareAtPriceCents)
      : null;

  if (compareAtPriceCents !== null) {
    if (!Number.isFinite(compareAtPriceCents) || compareAtPriceCents < priceCents) {
      throw new AdminApiError(
        'INVALID_COMPARE_PRICE',
        'Compare-at price must be greater than or equal to the selling price.',
        400,
      );
    }
  }

  const stockQuantity = Number(input.stockQuantity ?? 0);
  if (!Number.isInteger(stockQuantity) || stockQuantity < 0) {
    throw new AdminApiError(
      'INVALID_STOCK',
      'Stock quantity must be a whole number of 0 or greater.',
      400,
    );
  }

  const description =
    typeof input.description === 'string' ? input.description.trim().slice(0, 10_000) : '';
  const images = normalizeImages(input.images, name);

  const { data: created, error: createErr } = await admin
    .from('products')
    .insert({
      category_id: categoryId,
      name,
      slug,
      sku,
      description,
      price: centsToDecimal(priceCents),
      compare_at_price: compareAtPriceCents !== null ? centsToDecimal(compareAtPriceCents) : null,
      stock_quantity: stockQuantity,
      is_active: input.isActive !== false,
    })
    .select('id')
    .single();

  if (createErr || !created) {
    if (createErr?.code === '23505') {
      throw new AdminApiError(
        'DUPLICATE_PRODUCT',
        'A product with this slug or SKU already exists.',
        409,
      );
    }
    throw new AdminApiError(
      'PRODUCT_CREATE_FAILED',
      createErr?.message || 'Unable to create product.',
      400,
    );
  }

  if (images.length > 0) {
    const { error: imgErr } = await admin.from('product_images').insert(
      images.map((img, idx) => ({
        product_id: created.id,
        image_url: img.url,
        alt_text: img.alt,
        display_order: idx,
      })),
    );
    if (imgErr) {
      throw new AdminApiError('IMAGE_SAVE_FAILED', imgErr.message, 400);
    }
  }

  const all = await listAdminProducts();
  const match = all.find((p) => p.id === created.id);
  if (!match) {
    throw new AdminApiError('PRODUCT_LOAD_FAILED', 'Product created but could not be reloaded.', 500);
  }
  return match;
}

export async function updateAdminProduct(
  productId: string,
  input: {
    name?: string;
    slug?: string;
    sku?: string;
    categoryId?: string;
    description?: string;
    priceCents?: number;
    compareAtPriceCents?: number | null;
    stockQuantity?: number;
    isActive?: boolean;
    images?: AdminProductImageInput[];
  },
): Promise<AdminProductRecord> {
  const admin = requireAdminSupabase();
  const validProductId = assertUuid(productId, 'Product ID');

  const { data: existing, error: fetchErr } = await admin
    .from('products')
    .select('id, name, price, compare_at_price')
    .eq('id', validProductId)
    .maybeSingle();

  if (fetchErr) {
    console.error('[updateAdminProduct:lookup]', fetchErr.message);
    throw new AdminApiError('PRODUCT_LOOKUP_FAILED', 'Unable to load product.', 500);
  }
  if (!existing) {
    throw new AdminApiError('NOT_FOUND', 'Product not found.', 404);
  }

  const patch: Record<string, unknown> = {};
  const nextName = input.name !== undefined ? input.name.trim() : existing.name;

  if (input.name !== undefined) {
    if (nextName.length < 2 || nextName.length > 180) {
      throw new AdminApiError('INVALID_INPUT', 'Product name must be between 2 and 180 characters.', 400);
    }
    patch.name = nextName;
  }

  if (input.slug !== undefined) {
    const slug = slugifyText(input.slug);
    if (!isValidSlug(slug)) {
      throw new AdminApiError(
        'INVALID_SLUG',
        'Product slug must contain lowercase letters, numbers, and hyphens only.',
        400,
      );
    }
    patch.slug = slug;
  }

  if (input.sku !== undefined) {
    const sku = input.sku.trim().toUpperCase();
    if (sku.length < 2 || sku.length > 64) {
      throw new AdminApiError('INVALID_INPUT', 'SKU must be between 2 and 64 characters.', 400);
    }
    patch.sku = sku;
  }

  if (input.categoryId !== undefined) {
    patch.category_id = assertUuid(input.categoryId, 'Category ID');
  }

  if (input.description !== undefined) {
    patch.description = input.description.trim().slice(0, 10_000);
  }

  const effectivePriceCents =
    input.priceCents !== undefined ? Number(input.priceCents) : toCents(existing.price);

  if (input.priceCents !== undefined) {
    if (!Number.isFinite(effectivePriceCents) || effectivePriceCents < 0) {
      throw new AdminApiError('INVALID_PRICE', 'Price must be 0 or greater.', 400);
    }
    patch.price = centsToDecimal(effectivePriceCents);
  }

  if (input.compareAtPriceCents !== undefined) {
    if (input.compareAtPriceCents === null) {
      patch.compare_at_price = null;
    } else {
      const cmp = Number(input.compareAtPriceCents);
      if (!Number.isFinite(cmp) || cmp < effectivePriceCents) {
        throw new AdminApiError(
          'INVALID_COMPARE_PRICE',
          'Compare-at price must be greater than or equal to the selling price.',
          400,
        );
      }
      patch.compare_at_price = centsToDecimal(cmp);
    }
  }

  if (input.stockQuantity !== undefined) {
    const stock = Number(input.stockQuantity);
    if (!Number.isInteger(stock) || stock < 0) {
      throw new AdminApiError(
        'INVALID_STOCK',
        'Stock quantity cannot be negative and must be a whole number.',
        400,
      );
    }
    patch.stock_quantity = stock;
  }

  if (input.isActive !== undefined) {
    patch.is_active = Boolean(input.isActive);
  }

  if (Object.keys(patch).length > 0) {
    const { error: updateErr } = await admin
      .from('products')
      .update(patch as never)
      .eq('id', validProductId);

    if (updateErr) {
      if (updateErr.code === '23505') {
        throw new AdminApiError(
          'DUPLICATE_PRODUCT',
          'Another product already uses this slug or SKU.',
          409,
        );
      }
      throw new AdminApiError('PRODUCT_UPDATE_FAILED', 'Unable to update product.', 400);
    }
  }

  if (input.images !== undefined) {
    const images = normalizeImages(input.images, nextName);
    const { error: delImgErr } = await admin
      .from('product_images')
      .delete()
      .eq('product_id', validProductId);

    if (delImgErr) {
      throw new AdminApiError('IMAGE_SYNC_FAILED', 'Unable to sync product images.', 400);
    }

    if (images.length > 0) {
      const { error: insImgErr } = await admin.from('product_images').insert(
        images.map((img, idx) => ({
          product_id: validProductId,
          image_url: img.url,
          alt_text: img.alt,
          display_order: idx,
        })),
      );
      if (insImgErr) {
        throw new AdminApiError('IMAGE_SAVE_FAILED', 'Unable to save product images.', 400);
      }
    }
  }

  const all = await listAdminProducts();
  const updated = all.find((p) => p.id === validProductId);
  if (!updated) {
    throw new AdminApiError('NOT_FOUND', 'Product not found after update.', 404);
  }
  return updated;
}

export async function updateAdminInventory(
  productId: string,
  stockQuantity: number,
): Promise<AdminProductRecord> {
  if (!Number.isInteger(stockQuantity) || stockQuantity < 0) {
    throw new AdminApiError(
      'INVALID_STOCK',
      'Inventory stock quantity must be a whole number of 0 or greater. Negative stock is not allowed.',
      400,
    );
  }
  return updateAdminProduct(productId, { stockQuantity });
}

export async function deleteAdminProduct(productId: string): Promise<void> {
  const admin = requireAdminSupabase();
  const validProductId = assertUuid(productId, 'Product ID');

  const { count, error: orderCheckErr } = await admin
    .from('order_items')
    .select('id', { count: 'exact', head: true })
    .eq('product_id', validProductId);

  if (orderCheckErr) {
    console.error('[deleteAdminProduct:check]', orderCheckErr.message);
    throw new AdminApiError('PRODUCT_CHECK_FAILED', 'Unable to verify product order history.', 500);
  }

  if ((count ?? 0) > 0) {
    throw new AdminApiError(
      'PRODUCT_HAS_ORDERS',
      `This product appears in ${count} historical order line item${count === 1 ? '' : 's'} and cannot be permanently deleted. Deactivate it instead to remove it from the storefront while preserving order records.`,
      409,
    );
  }

  const { data, error } = await admin
    .from('products')
    .delete()
    .eq('id', validProductId)
    .select('id')
    .maybeSingle();

  if (error) {
    if (error.code === '23503') {
      throw new AdminApiError(
        'PRODUCT_HAS_ORDERS',
        'This product is referenced by existing orders and cannot be deleted. Deactivate it instead.',
        409,
      );
    }
    throw new AdminApiError('PRODUCT_DELETE_FAILED', 'Unable to delete product.', 400);
  }

  if (!data) {
    throw new AdminApiError('NOT_FOUND', 'Product not found.', 404);
  }
}

// ============================================================================
// Orders Management (No Live Payment Keys Needed)
// ============================================================================

interface RawAdminOrderRow {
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
  payment_method?: string;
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

function mapAdminOrder(row: RawAdminOrderRow): OrderRecord {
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
    paymentMethod: row.payment_method === 'cash_on_delivery' ? 'cash_on_delivery' : 'card_placeholder',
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

export async function listAdminOrders(): Promise<OrderRecord[]> {
  const admin = requireAdminSupabase();
  const { data, error } = await admin
    .from('orders')
    .select(
      'id, order_number, user_id, email, phone, shipping_name, shipping_address, shipping_city, shipping_state, shipping_postal_code, shipping_country, subtotal, delivery_fee, total_amount, payment_status, order_status, payment_method, created_at, order_items(id, product_id, product_name, quantity, unit_price, subtotal)',
    )
    .order('created_at', { ascending: false });

  if (error) {
    throw new AdminApiError('ORDER_LOAD_FAILED', error.message, 500);
  }

  return ((data ?? []) as unknown as RawAdminOrderRow[]).map(mapAdminOrder);
}

export async function updateAdminOrderStatus(
  orderId: string,
  orderStatus: string,
): Promise<OrderRecord> {
  const admin = requireAdminSupabase();
  const validOrderId = assertUuid(orderId, 'Order ID');

  if (!ALLOWED_ORDER_STATUSES.includes(orderStatus as OrderStatus)) {
    throw new AdminApiError(
      'INVALID_ORDER_STATUS',
      `Order status must be one of: ${ALLOWED_ORDER_STATUSES.join(', ')}.`,
      400,
    );
  }

  const { data, error } = await admin
    .from('orders')
    .update({ order_status: orderStatus as OrderStatus })
    .eq('id', validOrderId)
    .select(
      'id, order_number, user_id, email, phone, shipping_name, shipping_address, shipping_city, shipping_state, shipping_postal_code, shipping_country, subtotal, delivery_fee, total_amount, payment_status, order_status, payment_method, created_at, order_items(id, product_id, product_name, quantity, unit_price, subtotal)',
    )
    .maybeSingle();

  if (error) {
    throw new AdminApiError('ORDER_UPDATE_FAILED', 'Unable to update order status.', 400);
  }
  if (!data) {
    throw new AdminApiError('NOT_FOUND', 'Order not found.', 404);
  }

  return mapAdminOrder(data as unknown as RawAdminOrderRow);
}

// ============================================================================
// Customers Management (Zero Secrets / Tokens / Hashes Exposed)
// ============================================================================

export async function listAdminCustomers(): Promise<AdminCustomerRecord[]> {
  const admin = requireAdminSupabase();

  const [{ data: profiles, error: profErr }, authUsersMap, { data: orders, error: ordErr }] =
    await Promise.all([
      admin.from('profiles').select('*').order('created_at', { ascending: false }),
      listSafeAuthUsersMap(),
      admin
        .from('orders')
        .select('id, order_number, user_id, total_amount, order_status, payment_status, created_at')
        .order('created_at', { ascending: false }),
    ]);

  if (profErr) {
    throw new AdminApiError('CUSTOMER_LOAD_FAILED', profErr.message, 500);
  }
  if (ordErr) {
    throw new AdminApiError('ORDER_LOAD_FAILED', ordErr.message, 500);
  }

  const ordersByUser = new Map<
    string,
    Array<{
      id: string;
      orderNumber: string;
      totalCents: number;
      status: OrderStatus;
      paymentStatus: PaymentStatus;
      placedAt: string;
    }>
  >();

  for (const ord of orders ?? []) {
    if (!ord.user_id) continue;
    const list = ordersByUser.get(ord.user_id) ?? [];
    list.push({
      id: ord.id,
      orderNumber: ord.order_number,
      totalCents: toCents(ord.total_amount),
      status: ord.order_status as OrderStatus,
      paymentStatus: ord.payment_status as PaymentStatus,
      placedAt: ord.created_at,
    });
    ordersByUser.set(ord.user_id, list);
  }

  return (profiles ?? []).map((p) => {
    const authMeta = authUsersMap.get(p.id);
    const userOrders = ordersByUser.get(p.id) ?? [];
    const totalSpentCents = userOrders
      .filter((o) => o.status !== 'cancelled' && o.paymentStatus !== 'refunded')
      .reduce((sum, o) => sum + o.totalCents, 0);

    const firstName = (p.first_name || '').trim();
    const lastName = (p.last_name || '').trim();
    const fullName = [firstName, lastName].filter(Boolean).join(' ') || authMeta?.email || 'Registered User';

    return {
      id: p.id,
      firstName,
      lastName,
      fullName,
      email: authMeta?.email || 'Email unavailable',
      phone: p.phone ?? null,
      role: p.role === 'admin' ? 'admin' : 'customer',
      isActive: (p as { is_active?: boolean }).is_active ?? true,
      emailConfirmed: authMeta?.emailConfirmed ?? false,
      createdAt: p.created_at || authMeta?.createdAt || new Date().toISOString(),
      lastSignInAt: authMeta?.lastSignInAt ?? null,
      orderCount: userOrders.length,
      totalSpentCents,
      recentOrders: userOrders.slice(0, 10),
    };
  });
}

export async function updateAdminCustomerStatus(
  targetUserId: string,
  isActive: boolean,
  actingAdminId: string,
): Promise<AdminCustomerRecord> {
  const admin = requireAdminSupabase();
  const validTargetUserId = assertUuid(targetUserId, 'Customer ID');

  if (validTargetUserId === actingAdminId && !isActive) {
    throw new AdminApiError(
      'CANNOT_DISABLE_SELF',
      'You cannot deactivate your own active administrator account.',
      400,
    );
  }

  const { data, error } = await admin
    .from('profiles')
    .update({ is_active: Boolean(isActive) } as never)
    .eq('id', validTargetUserId)
    .select('id')
    .maybeSingle();

  if (error) {
    if (isMissingColumnOrRelationError(error)) {
      throw new AdminApiError(
        'MIGRATION_REQUIRED',
        'Run migration 0005_admin_and_contact.sql in Supabase to enable customer account activation status.',
        400,
      );
    }
    throw new AdminApiError('CUSTOMER_UPDATE_FAILED', 'Unable to update customer status.', 400);
  }

  if (!data) {
    throw new AdminApiError('NOT_FOUND', 'Customer profile not found.', 404);
  }

  const all = await listAdminCustomers();
  const updated = all.find((c) => c.id === validTargetUserId);
  if (!updated) {
    throw new AdminApiError('NOT_FOUND', 'Customer profile not found.', 404);
  }
  return updated;
}

// ============================================================================
// Reviews Moderation
// ============================================================================

export async function listAdminReviews(): Promise<AdminReviewRecord[]> {
  const admin = requireAdminSupabase();

  const [{ data: reviews, error: revErr }, { data: products }, { data: profiles }, authUsersMap] =
    await Promise.all([
      admin.from('reviews').select('*').order('created_at', { ascending: false }),
      admin.from('products').select('id, name, slug'),
      admin.from('profiles').select('id, first_name, last_name'),
      listSafeAuthUsersMap(),
    ]);

  if (revErr) {
    throw new AdminApiError('REVIEW_LOAD_FAILED', revErr.message, 500);
  }

  const productMap = new Map<string, { name: string; slug: string }>();
  for (const p of products ?? []) {
    productMap.set(p.id, { name: p.name, slug: p.slug });
  }

  const profileMap = new Map<string, string>();
  for (const prof of profiles ?? []) {
    const label = [prof.first_name, prof.last_name].filter(Boolean).join(' ').trim();
    profileMap.set(prof.id, label || 'Verified Customer');
  }

  return (reviews ?? []).map((r) => {
    const prod = productMap.get(r.product_id);
    const authMeta = authUsersMap.get(r.user_id);
    return {
      id: r.id,
      productId: r.product_id,
      productName: prod?.name || 'Unknown Product',
      productSlug: prod?.slug || '',
      userId: r.user_id,
      reviewerName: profileMap.get(r.user_id) || 'Verified Customer',
      reviewerEmail: authMeta?.email || null,
      orderId: r.order_id,
      verifiedPurchase: Boolean(r.order_id),
      rating: r.rating,
      comment: r.comment,
      isHidden: (r as { is_hidden?: boolean }).is_hidden ?? false,
      moderatedAt: (r as { moderated_at?: string | null }).moderated_at ?? null,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    };
  });
}

export async function updateAdminReviewVisibility(
  reviewId: string,
  isHidden: boolean,
): Promise<AdminReviewRecord> {
  const admin = requireAdminSupabase();
  const validReviewId = assertUuid(reviewId, 'Review ID');

  const { data, error } = await admin
    .from('reviews')
    .update({
      is_hidden: Boolean(isHidden),
      moderated_at: isHidden ? new Date().toISOString() : null,
    } as never)
    .eq('id', validReviewId)
    .select('id')
    .maybeSingle();

  if (error) {
    if (isMissingColumnOrRelationError(error)) {
      throw new AdminApiError(
        'MIGRATION_REQUIRED',
        'Run migration 0005_admin_and_contact.sql in Supabase to enable review hiding/moderation.',
        400,
      );
    }
    throw new AdminApiError('REVIEW_UPDATE_FAILED', 'Unable to moderate review.', 400);
  }

  if (!data) {
    throw new AdminApiError('NOT_FOUND', 'Review not found.', 404);
  }

  const all = await listAdminReviews();
  const updated = all.find((r) => r.id === validReviewId);
  if (!updated) {
    throw new AdminApiError('NOT_FOUND', 'Review not found.', 404);
  }
  return updated;
}

export async function deleteAdminReview(reviewId: string): Promise<void> {
  const admin = requireAdminSupabase();
  const validReviewId = assertUuid(reviewId, 'Review ID');

  const { data, error } = await admin
    .from('reviews')
    .delete()
    .eq('id', validReviewId)
    .select('id')
    .maybeSingle();

  if (error) {
    throw new AdminApiError('REVIEW_DELETE_FAILED', 'Unable to delete review.', 400);
  }
  if (!data) {
    throw new AdminApiError('NOT_FOUND', 'Review not found.', 404);
  }
}

// ============================================================================
// Contact Messages (Public Submission + Admin Inbox)
// ============================================================================

const fallbackContactMessages: ContactMessageRecord[] = [];

export async function submitPublicContactMessage(input: {
  name?: string;
  email?: string;
  subject?: string;
  message?: string;
  userId?: string | null;
}): Promise<{ id: string; storage: 'supabase' | 'memory'; createdAt: string }> {
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
  const subject = typeof input.subject === 'string' ? input.subject.trim() : '';
  const message = typeof input.message === 'string' ? input.message.trim() : '';

  if (name.length < 2 || name.length > 120) {
    throw new AdminApiError('INVALID_INPUT', 'Please enter your name (2 to 120 characters).', 400);
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new AdminApiError('INVALID_INPUT', 'Please enter a valid email address.', 400);
  }
  if (subject.length < 2 || subject.length > 180) {
    throw new AdminApiError('INVALID_INPUT', 'Subject must be between 2 and 180 characters.', 400);
  }
  if (message.length < 10 || message.length > 4000) {
    throw new AdminApiError(
      'INVALID_INPUT',
      'Message must be between 10 and 4000 characters.',
      400,
    );
  }

  const admin = getSupabaseAdminClient();
  if (admin) {
    const { data, error } = await admin
      .from('contact_messages')
      .insert({
        user_id: input.userId ?? null,
        name,
        email,
        subject,
        message,
        status: 'new',
      })
      .select('id, created_at')
      .single();

    if (!error && data) {
      return {
        id: data.id,
        storage: 'supabase',
        createdAt: data.created_at,
      };
    }

    if (error && !isMissingColumnOrRelationError(error)) {
      throw new AdminApiError('CONTACT_SAVE_FAILED', 'Unable to save contact message.', 400);
    }
  }

  const now = new Date().toISOString();
  const record: ContactMessageRecord = {
    id: crypto.randomUUID(),
    userId: input.userId ?? null,
    name,
    email,
    subject,
    message,
    status: 'new',
    createdAt: now,
    updatedAt: now,
  };
  fallbackContactMessages.unshift(record);
  if (fallbackContactMessages.length > 500) {
    fallbackContactMessages.length = 500;
  }
  return { id: record.id, storage: 'memory', createdAt: now };
}

export async function listAdminContactMessages(): Promise<{
  messages: ContactMessageRecord[];
  migrationPending: boolean;
}> {
  const admin = requireAdminSupabase();
  const { data, error } = await admin
    .from('contact_messages')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) {
    if (isMissingColumnOrRelationError(error)) {
      return {
        messages: [...fallbackContactMessages],
        migrationPending: true,
      };
    }
    throw new AdminApiError('MESSAGES_LOAD_FAILED', error.message, 500);
  }

  const mapped: ContactMessageRecord[] = (data ?? []).map((row) => ({
    id: row.id,
    userId: row.user_id,
    name: row.name,
    email: row.email,
    subject: row.subject,
    message: row.message,
    status: row.status as ContactMessageStatus,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));

  return {
    messages: [...mapped, ...fallbackContactMessages],
    migrationPending: false,
  };
}

export async function updateAdminContactMessageStatus(
  messageId: string,
  status: string,
): Promise<ContactMessageRecord> {
  const validMessageId = assertUuid(messageId, 'Message ID');

  if (!ALLOWED_MESSAGE_STATUSES.includes(status as ContactMessageStatus)) {
    throw new AdminApiError(
      'INVALID_STATUS',
      `Message status must be one of: ${ALLOWED_MESSAGE_STATUSES.join(', ')}.`,
      400,
    );
  }

  const memIndex = fallbackContactMessages.findIndex((m) => m.id === validMessageId);
  if (memIndex !== -1) {
    fallbackContactMessages[memIndex] = {
      ...fallbackContactMessages[memIndex],
      status: status as ContactMessageStatus,
      updatedAt: new Date().toISOString(),
    };
    return fallbackContactMessages[memIndex];
  }

  const admin = requireAdminSupabase();
  const { data, error } = await admin
    .from('contact_messages')
    .update({ status: status as ContactMessageStatus })
    .eq('id', validMessageId)
    .select('*')
    .maybeSingle();

  if (error) {
    throw new AdminApiError('MESSAGE_UPDATE_FAILED', 'Unable to update contact message.', 400);
  }
  if (!data) {
    throw new AdminApiError('NOT_FOUND', 'Contact message not found.', 404);
  }

  return {
    id: data.id,
    userId: data.user_id,
    name: data.name,
    email: data.email,
    subject: data.subject,
    message: data.message,
    status: data.status as ContactMessageStatus,
    createdAt: data.created_at,
    updatedAt: data.updated_at,
  };
}

// ============================================================================
// Dashboard Overview Aggregation
// ============================================================================

export async function getAdminOverviewData(): Promise<AdminOverviewData> {
  const [products, categories, orders, customers, reviews, messagesRes] = await Promise.all([
    listAdminProducts(),
    listAdminCategories(),
    listAdminOrders(),
    listAdminCustomers(),
    listAdminReviews(),
    listAdminContactMessages(),
  ]);

  const activeProducts = products.filter((p) => p.isActive).length;
  const lowStockProducts = products.filter((p) => p.stockQuantity > 0 && p.stockQuantity <= 5);
  const outOfStockProducts = products.filter((p) => p.stockQuantity === 0);
  const inStockCount = products.filter((p) => p.stockQuantity > 5).length;

  const totalSalesCents = orders
    .filter((o) => o.status !== 'cancelled' && o.paymentStatus !== 'failed' && o.paymentStatus !== 'refunded')
    .reduce((sum, o) => sum + o.totalCents, 0);

  const pendingOrders = orders.filter(
    (o) => o.status === 'pending' || o.status === 'confirmed' || o.status === 'processing',
  ).length;
  const completedOrders = orders.filter((o) => o.status === 'delivered').length;

  const statusOrder: OrderStatus[] = [
    'pending',
    'confirmed',
    'processing',
    'shipped',
    'delivered',
    'cancelled',
  ];
  const statusCounts = new Map<OrderStatus, number>(statusOrder.map((s) => [s, 0]));
  for (const o of orders) {
    statusCounts.set(o.status, (statusCounts.get(o.status) ?? 0) + 1);
  }

  // Build trailing 7-day sales chart series
  const today = new Date();
  const dayBuckets: Array<{ date: string; label: string; salesCents: number; orderCount: number }> =
    [];
  const dayMap = new Map<string, { salesCents: number; orderCount: number }>();

  for (let i = 6; i >= 0; i -= 1) {
    const d = new Date(today);
    d.setUTCDate(today.getUTCDate() - i);
    const isoDate = d.toISOString().slice(0, 10);
    const label = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
    dayBuckets.push({ date: isoDate, label, salesCents: 0, orderCount: 0 });
    dayMap.set(isoDate, { salesCents: 0, orderCount: 0 });
  }

  for (const o of orders) {
    if (o.status === 'cancelled' || o.paymentStatus === 'failed' || o.paymentStatus === 'refunded') {
      continue;
    }
    const isoDate = o.placedAt.slice(0, 10);
    const bucket = dayMap.get(isoDate);
    if (bucket) {
      bucket.salesCents += o.totalCents;
      bucket.orderCount += 1;
    }
  }

  for (const b of dayBuckets) {
    const agg = dayMap.get(b.date);
    if (agg) {
      b.salesCents = agg.salesCents;
      b.orderCount = agg.orderCount;
    }
  }

  const categoryBreakdown = categories.map((c) => {
    const catProducts = products.filter((p) => p.categoryId === c.id);
    const stockTotal = catProducts.reduce((sum, p) => sum + p.stockQuantity, 0);
    return {
      name: c.name,
      productCount: catProducts.length,
      stockTotal,
    };
  });

  const customerAccounts = customers.filter((c) => c.role === 'customer');
  const recentCustomers = (customerAccounts.length > 0 ? customerAccounts : customers).slice(0, 6);

  return {
    metrics: {
      totalProducts: products.length,
      activeProducts,
      totalCategories: categories.length,
      totalCustomers: customerAccounts.length,
      totalOrders: orders.length,
      totalSalesCents,
      pendingOrders,
      completedOrders,
      lowStockCount: lowStockProducts.length,
      outOfStockCount: outOfStockProducts.length,
      totalReviews: reviews.length,
      unreadMessages: messagesRes.messages.filter((m) => m.status === 'new').length,
    },
    ordersByStatus: statusOrder.map((status) => ({
      status,
      count: statusCounts.get(status) ?? 0,
    })),
    salesByDay: dayBuckets,
    inventoryBreakdown: {
      inStock: inStockCount,
      lowStock: lowStockProducts.length,
      outOfStock: outOfStockProducts.length,
    },
    categoryBreakdown,
    lowStockProducts: [...outOfStockProducts, ...lowStockProducts].slice(0, 8),
    recentOrders: orders.slice(0, 6),
    recentCustomers,
  };
}
