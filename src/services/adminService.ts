import { getSupabaseClient } from '../lib/supabase';
import type {
  AdminCategoryRecord,
  AdminCustomerRecord,
  AdminOverviewData,
  AdminProductImageInput,
  AdminProductRecord,
  AdminReviewRecord,
  ContactMessageRecord,
  ContactMessageStatus,
  OrderRecord,
  OrderStatus,
} from '../types/store';

async function getAdminAuthHeaders(): Promise<HeadersInit> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };

  const supabase = getSupabaseClient();
  if (supabase) {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  }

  return headers;
}

async function adminRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const authHeaders = await getAdminAuthHeaders();
  const res = await fetch(path, {
    ...init,
    headers: {
      ...authHeaders,
      ...(init.headers ?? {}),
    },
  });

  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(payload?.error || `Admin request failed (${res.status}).`);
  }

  return payload as T;
}

export async function fetchAdminOverview(): Promise<AdminOverviewData> {
  return adminRequest<AdminOverviewData>('/api/admin/overview');
}

export async function fetchAdminProducts(): Promise<AdminProductRecord[]> {
  const res = await adminRequest<{ products: AdminProductRecord[] }>('/api/admin/products');
  return res.products;
}

export async function createAdminProductRequest(input: {
  name: string;
  slug: string;
  sku: string;
  categoryId: string;
  description: string;
  priceCents: number;
  compareAtPriceCents: number | null;
  stockQuantity: number;
  isActive: boolean;
  images: AdminProductImageInput[];
}): Promise<AdminProductRecord> {
  const res = await adminRequest<{ product: AdminProductRecord }>('/api/admin/products', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return res.product;
}

export async function updateAdminProductRequest(
  productId: string,
  input: Partial<{
    name: string;
    slug: string;
    sku: string;
    categoryId: string;
    description: string;
    priceCents: number;
    compareAtPriceCents: number | null;
    stockQuantity: number;
    isActive: boolean;
    images: AdminProductImageInput[];
  }>,
): Promise<AdminProductRecord> {
  const res = await adminRequest<{ product: AdminProductRecord }>(
    `/api/admin/products/${encodeURIComponent(productId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(input),
    },
  );
  return res.product;
}

export async function deleteAdminProductRequest(productId: string): Promise<void> {
  await adminRequest<{ deleted: boolean }>(
    `/api/admin/products/${encodeURIComponent(productId)}`,
    { method: 'DELETE' },
  );
}

export async function updateAdminInventoryRequest(
  productId: string,
  stockQuantity: number,
): Promise<AdminProductRecord> {
  const res = await adminRequest<{ product: AdminProductRecord }>(
    `/api/admin/inventory/${encodeURIComponent(productId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({ stockQuantity }),
    },
  );
  return res.product;
}

export async function fetchAdminCategories(): Promise<AdminCategoryRecord[]> {
  const res = await adminRequest<{ categories: AdminCategoryRecord[] }>('/api/admin/categories');
  return res.categories;
}

export async function createAdminCategoryRequest(input: {
  name: string;
  slug: string;
  description: string;
  imageUrl?: string | null;
  isActive?: boolean;
}): Promise<AdminCategoryRecord> {
  const res = await adminRequest<{ category: AdminCategoryRecord }>('/api/admin/categories', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return res.category;
}

export async function updateAdminCategoryRequest(
  categoryId: string,
  input: Partial<{
    name: string;
    slug: string;
    description: string;
    imageUrl: string | null;
    isActive: boolean;
  }>,
): Promise<AdminCategoryRecord> {
  const res = await adminRequest<{ category: AdminCategoryRecord }>(
    `/api/admin/categories/${encodeURIComponent(categoryId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(input),
    },
  );
  return res.category;
}

export async function deleteAdminCategoryRequest(categoryId: string): Promise<void> {
  await adminRequest<{ deleted: boolean }>(
    `/api/admin/categories/${encodeURIComponent(categoryId)}`,
    { method: 'DELETE' },
  );
}

export async function fetchAdminOrders(): Promise<OrderRecord[]> {
  const res = await adminRequest<{ orders: OrderRecord[] }>('/api/admin/orders');
  return res.orders;
}

export async function updateAdminOrderStatusRequest(
  orderId: string,
  orderStatus: OrderStatus,
): Promise<OrderRecord> {
  const res = await adminRequest<{ order: OrderRecord }>(
    `/api/admin/orders/${encodeURIComponent(orderId)}/status`,
    {
      method: 'PATCH',
      body: JSON.stringify({ orderStatus }),
    },
  );
  return res.order;
}

export async function fetchAdminCustomers(): Promise<AdminCustomerRecord[]> {
  const res = await adminRequest<{ customers: AdminCustomerRecord[] }>('/api/admin/customers');
  return res.customers;
}

export async function updateAdminCustomerStatusRequest(
  customerId: string,
  isActive: boolean,
): Promise<AdminCustomerRecord> {
  const res = await adminRequest<{ customer: AdminCustomerRecord }>(
    `/api/admin/customers/${encodeURIComponent(customerId)}/status`,
    {
      method: 'PATCH',
      body: JSON.stringify({ isActive }),
    },
  );
  return res.customer;
}

export async function fetchAdminReviews(): Promise<AdminReviewRecord[]> {
  const res = await adminRequest<{ reviews: AdminReviewRecord[] }>('/api/admin/reviews');
  return res.reviews;
}

export async function updateAdminReviewVisibilityRequest(
  reviewId: string,
  isHidden: boolean,
): Promise<AdminReviewRecord> {
  const res = await adminRequest<{ review: AdminReviewRecord }>(
    `/api/admin/reviews/${encodeURIComponent(reviewId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({ isHidden }),
    },
  );
  return res.review;
}

export async function deleteAdminReviewRequest(reviewId: string): Promise<void> {
  await adminRequest<{ deleted: boolean }>(
    `/api/admin/reviews/${encodeURIComponent(reviewId)}`,
    { method: 'DELETE' },
  );
}

export async function fetchAdminContactMessages(): Promise<{
  messages: ContactMessageRecord[];
  migrationPending: boolean;
}> {
  return adminRequest<{ messages: ContactMessageRecord[]; migrationPending: boolean }>(
    '/api/admin/messages',
  );
}

export async function updateAdminContactMessageStatusRequest(
  messageId: string,
  status: ContactMessageStatus,
): Promise<ContactMessageRecord> {
  const res = await adminRequest<{ message: ContactMessageRecord }>(
    `/api/admin/messages/${encodeURIComponent(messageId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    },
  );
  return res.message;
}
