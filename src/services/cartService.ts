import { SEED_PRODUCTS } from '../data/seedCatalog';
import { getSupabaseClient, isSupabaseConfigured } from '../lib/supabase';
import type { CartItem, Product, ProductCategorySlug } from '../types/store';
import { MAX_ITEM_QUANTITY } from '../utils/cartHelpers';

export {
  GUEST_CART_STORAGE_KEY,
  FREE_DELIVERY_THRESHOLD_CENTS,
  STANDARD_DELIVERY_FEE_CENTS,
  MAX_ITEM_QUANTITY,
  calculateDeliveryFeeCents,
  loadGuestCartFromStorage,
  saveGuestCartToStorage,
  clearGuestCartStorage,
  reconcileCartWithCatalog,
  mergeCartItems,
} from '../utils/cartHelpers';

interface SupabaseCartItemJoinRow {
  id: string;
  product_id: string;
  quantity: number;
  price_at_addition: number;
  products: {
    id: string;
    slug: string;
    name: string;
    price: number;
    stock_quantity: number;
    is_active: boolean;
    categories: { name: string; slug: string } | null;
    product_images: Array<{ image_url: string; display_order: number }> | null;
  } | null;
}

export async function getOrCreateUserCartId(userId: string): Promise<string> {
  const supabase = getSupabaseClient();
  if (!isSupabaseConfigured || !supabase) {
    throw new Error('Supabase is not configured.');
  }

  const { data: existing, error: selectError } = await supabase
    .from('carts')
    .select('id')
    .eq('user_id', userId)
    .maybeSingle();

  if (selectError) {
    throw new Error(selectError.message || 'Unable to load user cart.');
  }
  if (existing) return existing.id;

  const { data: created, error: insertError } = await supabase
    .from('carts')
    .insert({ user_id: userId })
    .select('id')
    .single();

  if (insertError || !created) {
    // Handle concurrent creation via unique index
    const { data: retry } = await supabase
      .from('carts')
      .select('id')
      .eq('user_id', userId)
      .maybeSingle();
    if (retry) return retry.id;
    throw new Error(insertError?.message || 'Unable to create user cart.');
  }

  return created.id;
}

export async function fetchUserDbCart(userId: string): Promise<{
  cartId: string;
  items: CartItem[];
  catalogMap: Map<string, Product>;
}> {
  const supabase = getSupabaseClient();
  if (!isSupabaseConfigured || !supabase) {
    return { cartId: '', items: [], catalogMap: new Map() };
  }

  const cartId = await getOrCreateUserCartId(userId);
  const { data, error } = await supabase
    .from('cart_items')
    .select(
      'id, product_id, quantity, price_at_addition, products(id, slug, name, price, stock_quantity, is_active, categories(name, slug), product_images(image_url, display_order))',
    )
    .eq('cart_id', cartId)
    .order('created_at', { ascending: true });

  if (error) {
    throw new Error(error.message || 'Unable to load cart items.');
  }

  const rows = (data ?? []) as unknown as SupabaseCartItemJoinRow[];
  const items: CartItem[] = [];
  const catalogMap = new Map<string, Product>();

  for (const row of rows) {
    const p = row.products;
    if (!p) continue;
    const localSeed = SEED_PRODUCTS.find((s) => s.slug === p.slug);
    const sortedImages = (p.product_images ?? [])
      .slice()
      .sort((a, b) => a.display_order - b.display_order);
    const imageUrl = sortedImages[0]?.image_url || localSeed?.imageUrl || SEED_PRODUCTS[0].imageUrl;
    const priceCents = Math.round(Number(p.price) * 100);

    catalogMap.set(p.id, {
      id: p.id,
      slug: p.slug,
      sku: localSeed?.sku ?? '',
      name: p.name,
      categorySlug: (p.categories?.slug || 'connectivity') as ProductCategorySlug,
      categoryName: p.categories?.name || 'Hardware',
      shortDescription: localSeed?.shortDescription || '',
      description: localSeed?.description || '',
      priceCents,
      compareAtPriceCents: null,
      stockQuantity: p.is_active ? p.stock_quantity : 0,
      imageUrl,
      images: [{ id: p.id, url: imageUrl, alt: p.name, displayOrder: 0 }],
      variants: localSeed?.variants ?? ['Standard'],
      ratingAverage: localSeed?.ratingAverage ?? 0,
      reviewCount: localSeed?.reviewCount ?? 0,
      featured: false,
      createdAt: new Date().toISOString(),
      specs: [],
      reviews: [],
    });

    items.push({
      productId: p.id,
      slug: p.slug,
      name: p.name,
      categoryName: p.categories?.name || 'Hardware',
      variant: localSeed?.variants[0] ?? 'Standard',
      priceCents,
      stockQuantity: p.is_active ? p.stock_quantity : 0,
      imageUrl,
      quantity: row.quantity,
    });
  }

  return { cartId, items, catalogMap };
}

export async function upsertUserCartItem(
  cartId: string,
  productId: string,
  quantity: number,
): Promise<void> {
  const supabase = getSupabaseClient();
  if (!isSupabaseConfigured || !supabase || !cartId) return;

  if (quantity <= 0) {
    await deleteUserCartItem(cartId, productId);
    return;
  }

  const { error } = await supabase
    .from('cart_items')
    .upsert(
      {
        cart_id: cartId,
        product_id: productId,
        quantity: Math.min(MAX_ITEM_QUANTITY, quantity),
      },
      { onConflict: 'cart_id,product_id' },
    );

  if (error) {
    throw new Error(error.message || 'Unable to update cart item.');
  }
}

export async function deleteUserCartItem(cartId: string, productId: string): Promise<void> {
  const supabase = getSupabaseClient();
  if (!isSupabaseConfigured || !supabase || !cartId) return;

  const { error } = await supabase
    .from('cart_items')
    .delete()
    .eq('cart_id', cartId)
    .eq('product_id', productId);

  if (error) {
    throw new Error(error.message || 'Unable to remove item from cart.');
  }
}

export async function clearUserDbCart(cartId: string): Promise<void> {
  const supabase = getSupabaseClient();
  if (!isSupabaseConfigured || !supabase || !cartId) return;

  const { error } = await supabase.from('cart_items').delete().eq('cart_id', cartId);
  if (error) {
    throw new Error(error.message || 'Unable to clear cart.');
  }
}

export async function syncFullUserDbCart(cartId: string, items: CartItem[]): Promise<void> {
  const supabase = getSupabaseClient();
  if (!isSupabaseConfigured || !supabase || !cartId) return;

  // Consolidate by product_id to satisfy uq_cart_items_cart_product
  const byProduct = new Map<string, number>();
  for (const item of items) {
    const prev = byProduct.get(item.productId) ?? 0;
    byProduct.set(
      item.productId,
      Math.min(item.stockQuantity, MAX_ITEM_QUANTITY, prev + item.quantity),
    );
  }

  await clearUserDbCart(cartId);

  if (byProduct.size === 0) return;

  const rows = Array.from(byProduct.entries()).map(([product_id, quantity]) => ({
    cart_id: cartId,
    product_id,
    quantity,
  }));

  const { error } = await supabase.from('cart_items').insert(rows);
  if (error) {
    throw new Error(error.message || 'Unable to synchronize cart with your account.');
  }
}
