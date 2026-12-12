export type ProductCategorySlug =
  | 'audio'
  | 'keyboards'
  | 'connectivity'
  | 'lighting'
  | 'carry';

export interface Category {
  id: string;
  slug: ProductCategorySlug;
  name: string;
  description: string;
  imageUrl?: string;
}

export interface ProductImage {
  id: string;
  url: string;
  alt: string;
  displayOrder: number;
}

export interface ProductReview {
  id: string;
  authorName: string;
  rating: number;
  title?: string;
  comment: string;
  createdAt: string;
  updatedAt?: string;
  verifiedPurchase: boolean;
  userId?: string;
}

export interface RatingDistributionBucket {
  stars: 5 | 4 | 3 | 2 | 1;
  count: number;
  percentage: number;
}

export interface ReviewEligibility {
  authenticated: boolean;
  hasPurchased: boolean;
  alreadyReviewed: boolean;
  eligible: boolean;
  verifiedOrderId: string | null;
  existingReview: {
    id: string;
    rating: number;
    comment: string;
    createdAt: string;
    updatedAt?: string;
  } | null;
}

export interface Product {
  id: string;
  slug: string;
  sku: string;
  name: string;
  categorySlug: ProductCategorySlug;
  categoryName: string;
  shortDescription: string;
  description: string;
  priceCents: number;
  compareAtPriceCents: number | null;
  stockQuantity: number;
  imageUrl: string;
  images: ProductImage[];
  variants: string[];
  ratingAverage: number;
  reviewCount: number;
  featured: boolean;
  createdAt: string;
  specs: Array<{ label: string; value: string }>;
  reviews: ProductReview[];
}

export type CatalogSortOption =
  | 'recommended'
  | 'newest'
  | 'price-asc'
  | 'price-desc'
  | 'rating-desc';

export type AvailabilityFilter = 'all' | 'in-stock' | 'low-stock' | 'out-of-stock';

export interface CatalogQueryParams {
  search: string;
  category: string;
  minPriceCents: number | null;
  maxPriceCents: number | null;
  minRating: number | null;
  availability: AvailabilityFilter;
  discountedOnly: boolean;
  sort: CatalogSortOption;
  page: number;
  pageSize: number;
}

export interface PaginatedProductsResult {
  items: Product[];
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
  source: 'supabase' | 'local';
}

export interface CartItem {
  productId: string;
  slug: string;
  name: string;
  categoryName: string;
  variant: string;
  priceCents: number;
  stockQuantity: number;
  imageUrl: string;
  quantity: number;
}

export interface CartAdjustmentNotice {
  id: string;
  productId: string;
  type: 'adjusted' | 'removed' | 'price_updated' | 'merged';
  message: string;
}

export type OrderStatus =
  | 'pending'
  | 'confirmed'
  | 'processing'
  | 'shipped'
  | 'delivered'
  | 'cancelled';

export type PaymentStatus = 'pending' | 'paid' | 'failed' | 'refunded';

export type CheckoutPaymentMethod = 'card_placeholder' | 'cash_on_delivery';

export interface OrderLineItem {
  id: string;
  productId: string;
  productSlug: string;
  name: string;
  variant: string;
  unitPriceCents: number;
  quantity: number;
}

export interface OrderRecord {
  id: string;
  orderNumber: string;
  userId?: string | null;
  placedAt: string;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  paymentMethod?: CheckoutPaymentMethod;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  isGuest: boolean;
  guestAccessToken?: string;
  shippingAddress: {
    line1: string;
    city: string;
    state: string;
    postalCode: string;
    country: string;
  };
  subtotalCents: number;
  shippingCents: number;
  totalCents: number;
  items: OrderLineItem[];
}

export interface CheckoutCustomerInput {
  email: string;
  phone: string;
  shippingName: string;
  shippingAddress: string;
  shippingCity: string;
  shippingState: string;
  shippingPostalCode: string;
  shippingCountry: string;
  paymentMethod: CheckoutPaymentMethod;
}

export type ContactMessageStatus = 'new' | 'reviewed' | 'resolved';

export interface ContactMessageRecord {
  id: string;
  userId: string | null;
  name: string;
  email: string;
  subject: string;
  message: string;
  status: ContactMessageStatus;
  createdAt: string;
  updatedAt: string;
}

export interface AdminCategoryRecord {
  id: string;
  name: string;
  slug: string;
  description: string;
  imageUrl: string | null;
  isActive: boolean;
  productCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface AdminProductImageInput {
  id?: string;
  url: string;
  alt: string;
  displayOrder: number;
}

export interface AdminProductRecord {
  id: string;
  categoryId: string;
  categoryName: string;
  categorySlug: string;
  name: string;
  slug: string;
  sku: string;
  description: string;
  priceCents: number;
  compareAtPriceCents: number | null;
  stockQuantity: number;
  isActive: boolean;
  images: AdminProductImageInput[];
  ratingAverage: number;
  reviewCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface AdminCustomerRecord {
  id: string;
  firstName: string;
  lastName: string;
  fullName: string;
  email: string;
  phone: string | null;
  role: 'customer' | 'admin';
  isActive: boolean;
  emailConfirmed: boolean;
  createdAt: string;
  lastSignInAt: string | null;
  orderCount: number;
  totalSpentCents: number;
  recentOrders: Array<{
    id: string;
    orderNumber: string;
    totalCents: number;
    status: OrderStatus;
    paymentStatus: PaymentStatus;
    placedAt: string;
  }>;
}

export interface AdminReviewRecord {
  id: string;
  productId: string;
  productName: string;
  productSlug: string;
  userId: string;
  reviewerName: string;
  reviewerEmail: string | null;
  orderId: string | null;
  verifiedPurchase: boolean;
  rating: number;
  comment: string;
  isHidden: boolean;
  moderatedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AdminOverviewData {
  metrics: {
    totalProducts: number;
    activeProducts: number;
    totalCategories: number;
    totalCustomers: number;
    totalOrders: number;
    totalSalesCents: number;
    pendingOrders: number;
    completedOrders: number;
    lowStockCount: number;
    outOfStockCount: number;
    totalReviews: number;
    unreadMessages: number;
  };
  ordersByStatus: Array<{ status: OrderStatus; count: number }>;
  salesByDay: Array<{ date: string; label: string; salesCents: number; orderCount: number }>;
  inventoryBreakdown: {
    inStock: number;
    lowStock: number;
    outOfStock: number;
  };
  categoryBreakdown: Array<{ name: string; productCount: number; stockTotal: number }>;
  lowStockProducts: AdminProductRecord[];
  recentOrders: OrderRecord[];
  recentCustomers: AdminCustomerRecord[];
}
