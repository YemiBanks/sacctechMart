// server/app.ts
import crypto6 from "node:crypto";
import express from "express";

// server/payments/orderPaymentStore.ts
import crypto2 from "node:crypto";
import { createClient } from "@supabase/supabase-js";

// src/utils/cartHelpers.ts
var FREE_DELIVERY_THRESHOLD_CENTS = 15e3;
var STANDARD_DELIVERY_FEE_CENTS = 1200;
var MAX_ITEM_QUANTITY = 99;
function calculateDeliveryFeeCents(subtotalCents) {
  if (subtotalCents <= 0) return 0;
  return subtotalCents >= FREE_DELIVERY_THRESHOLD_CENTS ? 0 : STANDARD_DELIVERY_FEE_CENTS;
}

// src/utils/orderHelpers.ts
function validateCheckoutCustomerInput(input) {
  const errors = {};
  const email = input.email.trim();
  const phone = input.phone.trim();
  const name = input.shippingName.trim();
  const address = input.shippingAddress.trim();
  const city = input.shippingCity.trim();
  const state = input.shippingState.trim();
  const postal = input.shippingPostalCode.trim();
  if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    errors.email = "Please enter a valid email address.";
  }
  if (phone.length < 7 || phone.length > 32) {
    errors.phone = "Phone number must be between 7 and 32 characters.";
  }
  if (name.length < 2 || name.length > 150) {
    errors.shippingName = "Full name must be at least 2 characters.";
  }
  if (address.length < 4 || address.length > 250) {
    errors.shippingAddress = "Please enter a complete street delivery address.";
  }
  if (city.length < 2 || city.length > 100) {
    errors.shippingCity = "City is required.";
  }
  if (state.length < 2 || state.length > 100) {
    errors.shippingState = "State or region is required.";
  }
  if (postal.length < 3 || postal.length > 24) {
    errors.shippingPostalCode = "Postal code must be at least 3 characters.";
  }
  if (input.paymentMethod !== "card_placeholder" && input.paymentMethod !== "cash_on_delivery") {
    errors.paymentMethod = "Please choose a valid payment method.";
  }
  return errors;
}
function generateRandomToken() {
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    const bytes = new Uint8Array(24);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  }
  return `${Date.now().toString(16)}${Math.random().toString(16).slice(2)}`;
}
function formatOrderNumber(sequenceNumber) {
  const safeNum = Math.max(100001, Math.floor(sequenceNumber));
  return `SACT-${String(safeNum).padStart(6, "0")}`;
}
function buildAuthoritativeLocalOrder(params) {
  const {
    requestedItems,
    catalogById,
    customer,
    userId,
    idempotencyKey,
    existingOrders,
    nextSequenceNumber
  } = params;
  if (!Array.isArray(requestedItems) || requestedItems.length === 0) {
    throw new Error("EMPTY_CART: Your shopping cart is empty.");
  }
  const validationErrors = validateCheckoutCustomerInput(customer);
  const firstError = Object.values(validationErrors)[0];
  if (firstError) {
    throw new Error(`INVALID_INPUT: ${firstError}`);
  }
  const normalizedEmail = customer.email.trim().toLowerCase();
  if (idempotencyKey) {
    const duplicate = existingOrders.find(
      (o) => o.idempotencyKey === idempotencyKey && (userId !== null && o.userId === userId || userId === null && o.isGuest && o.customerEmail.toLowerCase() === normalizedEmail)
    );
    if (duplicate) {
      return {
        order: { ...duplicate, idempotencyKey },
        updatedStockByProductId: /* @__PURE__ */ new Map(),
        deduplicated: true
      };
    }
  }
  const consolidated = /* @__PURE__ */ new Map();
  for (const item of requestedItems) {
    if (!item || typeof item.productId !== "string" || !item.productId) {
      throw new Error("UNAVAILABLE_PRODUCT: Invalid product identifier in cart.");
    }
    if (typeof item.quantity !== "number" || !Number.isFinite(item.quantity) || !Number.isInteger(item.quantity) || item.quantity <= 0 || item.quantity > MAX_ITEM_QUANTITY) {
      throw new Error("INVALID_QUANTITY: Item quantities must be whole numbers between 1 and 99.");
    }
    const existing = consolidated.get(item.productId) ?? {
      quantity: 0,
      variants: /* @__PURE__ */ new Set()
    };
    existing.quantity += item.quantity;
    if (item.variant) existing.variants.add(item.variant);
    if (existing.quantity > MAX_ITEM_QUANTITY) {
      throw new Error("INVALID_QUANTITY: Quantity cannot exceed 99 units per product.");
    }
    consolidated.set(item.productId, existing);
  }
  const orderId = typeof crypto !== "undefined" && typeof crypto.randomUUID === "function" ? crypto.randomUUID() : `ord-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
  const orderItems = [];
  const updatedStockByProductId = /* @__PURE__ */ new Map();
  let subtotalCents = 0;
  let index = 0;
  for (const [productId, req] of consolidated.entries()) {
    const product = catalogById.get(productId);
    if (!product) {
      throw new Error("UNAVAILABLE_PRODUCT: One or more items in your cart are no longer available.");
    }
    if (product.stockQuantity <= 0) {
      throw new Error(`OUT_OF_STOCK: "${product.name}" is currently out of stock.`);
    }
    if (product.stockQuantity < req.quantity) {
      throw new Error(
        `INSUFFICIENT_STOCK: Only ${product.stockQuantity} unit(s) of "${product.name}" are available.`
      );
    }
    const authoritativePriceCents = product.priceCents;
    subtotalCents += authoritativePriceCents * req.quantity;
    updatedStockByProductId.set(productId, product.stockQuantity - req.quantity);
    index += 1;
    orderItems.push({
      id: `${orderId}-item-${index}`,
      productId: product.id,
      productSlug: product.slug,
      name: product.name,
      variant: Array.from(req.variants).join(", ") || product.variants[0] || "Standard",
      unitPriceCents: authoritativePriceCents,
      quantity: req.quantity
    });
  }
  const deliveryFeeCents = calculateDeliveryFeeCents(subtotalCents);
  const totalCents = subtotalCents + deliveryFeeCents;
  const order = {
    id: orderId,
    orderNumber: formatOrderNumber(nextSequenceNumber),
    userId,
    placedAt: (/* @__PURE__ */ new Date()).toISOString(),
    status: "pending",
    paymentStatus: "pending",
    paymentMethod: customer.paymentMethod,
    customerName: customer.shippingName.trim(),
    customerEmail: normalizedEmail,
    customerPhone: customer.phone.trim(),
    isGuest: userId === null,
    guestAccessToken: userId === null ? generateRandomToken() : void 0,
    shippingAddress: {
      line1: customer.shippingAddress.trim(),
      city: customer.shippingCity.trim(),
      state: customer.shippingState.trim(),
      postalCode: customer.shippingPostalCode.trim(),
      country: customer.shippingCountry.trim() || "United States"
    },
    subtotalCents,
    shippingCents: deliveryFeeCents,
    totalCents,
    items: orderItems,
    idempotencyKey
  };
  return { order, updatedStockByProductId, deduplicated: false };
}

// server/data/catalogSnapshot.ts
var FALLBACK_CATALOG_ITEMS = [
  {
    id: "prod-01",
    slug: "reference-anc-headphones",
    sku: "STM-AUD-01",
    name: "Reference ANC Studio Headphones",
    categorySlug: "audio",
    categoryName: "Studio Audio",
    shortDescription: "Matte slate wireless headphones with brushed aluminum yokes and 42-hour battery.",
    description: "",
    priceCents: 28900,
    compareAtPriceCents: 32900,
    stockQuantity: 18,
    imageUrl: "",
    images: [],
    variants: ["Matte Slate", "Brushed Silver"],
    ratingAverage: 4.8,
    reviewCount: 42,
    featured: true,
    createdAt: "2026-11-10T09:00:00Z",
    specs: [],
    reviews: []
  },
  {
    id: "prod-02",
    slug: "cnc-75-mechanical-keyboard",
    sku: "STM-KEY-75",
    name: "Alloy 75% Mechanical Keyboard",
    categorySlug: "keyboards",
    categoryName: "Keyboards",
    shortDescription: "Gasket-mounted CNC aluminum 75% chassis with hot-swappable tactile switches.",
    description: "",
    priceCents: 21500,
    compareAtPriceCents: null,
    stockQuantity: 11,
    imageUrl: "",
    images: [],
    variants: ["Silver / Slate PBT", "Anodized Charcoal"],
    ratingAverage: 4.9,
    reviewCount: 64,
    featured: true,
    createdAt: "2026-11-15T12:00:00Z",
    specs: [],
    reviews: []
  },
  {
    id: "prod-03",
    slug: "thunderbolt-11-port-dock",
    sku: "STM-CON-11",
    name: "Thunderbolt 11-Port Desk Dock",
    categorySlug: "connectivity",
    categoryName: "Connectivity",
    shortDescription: "40Gbps single-cable workstation dock with 96W host charging and dual 4K.",
    description: "",
    priceCents: 18500,
    compareAtPriceCents: 21900,
    stockQuantity: 4,
    imageUrl: "",
    images: [],
    variants: ["Space Gray"],
    ratingAverage: 4.7,
    reviewCount: 29,
    featured: true,
    createdAt: "2026-11-12T10:30:00Z",
    specs: [],
    reviews: []
  },
  {
    id: "prod-04",
    slug: "architectural-led-task-lamp",
    sku: "STM-LGT-04",
    name: "Precision LED Task Lamp",
    categorySlug: "lighting",
    categoryName: "Lighting",
    shortDescription: "CRI 97+ glare-free desk lamp with counterbalanced brushed steel arms.",
    description: "",
    priceCents: 16500,
    compareAtPriceCents: 19500,
    stockQuantity: 14,
    imageUrl: "",
    images: [],
    variants: ["Matte Black / Steel"],
    ratingAverage: 4.6,
    reviewCount: 19,
    featured: false,
    createdAt: "2026-11-18T08:15:00Z",
    specs: [],
    reviews: []
  },
  {
    id: "prod-05",
    slug: "ballistic-tech-organizer-pouch",
    sku: "STM-CRY-02",
    name: "Ballistic Tech Organizer Pouch",
    categorySlug: "carry",
    categoryName: "Everyday Carry",
    shortDescription: "1680D weatherproof nylon pouch with structured dividers for chargers and SSDs.",
    description: "",
    priceCents: 6800,
    compareAtPriceCents: null,
    stockQuantity: 32,
    imageUrl: "",
    images: [],
    variants: ["Charcoal Nylon", "Slate Olive"],
    ratingAverage: 4.8,
    reviewCount: 51,
    featured: false,
    createdAt: "2026-10-28T15:00:00Z",
    specs: [],
    reviews: []
  },
  {
    id: "prod-06",
    slug: "compact-usb-c-travel-hub",
    sku: "STM-CON-06",
    name: "Compact 6-in-1 Travel Hub",
    categorySlug: "connectivity",
    categoryName: "Connectivity",
    shortDescription: "Pocket-sized anodized aluminum hub with 4K60 HDMI and 100W pass-through.",
    description: "",
    priceCents: 7400,
    compareAtPriceCents: 8900,
    stockQuantity: 0,
    imageUrl: "",
    images: [],
    variants: ["Space Gray"],
    ratingAverage: 4.4,
    reviewCount: 16,
    featured: false,
    createdAt: "2026-10-15T11:20:00Z",
    specs: [],
    reviews: []
  },
  {
    id: "prod-07",
    slug: "studio-open-back-headphones",
    sku: "STM-AUD-07",
    name: "Acoustic Open-Back Monitor Headphones",
    categorySlug: "audio",
    categoryName: "Studio Audio",
    shortDescription: "Neutral open-back reference headphones tuned for mixing and mastering.",
    description: "",
    priceCents: 34500,
    compareAtPriceCents: null,
    stockQuantity: 3,
    imageUrl: "",
    images: [],
    variants: ["Matte Charcoal"],
    ratingAverage: 4.9,
    reviewCount: 23,
    featured: false,
    createdAt: "2026-11-19T14:00:00Z",
    specs: [],
    reviews: []
  },
  {
    id: "prod-08",
    slug: "low-profile-65-keyboard",
    sku: "STM-KEY-65",
    name: "Linear 65% Aluminum Keyboard",
    categorySlug: "keyboards",
    categoryName: "Keyboards",
    shortDescription: "Minimalist 65% desk footprint with factory-lubed linear switches and wireless mode.",
    description: "",
    priceCents: 17900,
    compareAtPriceCents: 19900,
    stockQuantity: 22,
    imageUrl: "",
    images: [],
    variants: ["Anodized Silver", "Obsidian Slate"],
    ratingAverage: 4.6,
    reviewCount: 38,
    featured: false,
    createdAt: "2026-11-04T09:45:00Z",
    specs: [],
    reviews: []
  },
  {
    id: "prod-09",
    slug: "monitor-light-bar-pro",
    sku: "STM-LGT-09",
    name: "Asymmetric Monitor Light Bar",
    categorySlug: "lighting",
    categoryName: "Lighting",
    shortDescription: "Weighted aluminum monitor light bar with wireless desk puck dimmer.",
    description: "",
    priceCents: 11800,
    compareAtPriceCents: null,
    stockQuantity: 9,
    imageUrl: "",
    images: [],
    variants: ["Matte Black"],
    ratingAverage: 4.3,
    reviewCount: 27,
    featured: false,
    createdAt: "2026-11-01T16:10:00Z",
    specs: [],
    reviews: []
  },
  {
    id: "prod-10",
    slug: "weatherproof-laptop-folio-14",
    sku: "STM-CRY-14",
    name: 'Weatherproof 14" Tech Folio',
    categorySlug: "carry",
    categoryName: "Everyday Carry",
    shortDescription: "Shock-absorbing ballistic nylon sleeve with magnetic accessory pocket.",
    description: "",
    priceCents: 5800,
    compareAtPriceCents: 7200,
    stockQuantity: 2,
    imageUrl: "",
    images: [],
    variants: ["Charcoal Nylon"],
    ratingAverage: 4.5,
    reviewCount: 14,
    featured: false,
    createdAt: "2026-11-20T08:00:00Z",
    specs: [],
    reviews: []
  }
];

// server/payments/verificationCore.ts
var PaymentVerificationError = class extends Error {
  constructor(code, message, httpStatus = 400) {
    super(message);
    this.code = code;
    this.httpStatus = httpStatus;
  }
};
function verifyAndApplyPaymentOutcome(params) {
  const { order, transaction, outcome } = params;
  if (!transaction || transaction.orderId !== order.id) {
    throw new PaymentVerificationError(
      "INVALID_REFERENCE",
      "Payment transaction reference was not found for this order.",
      404
    );
  }
  if (outcome.reference !== transaction.reference) {
    throw new PaymentVerificationError(
      "INVALID_REFERENCE",
      "Provider transaction reference does not match expected reference.",
      400
    );
  }
  if (outcome.orderId !== order.id) {
    throw new PaymentVerificationError(
      "ORDER_MISMATCH",
      "Payment transaction belongs to a different order.",
      400
    );
  }
  if (order.paymentStatus === "paid" || transaction.status === "paid") {
    return {
      alreadyProcessed: true,
      order,
      transaction
    };
  }
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  if (outcome.status === "paid") {
    const normalizedOutcomeCurrency = outcome.currency.trim().toUpperCase();
    const normalizedExpectedCurrency = transaction.currency.trim().toUpperCase();
    if (normalizedOutcomeCurrency !== normalizedExpectedCurrency) {
      throw new PaymentVerificationError(
        "CURRENCY_MISMATCH",
        `Verified currency (${normalizedOutcomeCurrency}) does not match expected (${normalizedExpectedCurrency}).`,
        400
      );
    }
    if (outcome.amountCents !== order.totalCents) {
      throw new PaymentVerificationError(
        "AMOUNT_MISMATCH",
        `Verified payment amount (${outcome.amountCents}) does not match authoritative order total (${order.totalCents}).`,
        400
      );
    }
    const updatedTransaction2 = {
      ...transaction,
      status: "paid",
      providerSessionId: outcome.providerSessionId ?? transaction.providerSessionId,
      providerPaymentIntentId: outcome.providerPaymentIntentId ?? transaction.providerPaymentIntentId,
      failureReason: null,
      verifiedAt: nowIso
    };
    const updatedOrder2 = {
      ...order,
      paymentStatus: "paid",
      status: order.status === "pending" ? "processing" : order.status
    };
    return {
      alreadyProcessed: false,
      order: updatedOrder2,
      transaction: updatedTransaction2
    };
  }
  if (outcome.status === "cancelled") {
    const updatedTransaction2 = {
      ...transaction,
      status: "cancelled",
      providerSessionId: outcome.providerSessionId ?? transaction.providerSessionId,
      failureReason: outcome.failureReason ?? "Customer cancelled payment before completion."
    };
    const updatedOrder2 = {
      ...order,
      paymentStatus: order.paymentStatus === "failed" ? "failed" : "pending"
    };
    return {
      alreadyProcessed: false,
      order: updatedOrder2,
      transaction: updatedTransaction2
    };
  }
  if (outcome.status === "pending") {
    return {
      alreadyProcessed: false,
      order,
      transaction
    };
  }
  const updatedTransaction = {
    ...transaction,
    status: "failed",
    providerSessionId: outcome.providerSessionId ?? transaction.providerSessionId,
    providerPaymentIntentId: outcome.providerPaymentIntentId ?? transaction.providerPaymentIntentId,
    failureReason: outcome.failureReason ?? "Payment authorization failed."
  };
  const updatedOrder = {
    ...order,
    paymentStatus: "failed"
  };
  return {
    alreadyProcessed: false,
    order: updatedOrder,
    transaction: updatedTransaction
  };
}

// server/payments/orderPaymentStore.ts
function getSupabaseServerCredentials() {
  const url = process.env.SUPABASE_URL?.trim() || process.env.VITE_SUPABASE_URL?.trim() || "";
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || "";
  if (!url || !serviceRoleKey) return null;
  return { url, serviceRoleKey };
}
var cachedAdminClient = null;
function isSupabaseServerConfigured() {
  return getSupabaseServerCredentials() !== null;
}
function getSupabaseAdminClient() {
  const creds = getSupabaseServerCredentials();
  if (!creds) return null;
  if (!cachedAdminClient) {
    cachedAdminClient = createClient(creds.url, creds.serviceRoleKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false
      }
    });
  }
  return cachedAdminClient;
}
function hashGuestToken(rawToken) {
  return crypto2.createHash("sha256").update(rawToken).digest("hex");
}
function constantTimeHexMatch(aHex, bHex) {
  if (!aHex || !bHex || aHex.length !== bHex.length) return false;
  return crypto2.timingSafeEqual(Buffer.from(aHex, "utf8"), Buffer.from(bHex, "utf8"));
}
function toCents(amount) {
  if (amount === null || amount === void 0) return 0;
  return Math.round(Number(amount) * 100);
}
var fallbackCatalogStock = new Map(
  FALLBACK_CATALOG_ITEMS.map((item) => [item.id, item.stockQuantity])
);
var fallbackOrders = /* @__PURE__ */ new Map();
var fallbackTransactionsByReference = /* @__PURE__ */ new Map();
var fallbackTransactionsByIdempotency = /* @__PURE__ */ new Map();
var fallbackOrderSequence = 100001;
function getFallbackCatalogById() {
  const map = /* @__PURE__ */ new Map();
  for (const item of FALLBACK_CATALOG_ITEMS) {
    const liveStock = fallbackCatalogStock.get(item.id) ?? item.stockQuantity;
    map.set(item.id, {
      id: item.id,
      slug: item.slug,
      sku: item.sku,
      name: item.name,
      categorySlug: item.categorySlug,
      categoryName: item.categoryName,
      shortDescription: item.name,
      description: item.name,
      priceCents: item.priceCents,
      compareAtPriceCents: item.compareAtPriceCents,
      stockQuantity: liveStock,
      imageUrl: "",
      images: [],
      variants: item.variants,
      ratingAverage: 0,
      reviewCount: 0,
      featured: false,
      createdAt: (/* @__PURE__ */ new Date(0)).toISOString(),
      specs: [],
      reviews: []
    });
  }
  return map;
}
function getFallbackCatalogStockSnapshot() {
  const snapshot = {};
  fallbackCatalogStock.forEach((stock, id) => {
    snapshot[id] = stock;
  });
  return snapshot;
}
function createFallbackOrder(params) {
  const existingOrders = Array.from(fallbackOrders.values()).map((entry) => ({
    ...entry.order,
    idempotencyKey: entry.idempotencyKey
  }));
  const built = buildAuthoritativeLocalOrder({
    requestedItems: params.items,
    catalogById: getFallbackCatalogById(),
    customer: params.customer,
    userId: params.userId,
    idempotencyKey: params.idempotencyKey,
    existingOrders,
    nextSequenceNumber: fallbackOrderSequence
  });
  if (!built.deduplicated) {
    fallbackOrderSequence += 1;
    built.updatedStockByProductId.forEach((nextStock, productId) => {
      fallbackCatalogStock.set(productId, Math.max(0, nextStock));
    });
    const rawGuestToken = built.order.guestAccessToken || null;
    const { idempotencyKey: usedKey, ...cleanOrder } = built.order;
    fallbackOrders.set(cleanOrder.id, {
      order: cleanOrder,
      idempotencyKey: usedKey,
      guestTokenHash: rawGuestToken ? hashGuestToken(rawGuestToken) : null
    });
  }
  return {
    order: built.order,
    updatedStock: getFallbackCatalogStockSnapshot()
  };
}
function listFallbackOrdersForUser(userId) {
  const results = [];
  for (const entry of fallbackOrders.values()) {
    if (!entry.order.isGuest && entry.order.userId === userId) {
      results.push({ ...entry.order, guestAccessToken: void 0 });
    }
  }
  return results.sort(
    (a, b) => new Date(b.placedAt).getTime() - new Date(a.placedAt).getTime()
  );
}
async function extractCallerIdentity(headers) {
  const rawAuth = Array.isArray(headers.authorization) ? headers.authorization[0] : headers.authorization;
  const rawGuest = Array.isArray(headers["x-guest-token"]) ? headers["x-guest-token"][0] : headers["x-guest-token"];
  const guestToken = rawGuest?.trim() || null;
  let userId = null;
  if (rawAuth && rawAuth.toLowerCase().startsWith("bearer ")) {
    const jwt = rawAuth.slice(7).trim();
    const admin = getSupabaseAdminClient();
    if (admin && jwt) {
      const { data, error } = await admin.auth.getUser(jwt);
      if (!error && data?.user?.id) {
        userId = data.user.id;
      }
    }
  }
  return { userId, guestToken };
}
function mapSupabaseOrderWithItems(row) {
  const items = (row.order_items ?? []).map((item) => ({
    id: item.id,
    productId: item.product_id,
    productSlug: "",
    name: item.product_name,
    variant: "Standard",
    unitPriceCents: toCents(item.unit_price),
    quantity: item.quantity
  }));
  return {
    id: row.id,
    orderNumber: row.order_number,
    userId: row.user_id,
    placedAt: row.created_at,
    status: row.order_status,
    paymentStatus: row.payment_status,
    paymentMethod: row.payment_method === "cash_on_delivery" ? "cash_on_delivery" : "card_placeholder",
    customerName: row.shipping_name,
    customerEmail: row.email,
    customerPhone: row.phone,
    isGuest: row.user_id === null,
    shippingAddress: {
      line1: row.shipping_address,
      city: row.shipping_city,
      state: row.shipping_state,
      postalCode: row.shipping_postal_code,
      country: row.shipping_country || "United States"
    },
    subtotalCents: toCents(row.subtotal),
    shippingCents: toCents(row.delivery_fee),
    totalCents: toCents(row.total_amount),
    items
  };
}
async function fetchAuthorizedOrder(orderIdOrNumber, caller) {
  const cleanId = orderIdOrNumber.trim();
  const admin = getSupabaseAdminClient();
  if (admin) {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      cleanId
    );
    let query = admin.from("orders").select(
      "id, order_number, user_id, email, phone, shipping_name, shipping_address, shipping_city, shipping_state, shipping_postal_code, shipping_country, subtotal, delivery_fee, total_amount, payment_status, order_status, payment_method, guest_token_hash, created_at, order_items(id, product_id, product_name, quantity, unit_price, subtotal)"
    );
    query = isUuid ? query.eq("id", cleanId) : query.eq("order_number", cleanId);
    const { data, error } = await query.maybeSingle();
    if (error) {
      console.error("[fetchAuthorizedOrder]", error.message);
      throw new PaymentVerificationError("ORDER_LOOKUP_FAILED", "Unable to load order details.", 500);
    }
    if (!data) {
      throw new PaymentVerificationError("ORDER_NOT_FOUND", "Order was not found.", 404);
    }
    const row = data;
    const isOwner2 = Boolean(row.user_id && caller.userId && row.user_id === caller.userId);
    const isGuestAuthorized2 = Boolean(
      !row.user_id && row.guest_token_hash && caller.guestToken && constantTimeHexMatch(hashGuestToken(caller.guestToken), row.guest_token_hash)
    );
    if (!isOwner2 && !isGuestAuthorized2) {
      throw new PaymentVerificationError(
        "FORBIDDEN",
        "You are not authorized to access or pay for this order.",
        403
      );
    }
    return mapSupabaseOrderWithItems(row);
  }
  let found = fallbackOrders.get(cleanId);
  if (!found) {
    for (const candidate of fallbackOrders.values()) {
      if (candidate.order.orderNumber === cleanId) {
        found = candidate;
        break;
      }
    }
  }
  if (!found) {
    throw new PaymentVerificationError("ORDER_NOT_FOUND", "Order was not found.", 404);
  }
  const isOwner = Boolean(
    !found.order.isGuest && found.order.userId && caller.userId === found.order.userId
  );
  const isGuestAuthorized = Boolean(
    found.order.isGuest && found.guestTokenHash && caller.guestToken && constantTimeHexMatch(hashGuestToken(caller.guestToken), found.guestTokenHash)
  );
  if (!isOwner && !isGuestAuthorized) {
    throw new PaymentVerificationError(
      "FORBIDDEN",
      "You are not authorized to access or pay for this order.",
      403
    );
  }
  return { ...found.order, guestAccessToken: void 0 };
}
async function fetchOrderInternal(orderId) {
  const cleanId = orderId.trim();
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    cleanId
  );
  const admin = getSupabaseAdminClient();
  if (admin) {
    if (!isUuid) return null;
    const { data, error } = await admin.from("orders").select(
      "id, order_number, user_id, email, phone, shipping_name, shipping_address, shipping_city, shipping_state, shipping_postal_code, shipping_country, subtotal, delivery_fee, total_amount, payment_status, order_status, payment_method, guest_token_hash, created_at, order_items(id, product_id, product_name, quantity, unit_price, subtotal)"
    ).eq("id", cleanId).maybeSingle();
    if (error || !data) return null;
    return mapSupabaseOrderWithItems(data);
  }
  const entry = fallbackOrders.get(cleanId);
  return entry ? { ...entry.order, guestAccessToken: void 0 } : null;
}
function mapSupabaseTxRow(row) {
  return {
    id: row.id,
    orderId: row.order_id,
    provider: row.provider,
    reference: row.reference,
    idempotencyKey: row.idempotency_key || row.reference,
    expectedAmountCents: toCents(row.expected_amount),
    currency: row.currency,
    status: row.status,
    providerSessionId: row.provider_session_id,
    providerPaymentIntentId: row.provider_payment_intent_id,
    failureReason: row.failure_reason,
    verifiedAt: row.verified_at,
    createdAt: row.created_at
  };
}
function isMissingRelationOrRpcError(error) {
  if (!error) return false;
  const code = error.code || "";
  const msg = (error.message || "").toLowerCase();
  return code === "PGRST205" || code === "PGRST202" || code === "42P01" || code === "42883" || msg.includes("schema cache") || msg.includes("does not exist");
}
async function findPaymentTransactionByIdempotencyKey(idempotencyKey) {
  if (!idempotencyKey) return null;
  const admin = getSupabaseAdminClient();
  if (admin) {
    const { data, error } = await admin.from("payment_transactions").select("*").eq("idempotency_key", idempotencyKey).maybeSingle();
    if (!error && data) {
      return mapSupabaseTxRow(data);
    }
    if (error && !isMissingRelationOrRpcError(error)) {
      return null;
    }
  }
  return fallbackTransactionsByIdempotency.get(idempotencyKey) ?? null;
}
async function findPaymentTransactionByReference(reference) {
  if (!reference) return null;
  const admin = getSupabaseAdminClient();
  if (admin) {
    const { data, error } = await admin.from("payment_transactions").select("*").eq("reference", reference).maybeSingle();
    if (!error && data) {
      return mapSupabaseTxRow(data);
    }
    if (error && !isMissingRelationOrRpcError(error)) {
      return null;
    }
  }
  return fallbackTransactionsByReference.get(reference) ?? null;
}
async function saveNewPaymentTransaction(params) {
  const admin = getSupabaseAdminClient();
  if (admin) {
    const { data, error } = await admin.from("payment_transactions").insert({
      order_id: params.orderId,
      provider: params.provider,
      reference: params.reference,
      idempotency_key: params.idempotencyKey,
      expected_amount: Number((params.expectedAmountCents / 100).toFixed(2)),
      currency: params.currency.toUpperCase(),
      status: "pending",
      provider_session_id: params.providerSessionId
    }).select("*").single();
    if (!error && data) {
      return mapSupabaseTxRow(data);
    }
    if (error && !isMissingRelationOrRpcError(error)) {
      throw new Error(error.message || "Failed to record payment transaction.");
    }
  }
  const record = {
    id: crypto2.randomUUID(),
    orderId: params.orderId,
    provider: params.provider,
    reference: params.reference,
    idempotencyKey: params.idempotencyKey,
    expectedAmountCents: params.expectedAmountCents,
    currency: params.currency.toUpperCase(),
    status: "pending",
    providerSessionId: params.providerSessionId,
    providerPaymentIntentId: null,
    failureReason: null,
    verifiedAt: null,
    createdAt: (/* @__PURE__ */ new Date()).toISOString()
  };
  fallbackTransactionsByReference.set(record.reference, record);
  fallbackTransactionsByIdempotency.set(record.idempotencyKey, record);
  return record;
}
async function finalizeVerifiedPayment(params) {
  const { order, transaction, outcome } = params;
  const admin = getSupabaseAdminClient();
  if (admin) {
    const checked = verifyAndApplyPaymentOutcome({ order, transaction, outcome });
    const { data, error } = await admin.rpc("apply_verified_payment_result", {
      p_order_id: order.id,
      p_reference: transaction.reference,
      p_provider: outcome.provider,
      p_verified_status: outcome.status,
      p_verified_amount: Number((outcome.amountCents / 100).toFixed(2)),
      p_verified_currency: outcome.currency.toUpperCase(),
      p_provider_session_id: outcome.providerSessionId ?? null,
      p_provider_payment_intent_id: outcome.providerPaymentIntentId ?? null,
      p_failure_reason: outcome.failureReason ?? null
    });
    if (!error) {
      const rpcResult = data ?? {};
      const refreshedOrder2 = await fetchOrderInternal(order.id) ?? checked.order;
      const refreshedTx = await findPaymentTransactionByReference(transaction.reference) ?? checked.transaction;
      return {
        alreadyProcessed: Boolean(rpcResult.already_processed),
        order: refreshedOrder2,
        transaction: refreshedTx
      };
    }
    if (!isMissingRelationOrRpcError(error)) {
      throw new PaymentVerificationError("PAYMENT_RPC_FAILED", error.message, 400);
    }
    if (!checked.alreadyProcessed) {
      const { error: orderUpdateError } = await admin.from("orders").update({
        payment_status: checked.order.paymentStatus,
        order_status: checked.order.status
      }).eq("id", order.id);
      if (orderUpdateError) {
        console.error("[finalizeVerifiedPayment]", orderUpdateError.message);
        throw new PaymentVerificationError(
          "ORDER_UPDATE_FAILED",
          "Unable to persist payment status update.",
          500
        );
      }
      fallbackTransactionsByReference.set(checked.transaction.reference, checked.transaction);
      fallbackTransactionsByIdempotency.set(
        checked.transaction.idempotencyKey,
        checked.transaction
      );
    }
    const refreshedOrder = await fetchOrderInternal(order.id) ?? checked.order;
    return {
      alreadyProcessed: checked.alreadyProcessed,
      order: refreshedOrder,
      transaction: checked.transaction
    };
  }
  const applied = verifyAndApplyPaymentOutcome({ order, transaction, outcome });
  const storedOrderEntry = fallbackOrders.get(order.id);
  if (storedOrderEntry && !applied.alreadyProcessed) {
    storedOrderEntry.order = applied.order;
    fallbackTransactionsByReference.set(applied.transaction.reference, applied.transaction);
    fallbackTransactionsByIdempotency.set(
      applied.transaction.idempotencyKey,
      applied.transaction
    );
  }
  return applied;
}

// server/payments/paystackProvider.ts
import crypto3 from "node:crypto";
import { Paystack } from "@paystack/paystack-sdk";
function getPaystackSecretKey() {
  const key = process.env.PAYSTACK_SECRET_KEY?.trim() || "";
  if (!key) {
    throw new Error("PAYSTACK_SECRET_KEY is not configured on the server.");
  }
  return key;
}
function getPaystackClient() {
  return new Paystack(getPaystackSecretKey());
}
function parsePaystackMetadata(rawMetadata) {
  if (!rawMetadata) return {};
  let obj = rawMetadata;
  if (typeof rawMetadata === "string") {
    try {
      obj = JSON.parse(rawMetadata);
    } catch {
      return {};
    }
  }
  if (!obj || typeof obj !== "object") return {};
  const record = obj;
  const out = {};
  if (typeof record.order_id === "string") out.order_id = record.order_id;
  if (typeof record.order_number === "string") out.order_number = record.order_number;
  if (typeof record.reference === "string") out.reference = record.reference;
  return out;
}
function mapPaystackStatus(rawStatus, gatewayResponse) {
  const normalized = (rawStatus || "").trim().toLowerCase();
  if (normalized === "success") {
    return { status: "paid", failureReason: null };
  }
  if (normalized === "abandoned") {
    return {
      status: "cancelled",
      failureReason: gatewayResponse || "Payment session was abandoned before completion."
    };
  }
  if (normalized === "failed" || normalized === "reversed") {
    return {
      status: "failed",
      failureReason: gatewayResponse || "Card or bank payment was declined by Paystack."
    };
  }
  return {
    status: "pending",
    failureReason: null
  };
}
var PaystackPaymentProvider = class {
  constructor() {
    this.name = "paystack";
  }
  get mode() {
    const key = process.env.PAYSTACK_SECRET_KEY?.trim() || "";
    return key.startsWith("sk_live_") ? "live" : "test";
  }
  async initializePayment(input) {
    const paystack = getPaystackClient();
    const { order, reference, currency, appOrigin } = input;
    const upperCurrency = currency.trim().toUpperCase();
    const callbackUrl = `${appOrigin}/checkout/payment-callback?orderId=${encodeURIComponent(order.id)}&reference=${encodeURIComponent(reference)}`;
    const response = await paystack.transaction.initialize({
      email: order.customerEmail,
      amount: order.totalCents,
      currency: upperCurrency,
      reference,
      callback_url: callbackUrl,
      metadata: JSON.stringify({
        order_id: order.id,
        order_number: order.orderNumber,
        reference
      })
    });
    const data = response.data ?? {};
    if (!response.status || !data.authorization_url || !data.access_code) {
      throw new Error(
        response.message || "Paystack did not return a hosted checkout authorization URL."
      );
    }
    return {
      provider: "paystack",
      reference: data.reference || reference,
      providerSessionId: data.access_code,
      checkoutUrl: data.authorization_url
    };
  }
  async verifyTransaction(input) {
    const reference = input.reference.trim();
    if (!reference) {
      throw new Error("Missing Paystack transaction reference for verification.");
    }
    const paystack = getPaystackClient();
    const response = await paystack.transaction.verify({ reference });
    if (!response.status || !response.data) {
      throw new Error(
        response.message || "Paystack could not verify the specified transaction reference."
      );
    }
    const data = response.data;
    const meta = parsePaystackMetadata(data.metadata);
    const { status, failureReason } = mapPaystackStatus(
      data.status,
      typeof data.gateway_response === "string" ? data.gateway_response : void 0
    );
    const amountSubunit = typeof data.amount === "number" ? Math.round(data.amount) : Math.round(Number(data.amount || 0));
    return {
      provider: "paystack",
      status,
      orderId: meta.order_id || input.orderId,
      reference: data.reference || reference,
      amountCents: Number.isFinite(amountSubunit) ? amountSubunit : 0,
      currency: String(data.currency || "").trim().toUpperCase(),
      providerSessionId: input.providerSessionId ?? null,
      providerPaymentIntentId: data.id !== void 0 ? String(data.id) : null,
      failureReason
    };
  }
  async verifyWebhook(rawBody, signatureHeader) {
    const secretKey = getPaystackSecretKey();
    if (!signatureHeader) {
      throw new Error("Missing x-paystack-signature header.");
    }
    const expectedHashHex = crypto3.createHmac("sha512", secretKey).update(rawBody).digest("hex");
    const normalizedSig = signatureHeader.trim().toLowerCase();
    if (normalizedSig.length !== expectedHashHex.length || !/^[0-9a-f]+$/.test(normalizedSig) || !crypto3.timingSafeEqual(
      Buffer.from(expectedHashHex, "hex"),
      Buffer.from(normalizedSig, "hex")
    )) {
      throw new Error("Invalid Paystack webhook signature.");
    }
    const payload = JSON.parse(rawBody.toString("utf8"));
    const eventType = payload?.event || "";
    const data = payload?.data;
    if (!data || !data.reference) {
      return null;
    }
    if (eventType !== "charge.success" && eventType !== "charge.failed") {
      return null;
    }
    const meta = parsePaystackMetadata(data.metadata);
    const orderId = meta.order_id || "";
    if (!orderId) {
      return null;
    }
    const mapped = eventType === "charge.success" && (data.status || "success").toLowerCase() === "success" ? { status: "paid", failureReason: null } : {
      status: "failed",
      failureReason: typeof data.gateway_response === "string" ? data.gateway_response : "Charge failed on Paystack."
    };
    const amountSubunit = typeof data.amount === "number" ? Math.round(data.amount) : Math.round(Number(data.amount || 0));
    return {
      provider: "paystack",
      status: mapped.status,
      orderId,
      reference: data.reference,
      amountCents: Number.isFinite(amountSubunit) ? amountSubunit : 0,
      currency: String(data.currency || "").trim().toUpperCase(),
      providerSessionId: null,
      providerPaymentIntentId: data.id !== void 0 ? String(data.id) : null,
      failureReason: mapped.failureReason
    };
  }
};

// server/payments/sandboxProvider.ts
import crypto4 from "node:crypto";
var EPHEMERAL_FALLBACK_SECRET = crypto4.randomBytes(32).toString("hex");
function getSandboxSigningSecret() {
  return process.env.PAYMENT_SANDBOX_SECRET?.trim() || EPHEMERAL_FALLBACK_SECRET;
}
function signSessionPayload(reference, orderId, amountCents) {
  return crypto4.createHmac("sha256", getSandboxSigningSecret()).update(`${reference}:${orderId}:${amountCents}`).digest("hex");
}
var sandboxSessions = /* @__PURE__ */ new Map();
var SandboxPaymentProvider = class {
  constructor() {
    this.name = "sandbox";
    this.mode = "test";
  }
  async initializePayment(input) {
    const existing = sandboxSessions.get(input.reference);
    if (existing) {
      return {
        provider: "sandbox",
        reference: existing.reference,
        providerSessionId: existing.providerSessionId,
        checkoutUrl: `/payment/sandbox?orderId=${encodeURIComponent(existing.orderId)}&reference=${encodeURIComponent(existing.reference)}`
      };
    }
    const providerSessionId = `sbx_sess_${crypto4.randomBytes(12).toString("hex")}`;
    const signature = signSessionPayload(
      input.reference,
      input.order.id,
      input.order.totalCents
    );
    sandboxSessions.set(input.reference, {
      reference: input.reference,
      providerSessionId,
      orderId: input.order.id,
      orderNumber: input.order.orderNumber,
      customerEmail: input.order.customerEmail,
      amountCents: input.order.totalCents,
      currency: input.currency.toUpperCase(),
      status: "pending",
      failureReason: null,
      signature,
      createdAt: (/* @__PURE__ */ new Date()).toISOString()
    });
    return {
      provider: "sandbox",
      reference: input.reference,
      providerSessionId,
      checkoutUrl: `/payment/sandbox?orderId=${encodeURIComponent(input.order.id)}&reference=${encodeURIComponent(input.reference)}`
    };
  }
  getPublicSession(reference, orderId) {
    const sess = sandboxSessions.get(reference);
    if (!sess || sess.orderId !== orderId) return null;
    const { signature: _sig, ...safeView } = sess;
    return safeView;
  }
  completeSession(params) {
    const sess = sandboxSessions.get(params.reference);
    if (!sess || sess.orderId !== params.orderId) {
      throw new Error("INVALID_REFERENCE: Sandbox payment session not found.");
    }
    const expectedSig = signSessionPayload(sess.reference, sess.orderId, sess.amountCents);
    if (!crypto4.timingSafeEqual(
      Buffer.from(sess.signature, "utf8"),
      Buffer.from(expectedSig, "utf8")
    )) {
      throw new Error("INVALID_SIGNATURE: Sandbox session integrity check failed.");
    }
    if (sess.status === "paid") {
      return sess;
    }
    sess.status = params.outcome;
    sess.failureReason = params.outcome === "failed" ? params.failureReason || "Simulated card decline from Sandbox Test Gateway." : params.outcome === "cancelled" ? "Payment cancelled by customer in Sandbox Test Gateway." : null;
    if (typeof params.overrideAmountCents === "number") {
      sess.amountCents = params.overrideAmountCents;
    }
    return sess;
  }
  async verifyTransaction(input) {
    const sess = sandboxSessions.get(input.reference);
    if (!sess) {
      throw new Error("INVALID_REFERENCE: Transaction reference was not found on payment provider.");
    }
    return {
      provider: "sandbox",
      status: sess.status,
      orderId: sess.orderId,
      reference: sess.reference,
      amountCents: sess.amountCents,
      currency: sess.currency,
      providerSessionId: sess.providerSessionId,
      providerPaymentIntentId: `sbx_pi_${sess.reference}`,
      failureReason: sess.failureReason
    };
  }
};
var sandboxProviderInstance = new SandboxPaymentProvider();

// server/payments/providerRegistry.ts
var paystackProviderInstance = new PaystackPaymentProvider();
function getActivePaymentCurrency() {
  return (process.env.PAYSTACK_CURRENCY?.trim() || process.env.PAYMENT_CURRENCY?.trim() || "NGN").toUpperCase();
}
function getActivePaymentProvider() {
  const configured = (process.env.PAYMENT_PROVIDER?.trim() || "").toLowerCase();
  const hasPaystackKey = Boolean(process.env.PAYSTACK_SECRET_KEY?.trim());
  if (configured === "paystack") {
    if (!hasPaystackKey) {
      throw new Error(
        'PAYMENT_PROVIDER is set to "paystack", but PAYSTACK_SECRET_KEY is not configured.'
      );
    }
    return paystackProviderInstance;
  }
  if (configured === "sandbox") {
    return sandboxProviderInstance;
  }
  return hasPaystackKey ? paystackProviderInstance : sandboxProviderInstance;
}
function getProviderByName(name) {
  return name === "paystack" ? paystackProviderInstance : sandboxProviderInstance;
}
function getPaymentPublicConfig() {
  const hasPaystackKey = Boolean(process.env.PAYSTACK_SECRET_KEY?.trim());
  const configured = (process.env.PAYMENT_PROVIDER?.trim() || "").toLowerCase();
  const currency = getActivePaymentCurrency();
  if (configured === "paystack" || !configured && hasPaystackKey) {
    return {
      provider: "paystack",
      mode: paystackProviderInstance.mode,
      currency,
      paystackConfigured: hasPaystackKey
    };
  }
  return {
    provider: "sandbox",
    mode: "test",
    currency,
    paystackConfigured: hasPaystackKey
  };
}

// server/admin/adminService.ts
import crypto5 from "node:crypto";
var AdminApiError = class extends Error {
  constructor(code, message, httpStatus = 400) {
    super(message);
    this.code = code;
    this.httpStatus = httpStatus;
  }
};
var ALLOWED_ORDER_STATUSES = [
  "pending",
  "confirmed",
  "processing",
  "shipped",
  "delivered",
  "cancelled"
];
var ALLOWED_MESSAGE_STATUSES = ["new", "reviewed", "resolved"];
function toCents2(amount) {
  if (amount === null || amount === void 0) return 0;
  return Math.round(Number(amount) * 100);
}
function centsToDecimal(cents) {
  return Number((cents / 100).toFixed(2));
}
function isMissingColumnOrRelationError(error) {
  if (!error) return false;
  const code = error.code || "";
  const msg = (error.message || "").toLowerCase();
  return code === "PGRST205" || code === "PGRST204" || code === "42P01" || code === "42703" || msg.includes("schema cache") || msg.includes("does not exist") || msg.includes("could not find the");
}
var UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function assertUuid(value, label = "Record ID") {
  const clean = typeof value === "string" ? value.trim() : "";
  if (!UUID_REGEX.test(clean)) {
    throw new AdminApiError("INVALID_INPUT", `${label} is invalid.`, 400);
  }
  return clean;
}
function isValidSlug(slug) {
  return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug);
}
function slugifyText(input) {
  return input.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 120);
}
function isSafeAssetOrHttpUrl(url) {
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}
function normalizeImages(images, fallbackAlt) {
  if (!Array.isArray(images)) return [];
  const cleaned = [];
  for (let i = 0; i < Math.min(images.length, 10); i += 1) {
    const item = images[i];
    if (!item || typeof item !== "object") continue;
    const rawUrl = typeof item.url === "string" ? item.url.trim() : "";
    if (!rawUrl) continue;
    if (!isSafeAssetOrHttpUrl(rawUrl)) {
      throw new AdminApiError(
        "INVALID_IMAGE_URL",
        "Product image URLs must use http://, https://, or a valid local / asset path.",
        400
      );
    }
    const rawAlt = typeof item.alt === "string" ? item.alt.trim() : "";
    cleaned.push({
      id: typeof item.id === "string" ? item.id : void 0,
      url: rawUrl,
      alt: (rawAlt || fallbackAlt).slice(0, 255),
      displayOrder: i
    });
  }
  return cleaned;
}
function requireAdminSupabase() {
  const admin = getSupabaseAdminClient();
  if (!isSupabaseServerConfigured() || !admin) {
    throw new AdminApiError(
      "SUPABASE_NOT_CONFIGURED",
      "Supabase server credentials are required for admin management operations.",
      503
    );
  }
  return admin;
}
async function requireAdminCaller(headers) {
  const rawAuth = Array.isArray(headers.authorization) ? headers.authorization[0] : headers.authorization;
  if (!rawAuth || !rawAuth.toLowerCase().startsWith("bearer ")) {
    throw new AdminApiError("UNAUTHORIZED", "Authentication token is required.", 401);
  }
  const jwt = rawAuth.slice(7).trim();
  if (!jwt) {
    throw new AdminApiError("UNAUTHORIZED", "Authentication token is required.", 401);
  }
  const admin = requireAdminSupabase();
  const { data: userData, error: userError } = await admin.auth.getUser(jwt);
  if (userError || !userData?.user?.id) {
    throw new AdminApiError("UNAUTHORIZED", "Your session is invalid or has expired.", 401);
  }
  const { data: profile, error: profileError } = await admin.from("profiles").select("*").eq("id", userData.user.id).maybeSingle();
  if (profileError) {
    throw new AdminApiError("PROFILE_LOOKUP_FAILED", "Unable to verify administrator privileges.", 500);
  }
  if (!profile || profile.role !== "admin") {
    throw new AdminApiError(
      "FORBIDDEN",
      "Administrator access is required for this operation.",
      403
    );
  }
  if (profile.is_active === false) {
    throw new AdminApiError(
      "ACCOUNT_DISABLED",
      "This administrator account is currently deactivated.",
      403
    );
  }
  return {
    userId: userData.user.id,
    email: userData.user.email || "",
    role: "admin"
  };
}
async function listSafeAuthUsersMap() {
  const admin = requireAdminSupabase();
  const map = /* @__PURE__ */ new Map();
  let page = 1;
  const perPage = 200;
  for (let i = 0; i < 20; i += 1) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage });
    if (error || !data?.users || data.users.length === 0) break;
    for (const u of data.users) {
      map.set(u.id, {
        id: u.id,
        email: u.email || "",
        emailConfirmed: Boolean(u.email_confirmed_at),
        createdAt: u.created_at,
        lastSignInAt: u.last_sign_in_at ?? null
      });
    }
    if (data.users.length < perPage) break;
    page += 1;
  }
  return map;
}
async function listAdminCategories() {
  const admin = requireAdminSupabase();
  const [{ data: categories, error: catErr }, { data: products, error: prodErr }] = await Promise.all([
    admin.from("categories").select("*").order("name", { ascending: true }),
    admin.from("products").select("id, category_id")
  ]);
  if (catErr) {
    throw new AdminApiError("CATEGORY_LOAD_FAILED", catErr.message, 500);
  }
  if (prodErr) {
    throw new AdminApiError("PRODUCT_LOAD_FAILED", prodErr.message, 500);
  }
  const counts = /* @__PURE__ */ new Map();
  for (const p of products ?? []) {
    counts.set(p.category_id, (counts.get(p.category_id) ?? 0) + 1);
  }
  return (categories ?? []).map((row) => ({
    id: row.id,
    name: row.name,
    slug: row.slug,
    description: row.description || "",
    imageUrl: row.image_url ?? null,
    isActive: row.is_active ?? true,
    productCount: counts.get(row.id) ?? 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }));
}
async function createAdminCategory(input) {
  const admin = requireAdminSupabase();
  const name = typeof input.name === "string" ? input.name.trim() : "";
  if (name.length < 2 || name.length > 120) {
    throw new AdminApiError("INVALID_INPUT", "Category name must be between 2 and 120 characters.", 400);
  }
  const slug = typeof input.slug === "string" && input.slug.trim() ? slugifyText(input.slug) : slugifyText(name);
  if (!isValidSlug(slug)) {
    throw new AdminApiError(
      "INVALID_SLUG",
      "Category slug must contain lowercase letters, numbers, and hyphens only.",
      400
    );
  }
  const description = typeof input.description === "string" ? input.description.trim() : "";
  const rawImg = typeof input.imageUrl === "string" ? input.imageUrl.trim() : "";
  if (rawImg && !isSafeAssetOrHttpUrl(rawImg)) {
    throw new AdminApiError(
      "INVALID_IMAGE_URL",
      "Category image URL must use http://, https://, or a valid / path.",
      400
    );
  }
  const isActive = input.isActive !== false;
  const insertPayload = {
    name,
    slug,
    description,
    image_url: rawImg || null,
    is_active: isActive
  };
  let { data, error } = await admin.from("categories").insert(insertPayload).select("*").single();
  if (error && isMissingColumnOrRelationError(error)) {
    delete insertPayload.is_active;
    const retry = await admin.from("categories").insert(insertPayload).select("*").single();
    data = retry.data;
    error = retry.error;
  }
  if (error || !data) {
    if (error?.code === "23505") {
      throw new AdminApiError("DUPLICATE_SLUG", "A category with this slug already exists.", 409);
    }
    throw new AdminApiError("CATEGORY_CREATE_FAILED", error?.message || "Unable to create category.", 400);
  }
  return {
    id: data.id,
    name: data.name,
    slug: data.slug,
    description: data.description || "",
    imageUrl: data.image_url ?? null,
    isActive: data.is_active ?? true,
    productCount: 0,
    createdAt: data.created_at,
    updatedAt: data.updated_at
  };
}
async function updateAdminCategory(categoryId, input) {
  const admin = requireAdminSupabase();
  const validCategoryId = assertUuid(categoryId, "Category ID");
  const patch = {};
  if (input.name !== void 0) {
    const name = input.name.trim();
    if (name.length < 2 || name.length > 120) {
      throw new AdminApiError("INVALID_INPUT", "Category name must be between 2 and 120 characters.", 400);
    }
    patch.name = name;
  }
  if (input.slug !== void 0) {
    const slug = slugifyText(input.slug);
    if (!isValidSlug(slug)) {
      throw new AdminApiError(
        "INVALID_SLUG",
        "Category slug must contain lowercase letters, numbers, and hyphens only.",
        400
      );
    }
    patch.slug = slug;
  }
  if (input.description !== void 0) {
    patch.description = input.description.trim();
  }
  if (input.imageUrl !== void 0) {
    const rawImg = typeof input.imageUrl === "string" ? input.imageUrl.trim() : "";
    if (rawImg && !isSafeAssetOrHttpUrl(rawImg)) {
      throw new AdminApiError(
        "INVALID_IMAGE_URL",
        "Category image URL must use http://, https://, or a valid / path.",
        400
      );
    }
    patch.image_url = rawImg || null;
  }
  if (input.isActive !== void 0) {
    patch.is_active = Boolean(input.isActive);
  }
  const { data, error } = await admin.from("categories").update(patch).eq("id", validCategoryId).select("*").maybeSingle();
  if (error) {
    if (isMissingColumnOrRelationError(error) && "is_active" in patch) {
      throw new AdminApiError(
        "MIGRATION_REQUIRED",
        "Run migration 0005_admin_and_contact.sql in Supabase to enable category activation toggling.",
        400
      );
    }
    if (error.code === "23505") {
      throw new AdminApiError("DUPLICATE_SLUG", "Another category already uses this slug.", 409);
    }
    throw new AdminApiError("CATEGORY_UPDATE_FAILED", error.message, 400);
  }
  if (!data) {
    throw new AdminApiError("NOT_FOUND", "Category not found.", 404);
  }
  const { count } = await admin.from("products").select("id", { count: "exact", head: true }).eq("category_id", validCategoryId);
  return {
    id: data.id,
    name: data.name,
    slug: data.slug,
    description: data.description || "",
    imageUrl: data.image_url ?? null,
    isActive: data.is_active ?? true,
    productCount: count ?? 0,
    createdAt: data.created_at,
    updatedAt: data.updated_at
  };
}
async function deleteAdminCategory(categoryId) {
  const admin = requireAdminSupabase();
  const validCategoryId = assertUuid(categoryId, "Category ID");
  const { count, error: countErr } = await admin.from("products").select("id", { count: "exact", head: true }).eq("category_id", validCategoryId);
  if (countErr) {
    console.error("[deleteAdminCategory:count]", countErr.message);
    throw new AdminApiError("CATEGORY_CHECK_FAILED", "Unable to verify category usage.", 500);
  }
  if ((count ?? 0) > 0) {
    throw new AdminApiError(
      "CATEGORY_IN_USE",
      `Cannot delete this category because ${count} product${count === 1 ? " still belongs" : "s still belong"} to it. Reassign those products or deactivate the category instead.`,
      409
    );
  }
  const { data, error } = await admin.from("categories").delete().eq("id", validCategoryId).select("id").maybeSingle();
  if (error) {
    if (error.code === "23503") {
      throw new AdminApiError(
        "CATEGORY_IN_USE",
        "This category is referenced by existing products and cannot be deleted.",
        409
      );
    }
    throw new AdminApiError("CATEGORY_DELETE_FAILED", error.message, 400);
  }
  if (!data) {
    throw new AdminApiError("NOT_FOUND", "Category not found.", 404);
  }
}
function mapAdminProductRow(row, reviewStats) {
  const priceCents = toCents2(row.price);
  const compareCents = row.compare_at_price !== null ? toCents2(row.compare_at_price) : null;
  return {
    id: row.id,
    categoryId: row.category_id,
    categoryName: row.categories?.name || "Uncategorized",
    categorySlug: row.categories?.slug || "hardware",
    name: row.name,
    slug: row.slug,
    sku: row.sku,
    description: row.description || "",
    priceCents,
    compareAtPriceCents: compareCents && compareCents > priceCents ? compareCents : null,
    stockQuantity: row.stock_quantity,
    isActive: row.is_active,
    images: (row.product_images ?? []).slice().sort((a, b) => a.display_order - b.display_order).map((img) => ({
      id: img.id,
      url: img.image_url,
      alt: img.alt_text || row.name,
      displayOrder: img.display_order
    })),
    ratingAverage: reviewStats && reviewStats.count > 0 ? Number((reviewStats.sum / reviewStats.count).toFixed(1)) : 0,
    reviewCount: reviewStats?.count ?? 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}
async function listAdminProducts() {
  const admin = requireAdminSupabase();
  const [{ data: products, error: prodErr }, { data: reviews }] = await Promise.all([
    admin.from("products").select(
      "id, category_id, name, slug, description, price, compare_at_price, stock_quantity, sku, is_active, created_at, updated_at, categories(id, name, slug), product_images(id, image_url, alt_text, display_order)"
    ).order("created_at", { ascending: false }),
    admin.from("reviews").select("product_id, rating")
  ]);
  if (prodErr) {
    throw new AdminApiError("PRODUCT_LOAD_FAILED", prodErr.message, 500);
  }
  const statsMap = /* @__PURE__ */ new Map();
  for (const r of reviews ?? []) {
    const existing = statsMap.get(r.product_id) ?? { sum: 0, count: 0 };
    statsMap.set(r.product_id, {
      sum: existing.sum + r.rating,
      count: existing.count + 1
    });
  }
  return (products ?? []).map(
    (row) => mapAdminProductRow(row, statsMap.get(row.id))
  );
}
async function createAdminProduct(input) {
  const admin = requireAdminSupabase();
  const name = typeof input.name === "string" ? input.name.trim() : "";
  if (name.length < 2 || name.length > 180) {
    throw new AdminApiError("INVALID_INPUT", "Product name must be between 2 and 180 characters.", 400);
  }
  const slug = typeof input.slug === "string" && input.slug.trim() ? slugifyText(input.slug) : slugifyText(name);
  if (!isValidSlug(slug)) {
    throw new AdminApiError(
      "INVALID_SLUG",
      "Product slug must contain lowercase letters, numbers, and hyphens only.",
      400
    );
  }
  const sku = typeof input.sku === "string" ? input.sku.trim().toUpperCase() : "";
  if (sku.length < 2 || sku.length > 64) {
    throw new AdminApiError("INVALID_INPUT", "SKU must be between 2 and 64 characters.", 400);
  }
  const categoryId = assertUuid(input.categoryId, "Category ID");
  const priceCents = Number(input.priceCents);
  if (!Number.isFinite(priceCents) || priceCents < 0) {
    throw new AdminApiError("INVALID_PRICE", "Price must be 0 or greater.", 400);
  }
  const compareAtPriceCents = input.compareAtPriceCents !== null && input.compareAtPriceCents !== void 0 ? Number(input.compareAtPriceCents) : null;
  if (compareAtPriceCents !== null) {
    if (!Number.isFinite(compareAtPriceCents) || compareAtPriceCents < priceCents) {
      throw new AdminApiError(
        "INVALID_COMPARE_PRICE",
        "Compare-at price must be greater than or equal to the selling price.",
        400
      );
    }
  }
  const stockQuantity = Number(input.stockQuantity ?? 0);
  if (!Number.isInteger(stockQuantity) || stockQuantity < 0) {
    throw new AdminApiError(
      "INVALID_STOCK",
      "Stock quantity must be a whole number of 0 or greater.",
      400
    );
  }
  const description = typeof input.description === "string" ? input.description.trim().slice(0, 1e4) : "";
  const images = normalizeImages(input.images, name);
  const { data: created, error: createErr } = await admin.from("products").insert({
    category_id: categoryId,
    name,
    slug,
    sku,
    description,
    price: centsToDecimal(priceCents),
    compare_at_price: compareAtPriceCents !== null ? centsToDecimal(compareAtPriceCents) : null,
    stock_quantity: stockQuantity,
    is_active: input.isActive !== false
  }).select("id").single();
  if (createErr || !created) {
    if (createErr?.code === "23505") {
      throw new AdminApiError(
        "DUPLICATE_PRODUCT",
        "A product with this slug or SKU already exists.",
        409
      );
    }
    throw new AdminApiError(
      "PRODUCT_CREATE_FAILED",
      createErr?.message || "Unable to create product.",
      400
    );
  }
  if (images.length > 0) {
    const { error: imgErr } = await admin.from("product_images").insert(
      images.map((img, idx) => ({
        product_id: created.id,
        image_url: img.url,
        alt_text: img.alt,
        display_order: idx
      }))
    );
    if (imgErr) {
      throw new AdminApiError("IMAGE_SAVE_FAILED", imgErr.message, 400);
    }
  }
  const all = await listAdminProducts();
  const match = all.find((p) => p.id === created.id);
  if (!match) {
    throw new AdminApiError("PRODUCT_LOAD_FAILED", "Product created but could not be reloaded.", 500);
  }
  return match;
}
async function updateAdminProduct(productId, input) {
  const admin = requireAdminSupabase();
  const validProductId = assertUuid(productId, "Product ID");
  const { data: existing, error: fetchErr } = await admin.from("products").select("id, name, price, compare_at_price").eq("id", validProductId).maybeSingle();
  if (fetchErr) {
    console.error("[updateAdminProduct:lookup]", fetchErr.message);
    throw new AdminApiError("PRODUCT_LOOKUP_FAILED", "Unable to load product.", 500);
  }
  if (!existing) {
    throw new AdminApiError("NOT_FOUND", "Product not found.", 404);
  }
  const patch = {};
  const nextName = input.name !== void 0 ? input.name.trim() : existing.name;
  if (input.name !== void 0) {
    if (nextName.length < 2 || nextName.length > 180) {
      throw new AdminApiError("INVALID_INPUT", "Product name must be between 2 and 180 characters.", 400);
    }
    patch.name = nextName;
  }
  if (input.slug !== void 0) {
    const slug = slugifyText(input.slug);
    if (!isValidSlug(slug)) {
      throw new AdminApiError(
        "INVALID_SLUG",
        "Product slug must contain lowercase letters, numbers, and hyphens only.",
        400
      );
    }
    patch.slug = slug;
  }
  if (input.sku !== void 0) {
    const sku = input.sku.trim().toUpperCase();
    if (sku.length < 2 || sku.length > 64) {
      throw new AdminApiError("INVALID_INPUT", "SKU must be between 2 and 64 characters.", 400);
    }
    patch.sku = sku;
  }
  if (input.categoryId !== void 0) {
    patch.category_id = assertUuid(input.categoryId, "Category ID");
  }
  if (input.description !== void 0) {
    patch.description = input.description.trim().slice(0, 1e4);
  }
  const effectivePriceCents = input.priceCents !== void 0 ? Number(input.priceCents) : toCents2(existing.price);
  if (input.priceCents !== void 0) {
    if (!Number.isFinite(effectivePriceCents) || effectivePriceCents < 0) {
      throw new AdminApiError("INVALID_PRICE", "Price must be 0 or greater.", 400);
    }
    patch.price = centsToDecimal(effectivePriceCents);
  }
  if (input.compareAtPriceCents !== void 0) {
    if (input.compareAtPriceCents === null) {
      patch.compare_at_price = null;
    } else {
      const cmp = Number(input.compareAtPriceCents);
      if (!Number.isFinite(cmp) || cmp < effectivePriceCents) {
        throw new AdminApiError(
          "INVALID_COMPARE_PRICE",
          "Compare-at price must be greater than or equal to the selling price.",
          400
        );
      }
      patch.compare_at_price = centsToDecimal(cmp);
    }
  }
  if (input.stockQuantity !== void 0) {
    const stock = Number(input.stockQuantity);
    if (!Number.isInteger(stock) || stock < 0) {
      throw new AdminApiError(
        "INVALID_STOCK",
        "Stock quantity cannot be negative and must be a whole number.",
        400
      );
    }
    patch.stock_quantity = stock;
  }
  if (input.isActive !== void 0) {
    patch.is_active = Boolean(input.isActive);
  }
  if (Object.keys(patch).length > 0) {
    const { error: updateErr } = await admin.from("products").update(patch).eq("id", validProductId);
    if (updateErr) {
      if (updateErr.code === "23505") {
        throw new AdminApiError(
          "DUPLICATE_PRODUCT",
          "Another product already uses this slug or SKU.",
          409
        );
      }
      throw new AdminApiError("PRODUCT_UPDATE_FAILED", "Unable to update product.", 400);
    }
  }
  if (input.images !== void 0) {
    const images = normalizeImages(input.images, nextName);
    const { error: delImgErr } = await admin.from("product_images").delete().eq("product_id", validProductId);
    if (delImgErr) {
      throw new AdminApiError("IMAGE_SYNC_FAILED", "Unable to sync product images.", 400);
    }
    if (images.length > 0) {
      const { error: insImgErr } = await admin.from("product_images").insert(
        images.map((img, idx) => ({
          product_id: validProductId,
          image_url: img.url,
          alt_text: img.alt,
          display_order: idx
        }))
      );
      if (insImgErr) {
        throw new AdminApiError("IMAGE_SAVE_FAILED", "Unable to save product images.", 400);
      }
    }
  }
  const all = await listAdminProducts();
  const updated = all.find((p) => p.id === validProductId);
  if (!updated) {
    throw new AdminApiError("NOT_FOUND", "Product not found after update.", 404);
  }
  return updated;
}
async function updateAdminInventory(productId, stockQuantity) {
  if (!Number.isInteger(stockQuantity) || stockQuantity < 0) {
    throw new AdminApiError(
      "INVALID_STOCK",
      "Inventory stock quantity must be a whole number of 0 or greater. Negative stock is not allowed.",
      400
    );
  }
  return updateAdminProduct(productId, { stockQuantity });
}
async function deleteAdminProduct(productId) {
  const admin = requireAdminSupabase();
  const validProductId = assertUuid(productId, "Product ID");
  const { count, error: orderCheckErr } = await admin.from("order_items").select("id", { count: "exact", head: true }).eq("product_id", validProductId);
  if (orderCheckErr) {
    console.error("[deleteAdminProduct:check]", orderCheckErr.message);
    throw new AdminApiError("PRODUCT_CHECK_FAILED", "Unable to verify product order history.", 500);
  }
  if ((count ?? 0) > 0) {
    throw new AdminApiError(
      "PRODUCT_HAS_ORDERS",
      `This product appears in ${count} historical order line item${count === 1 ? "" : "s"} and cannot be permanently deleted. Deactivate it instead to remove it from the storefront while preserving order records.`,
      409
    );
  }
  const { data, error } = await admin.from("products").delete().eq("id", validProductId).select("id").maybeSingle();
  if (error) {
    if (error.code === "23503") {
      throw new AdminApiError(
        "PRODUCT_HAS_ORDERS",
        "This product is referenced by existing orders and cannot be deleted. Deactivate it instead.",
        409
      );
    }
    throw new AdminApiError("PRODUCT_DELETE_FAILED", "Unable to delete product.", 400);
  }
  if (!data) {
    throw new AdminApiError("NOT_FOUND", "Product not found.", 404);
  }
}
function mapAdminOrder(row) {
  const items = (row.order_items ?? []).map((item) => ({
    id: item.id,
    productId: item.product_id,
    productSlug: "",
    name: item.product_name,
    variant: "Standard",
    unitPriceCents: toCents2(item.unit_price),
    quantity: item.quantity
  }));
  return {
    id: row.id,
    orderNumber: row.order_number,
    userId: row.user_id,
    placedAt: row.created_at,
    status: row.order_status,
    paymentStatus: row.payment_status,
    paymentMethod: row.payment_method === "cash_on_delivery" ? "cash_on_delivery" : "card_placeholder",
    customerName: row.shipping_name,
    customerEmail: row.email,
    customerPhone: row.phone,
    isGuest: row.user_id === null,
    shippingAddress: {
      line1: row.shipping_address,
      city: row.shipping_city,
      state: row.shipping_state,
      postalCode: row.shipping_postal_code,
      country: row.shipping_country || "United States"
    },
    subtotalCents: toCents2(row.subtotal),
    shippingCents: toCents2(row.delivery_fee),
    totalCents: toCents2(row.total_amount),
    items
  };
}
async function listAdminOrders() {
  const admin = requireAdminSupabase();
  const { data, error } = await admin.from("orders").select(
    "id, order_number, user_id, email, phone, shipping_name, shipping_address, shipping_city, shipping_state, shipping_postal_code, shipping_country, subtotal, delivery_fee, total_amount, payment_status, order_status, payment_method, created_at, order_items(id, product_id, product_name, quantity, unit_price, subtotal)"
  ).order("created_at", { ascending: false });
  if (error) {
    throw new AdminApiError("ORDER_LOAD_FAILED", error.message, 500);
  }
  return (data ?? []).map(mapAdminOrder);
}
async function updateAdminOrderStatus(orderId, orderStatus) {
  const admin = requireAdminSupabase();
  const validOrderId = assertUuid(orderId, "Order ID");
  if (!ALLOWED_ORDER_STATUSES.includes(orderStatus)) {
    throw new AdminApiError(
      "INVALID_ORDER_STATUS",
      `Order status must be one of: ${ALLOWED_ORDER_STATUSES.join(", ")}.`,
      400
    );
  }
  const { data, error } = await admin.from("orders").update({ order_status: orderStatus }).eq("id", validOrderId).select(
    "id, order_number, user_id, email, phone, shipping_name, shipping_address, shipping_city, shipping_state, shipping_postal_code, shipping_country, subtotal, delivery_fee, total_amount, payment_status, order_status, payment_method, created_at, order_items(id, product_id, product_name, quantity, unit_price, subtotal)"
  ).maybeSingle();
  if (error) {
    throw new AdminApiError("ORDER_UPDATE_FAILED", "Unable to update order status.", 400);
  }
  if (!data) {
    throw new AdminApiError("NOT_FOUND", "Order not found.", 404);
  }
  return mapAdminOrder(data);
}
async function listAdminCustomers() {
  const admin = requireAdminSupabase();
  const [{ data: profiles, error: profErr }, authUsersMap, { data: orders, error: ordErr }] = await Promise.all([
    admin.from("profiles").select("*").order("created_at", { ascending: false }),
    listSafeAuthUsersMap(),
    admin.from("orders").select("id, order_number, user_id, total_amount, order_status, payment_status, created_at").order("created_at", { ascending: false })
  ]);
  if (profErr) {
    throw new AdminApiError("CUSTOMER_LOAD_FAILED", profErr.message, 500);
  }
  if (ordErr) {
    throw new AdminApiError("ORDER_LOAD_FAILED", ordErr.message, 500);
  }
  const ordersByUser = /* @__PURE__ */ new Map();
  for (const ord of orders ?? []) {
    if (!ord.user_id) continue;
    const list = ordersByUser.get(ord.user_id) ?? [];
    list.push({
      id: ord.id,
      orderNumber: ord.order_number,
      totalCents: toCents2(ord.total_amount),
      status: ord.order_status,
      paymentStatus: ord.payment_status,
      placedAt: ord.created_at
    });
    ordersByUser.set(ord.user_id, list);
  }
  return (profiles ?? []).map((p) => {
    const authMeta = authUsersMap.get(p.id);
    const userOrders = ordersByUser.get(p.id) ?? [];
    const totalSpentCents = userOrders.filter((o) => o.status !== "cancelled" && o.paymentStatus !== "refunded").reduce((sum, o) => sum + o.totalCents, 0);
    const firstName = (p.first_name || "").trim();
    const lastName = (p.last_name || "").trim();
    const fullName = [firstName, lastName].filter(Boolean).join(" ") || authMeta?.email || "Registered User";
    return {
      id: p.id,
      firstName,
      lastName,
      fullName,
      email: authMeta?.email || "Email unavailable",
      phone: p.phone ?? null,
      role: p.role === "admin" ? "admin" : "customer",
      isActive: p.is_active ?? true,
      emailConfirmed: authMeta?.emailConfirmed ?? false,
      createdAt: p.created_at || authMeta?.createdAt || (/* @__PURE__ */ new Date()).toISOString(),
      lastSignInAt: authMeta?.lastSignInAt ?? null,
      orderCount: userOrders.length,
      totalSpentCents,
      recentOrders: userOrders.slice(0, 10)
    };
  });
}
async function updateAdminCustomerStatus(targetUserId, isActive, actingAdminId) {
  const admin = requireAdminSupabase();
  const validTargetUserId = assertUuid(targetUserId, "Customer ID");
  if (validTargetUserId === actingAdminId && !isActive) {
    throw new AdminApiError(
      "CANNOT_DISABLE_SELF",
      "You cannot deactivate your own active administrator account.",
      400
    );
  }
  const { data, error } = await admin.from("profiles").update({ is_active: Boolean(isActive) }).eq("id", validTargetUserId).select("id").maybeSingle();
  if (error) {
    if (isMissingColumnOrRelationError(error)) {
      throw new AdminApiError(
        "MIGRATION_REQUIRED",
        "Run migration 0005_admin_and_contact.sql in Supabase to enable customer account activation status.",
        400
      );
    }
    throw new AdminApiError("CUSTOMER_UPDATE_FAILED", "Unable to update customer status.", 400);
  }
  if (!data) {
    throw new AdminApiError("NOT_FOUND", "Customer profile not found.", 404);
  }
  const all = await listAdminCustomers();
  const updated = all.find((c) => c.id === validTargetUserId);
  if (!updated) {
    throw new AdminApiError("NOT_FOUND", "Customer profile not found.", 404);
  }
  return updated;
}
async function listAdminReviews() {
  const admin = requireAdminSupabase();
  const [{ data: reviews, error: revErr }, { data: products }, { data: profiles }, authUsersMap] = await Promise.all([
    admin.from("reviews").select("*").order("created_at", { ascending: false }),
    admin.from("products").select("id, name, slug"),
    admin.from("profiles").select("id, first_name, last_name"),
    listSafeAuthUsersMap()
  ]);
  if (revErr) {
    throw new AdminApiError("REVIEW_LOAD_FAILED", revErr.message, 500);
  }
  const productMap = /* @__PURE__ */ new Map();
  for (const p of products ?? []) {
    productMap.set(p.id, { name: p.name, slug: p.slug });
  }
  const profileMap = /* @__PURE__ */ new Map();
  for (const prof of profiles ?? []) {
    const label = [prof.first_name, prof.last_name].filter(Boolean).join(" ").trim();
    profileMap.set(prof.id, label || "Verified Customer");
  }
  return (reviews ?? []).map((r) => {
    const prod = productMap.get(r.product_id);
    const authMeta = authUsersMap.get(r.user_id);
    return {
      id: r.id,
      productId: r.product_id,
      productName: prod?.name || "Unknown Product",
      productSlug: prod?.slug || "",
      userId: r.user_id,
      reviewerName: profileMap.get(r.user_id) || "Verified Customer",
      reviewerEmail: authMeta?.email || null,
      orderId: r.order_id,
      verifiedPurchase: Boolean(r.order_id),
      rating: r.rating,
      comment: r.comment,
      isHidden: r.is_hidden ?? false,
      moderatedAt: r.moderated_at ?? null,
      createdAt: r.created_at,
      updatedAt: r.updated_at
    };
  });
}
async function updateAdminReviewVisibility(reviewId, isHidden) {
  const admin = requireAdminSupabase();
  const validReviewId = assertUuid(reviewId, "Review ID");
  const { data, error } = await admin.from("reviews").update({
    is_hidden: Boolean(isHidden),
    moderated_at: isHidden ? (/* @__PURE__ */ new Date()).toISOString() : null
  }).eq("id", validReviewId).select("id").maybeSingle();
  if (error) {
    if (isMissingColumnOrRelationError(error)) {
      throw new AdminApiError(
        "MIGRATION_REQUIRED",
        "Run migration 0005_admin_and_contact.sql in Supabase to enable review hiding/moderation.",
        400
      );
    }
    throw new AdminApiError("REVIEW_UPDATE_FAILED", "Unable to moderate review.", 400);
  }
  if (!data) {
    throw new AdminApiError("NOT_FOUND", "Review not found.", 404);
  }
  const all = await listAdminReviews();
  const updated = all.find((r) => r.id === validReviewId);
  if (!updated) {
    throw new AdminApiError("NOT_FOUND", "Review not found.", 404);
  }
  return updated;
}
async function deleteAdminReview(reviewId) {
  const admin = requireAdminSupabase();
  const validReviewId = assertUuid(reviewId, "Review ID");
  const { data, error } = await admin.from("reviews").delete().eq("id", validReviewId).select("id").maybeSingle();
  if (error) {
    throw new AdminApiError("REVIEW_DELETE_FAILED", "Unable to delete review.", 400);
  }
  if (!data) {
    throw new AdminApiError("NOT_FOUND", "Review not found.", 404);
  }
}
var fallbackContactMessages = [];
async function submitPublicContactMessage(input) {
  const name = typeof input.name === "string" ? input.name.trim() : "";
  const email = typeof input.email === "string" ? input.email.trim().toLowerCase() : "";
  const subject = typeof input.subject === "string" ? input.subject.trim() : "";
  const message = typeof input.message === "string" ? input.message.trim() : "";
  if (name.length < 2 || name.length > 120) {
    throw new AdminApiError("INVALID_INPUT", "Please enter your name (2 to 120 characters).", 400);
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new AdminApiError("INVALID_INPUT", "Please enter a valid email address.", 400);
  }
  if (subject.length < 2 || subject.length > 180) {
    throw new AdminApiError("INVALID_INPUT", "Subject must be between 2 and 180 characters.", 400);
  }
  if (message.length < 10 || message.length > 4e3) {
    throw new AdminApiError(
      "INVALID_INPUT",
      "Message must be between 10 and 4000 characters.",
      400
    );
  }
  const admin = getSupabaseAdminClient();
  if (admin) {
    const { data, error } = await admin.from("contact_messages").insert({
      user_id: input.userId ?? null,
      name,
      email,
      subject,
      message,
      status: "new"
    }).select("id, created_at").single();
    if (!error && data) {
      return {
        id: data.id,
        storage: "supabase",
        createdAt: data.created_at
      };
    }
    if (error && !isMissingColumnOrRelationError(error)) {
      throw new AdminApiError("CONTACT_SAVE_FAILED", "Unable to save contact message.", 400);
    }
  }
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const record = {
    id: crypto5.randomUUID(),
    userId: input.userId ?? null,
    name,
    email,
    subject,
    message,
    status: "new",
    createdAt: now,
    updatedAt: now
  };
  fallbackContactMessages.unshift(record);
  if (fallbackContactMessages.length > 500) {
    fallbackContactMessages.length = 500;
  }
  return { id: record.id, storage: "memory", createdAt: now };
}
async function listAdminContactMessages() {
  const admin = requireAdminSupabase();
  const { data, error } = await admin.from("contact_messages").select("*").order("created_at", { ascending: false });
  if (error) {
    if (isMissingColumnOrRelationError(error)) {
      return {
        messages: [...fallbackContactMessages],
        migrationPending: true
      };
    }
    throw new AdminApiError("MESSAGES_LOAD_FAILED", error.message, 500);
  }
  const mapped = (data ?? []).map((row) => ({
    id: row.id,
    userId: row.user_id,
    name: row.name,
    email: row.email,
    subject: row.subject,
    message: row.message,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }));
  return {
    messages: [...mapped, ...fallbackContactMessages],
    migrationPending: false
  };
}
async function updateAdminContactMessageStatus(messageId, status) {
  const validMessageId = assertUuid(messageId, "Message ID");
  if (!ALLOWED_MESSAGE_STATUSES.includes(status)) {
    throw new AdminApiError(
      "INVALID_STATUS",
      `Message status must be one of: ${ALLOWED_MESSAGE_STATUSES.join(", ")}.`,
      400
    );
  }
  const memIndex = fallbackContactMessages.findIndex((m) => m.id === validMessageId);
  if (memIndex !== -1) {
    fallbackContactMessages[memIndex] = {
      ...fallbackContactMessages[memIndex],
      status,
      updatedAt: (/* @__PURE__ */ new Date()).toISOString()
    };
    return fallbackContactMessages[memIndex];
  }
  const admin = requireAdminSupabase();
  const { data, error } = await admin.from("contact_messages").update({ status }).eq("id", validMessageId).select("*").maybeSingle();
  if (error) {
    throw new AdminApiError("MESSAGE_UPDATE_FAILED", "Unable to update contact message.", 400);
  }
  if (!data) {
    throw new AdminApiError("NOT_FOUND", "Contact message not found.", 404);
  }
  return {
    id: data.id,
    userId: data.user_id,
    name: data.name,
    email: data.email,
    subject: data.subject,
    message: data.message,
    status: data.status,
    createdAt: data.created_at,
    updatedAt: data.updated_at
  };
}
async function getAdminOverviewData() {
  const [products, categories, orders, customers, reviews, messagesRes] = await Promise.all([
    listAdminProducts(),
    listAdminCategories(),
    listAdminOrders(),
    listAdminCustomers(),
    listAdminReviews(),
    listAdminContactMessages()
  ]);
  const activeProducts = products.filter((p) => p.isActive).length;
  const lowStockProducts = products.filter((p) => p.stockQuantity > 0 && p.stockQuantity <= 5);
  const outOfStockProducts = products.filter((p) => p.stockQuantity === 0);
  const inStockCount = products.filter((p) => p.stockQuantity > 5).length;
  const totalSalesCents = orders.filter((o) => o.status !== "cancelled" && o.paymentStatus !== "failed" && o.paymentStatus !== "refunded").reduce((sum, o) => sum + o.totalCents, 0);
  const pendingOrders = orders.filter(
    (o) => o.status === "pending" || o.status === "confirmed" || o.status === "processing"
  ).length;
  const completedOrders = orders.filter((o) => o.status === "delivered").length;
  const statusOrder = [
    "pending",
    "confirmed",
    "processing",
    "shipped",
    "delivered",
    "cancelled"
  ];
  const statusCounts = new Map(statusOrder.map((s) => [s, 0]));
  for (const o of orders) {
    statusCounts.set(o.status, (statusCounts.get(o.status) ?? 0) + 1);
  }
  const today = /* @__PURE__ */ new Date();
  const dayBuckets = [];
  const dayMap = /* @__PURE__ */ new Map();
  for (let i = 6; i >= 0; i -= 1) {
    const d = new Date(today);
    d.setUTCDate(today.getUTCDate() - i);
    const isoDate = d.toISOString().slice(0, 10);
    const label = d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
    dayBuckets.push({ date: isoDate, label, salesCents: 0, orderCount: 0 });
    dayMap.set(isoDate, { salesCents: 0, orderCount: 0 });
  }
  for (const o of orders) {
    if (o.status === "cancelled" || o.paymentStatus === "failed" || o.paymentStatus === "refunded") {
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
      stockTotal
    };
  });
  const customerAccounts = customers.filter((c) => c.role === "customer");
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
      unreadMessages: messagesRes.messages.filter((m) => m.status === "new").length
    },
    ordersByStatus: statusOrder.map((status) => ({
      status,
      count: statusCounts.get(status) ?? 0
    })),
    salesByDay: dayBuckets,
    inventoryBreakdown: {
      inStock: inStockCount,
      lowStock: lowStockProducts.length,
      outOfStock: outOfStockProducts.length
    },
    categoryBreakdown,
    lowStockProducts: [...outOfStockProducts, ...lowStockProducts].slice(0, 8),
    recentOrders: orders.slice(0, 6),
    recentCustomers
  };
}

// server/app.ts
var VALID_HOST_REGEX = /^[a-zA-Z0-9.-]+(?::\d{1,5})?$/;
function resolveAppOrigin(req) {
  const configuredAppUrl = process.env.APP_URL?.trim();
  if (configuredAppUrl) {
    try {
      const parsed = new URL(configuredAppUrl);
      if (parsed.protocol === "http:" || parsed.protocol === "https:") {
        return parsed.origin;
      }
    } catch {
    }
  }
  const protoHeader = req.headers["x-forwarded-proto"];
  const rawProto = Array.isArray(protoHeader) ? protoHeader[0] : protoHeader?.split(",")[0]?.trim() || req.protocol || "http";
  const proto = rawProto === "https" ? "https" : "http";
  const hostHeader = req.headers["x-forwarded-host"] || req.headers.host;
  const rawHost = (Array.isArray(hostHeader) ? hostHeader[0] : hostHeader || "").split(",")[0].trim();
  if (rawHost && VALID_HOST_REGEX.test(rawHost) && !rawHost.includes("..")) {
    return `${proto}://${rawHost}`;
  }
  const vercelUrl = process.env.VERCEL_URL?.trim();
  if (vercelUrl && VALID_HOST_REGEX.test(vercelUrl)) {
    return `https://${vercelUrl}`;
  }
  return "http://localhost:3000";
}
var MAX_RATE_LIMIT_BUCKETS = 5e3;
function createRateLimiter(options) {
  const buckets = /* @__PURE__ */ new Map();
  return (req, res, next) => {
    const now = Date.now();
    const ip = (req.ip || req.socket.remoteAddress || "unknown").slice(0, 128);
    const key = `${options.name}:${ip}`;
    if (buckets.size > MAX_RATE_LIMIT_BUCKETS) {
      for (const [k, b] of buckets.entries()) {
        if (b.resetAt <= now) {
          buckets.delete(k);
        }
      }
      if (buckets.size > MAX_RATE_LIMIT_BUCKETS) {
        buckets.clear();
      }
    }
    const current = buckets.get(key);
    if (!current || current.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + options.windowMs });
      next();
      return;
    }
    if (current.count >= options.maxRequests) {
      const retryAfterSec = Math.max(1, Math.ceil((current.resetAt - now) / 1e3));
      res.setHeader("Retry-After", String(retryAfterSec));
      res.status(429).json({
        error: "Too many requests. Please wait a moment and try again.",
        code: "RATE_LIMITED"
      });
      return;
    }
    current.count += 1;
    next();
  };
}
function handleApiError(res, err, fallbackMessage) {
  if (err instanceof AdminApiError) {
    if (err.httpStatus >= 500) {
      console.error(`[AdminApiError:${err.code}]`, err.message);
      res.status(err.httpStatus).json({
        error: fallbackMessage,
        code: err.code
      });
      return;
    }
    res.status(err.httpStatus).json({
      error: err.message,
      code: err.code
    });
    return;
  }
  if (err instanceof PaymentVerificationError) {
    if (err.httpStatus >= 500) {
      console.error(`[PaymentVerificationError:${err.code}]`, err.message);
      res.status(err.httpStatus).json({
        error: fallbackMessage,
        code: err.code
      });
      return;
    }
    res.status(err.httpStatus).json({
      error: err.message,
      code: err.code
    });
    return;
  }
  const rawMessage = err instanceof Error ? err.message : "";
  if (rawMessage.startsWith("INVALID_REFERENCE:")) {
    res.status(404).json({
      error: rawMessage.replace("INVALID_REFERENCE:", "").trim(),
      code: "INVALID_REFERENCE"
    });
    return;
  }
  if (rawMessage.startsWith("EMPTY_CART:") || rawMessage.startsWith("INVALID_INPUT:") || rawMessage.startsWith("INVALID_QUANTITY:") || rawMessage.startsWith("UNAVAILABLE_PRODUCT:") || rawMessage.startsWith("OUT_OF_STOCK:") || rawMessage.startsWith("INSUFFICIENT_STOCK:")) {
    res.status(400).json({ error: rawMessage, code: "ORDER_VALIDATION_ERROR" });
    return;
  }
  console.error("[UnhandledApiError]", err);
  res.status(500).json({ error: fallbackMessage, code: "INTERNAL_ERROR" });
}
function createApiApp() {
  const app2 = express();
  app2.disable("x-powered-by");
  app2.set("trust proxy", 1);
  const contactLimiter = createRateLimiter({ name: "contact", windowMs: 6e4, maxRequests: 5 });
  const paymentMutationLimiter = createRateLimiter({
    name: "payment-mutation",
    windowMs: 6e4,
    maxRequests: 30
  });
  const orderReadLimiter = createRateLimiter({
    name: "order-read",
    windowMs: 6e4,
    maxRequests: 60
  });
  const adminLimiter = createRateLimiter({ name: "admin", windowMs: 6e4, maxRequests: 120 });
  const webhookLimiter = createRateLimiter({
    name: "webhook",
    windowMs: 6e4,
    maxRequests: 120
  });
  app2.use((req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    if (req.path.startsWith("/api/admin") || req.path.startsWith("/api/orders") || req.path.startsWith("/api/payments")) {
      res.setHeader("Cache-Control", "no-store");
    }
    next();
  });
  app2.post(
    "/api/payments/webhook/paystack",
    webhookLimiter,
    express.raw({ type: "application/json", limit: "256kb" }),
    async (req, res) => {
      try {
        const paystackProvider = getProviderByName("paystack");
        if (!paystackProvider.verifyWebhook) {
          res.status(501).json({ error: "Paystack webhook verification not supported." });
          return;
        }
        const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from(req.body || "");
        const outcome = await paystackProvider.verifyWebhook(
          rawBody,
          req.header("x-paystack-signature")
        );
        if (!outcome) {
          res.status(200).json({ received: true, ignored: true });
          return;
        }
        const [order, tx] = await Promise.all([
          fetchOrderInternal(outcome.orderId),
          findPaymentTransactionByReference(outcome.reference)
        ]);
        if (!order || !tx) {
          res.status(404).json({ error: "Referenced order or transaction not found." });
          return;
        }
        const applied = await finalizeVerifiedPayment({
          order,
          transaction: tx,
          outcome
        });
        res.status(200).json({
          received: true,
          alreadyProcessed: applied.alreadyProcessed,
          paymentStatus: applied.order.paymentStatus,
          orderStatus: applied.order.status
        });
      } catch (err) {
        console.error("[PaystackWebhookError]", err);
        res.status(400).json({ error: "Invalid Paystack webhook request." });
      }
    }
  );
  app2.use(express.json({ limit: "1mb" }));
  app2.get("/api/payments/config", (_req, res) => {
    res.json(getPaymentPublicConfig());
  });
  app2.get("/api/catalog/stock", (_req, res) => {
    res.json({
      stockByProductId: getFallbackCatalogStockSnapshot()
    });
  });
  app2.post("/api/orders", paymentMutationLimiter, async (req, res) => {
    try {
      if (isSupabaseServerConfigured()) {
        res.status(400).json({
          error: "Orders must be created via Supabase RPC when Supabase is configured."
        });
        return;
      }
      const caller = await extractCallerIdentity(req.headers);
      const { items, customer, idempotencyKey } = req.body ?? {};
      const result = createFallbackOrder({
        items,
        customer,
        userId: caller.userId,
        idempotencyKey: typeof idempotencyKey === "string" ? idempotencyKey : ""
      });
      res.status(201).json(result);
    } catch (err) {
      handleApiError(res, err, "Failed to create order.");
    }
  });
  app2.get("/api/orders", orderReadLimiter, async (req, res) => {
    try {
      if (isSupabaseServerConfigured()) {
        res.status(400).json({
          error: "Use Supabase client queries when Supabase is configured."
        });
        return;
      }
      const caller = await extractCallerIdentity(req.headers);
      if (!caller.userId) {
        res.json({ orders: [] });
        return;
      }
      res.json({ orders: listFallbackOrdersForUser(caller.userId) });
    } catch (err) {
      handleApiError(res, err, "Failed to list orders.");
    }
  });
  app2.get("/api/orders/:orderId", orderReadLimiter, async (req, res) => {
    try {
      const caller = await extractCallerIdentity(req.headers);
      const order = await fetchAuthorizedOrder(req.params.orderId, caller);
      res.json({ order });
    } catch (err) {
      handleApiError(res, err, "Unable to load order details.");
    }
  });
  app2.post("/api/payments/initialize", paymentMutationLimiter, async (req, res) => {
    try {
      const caller = await extractCallerIdentity(req.headers);
      const orderId = typeof req.body?.orderId === "string" ? req.body.orderId.trim() : "";
      const attemptKeyRaw = typeof req.body?.attemptKey === "string" ? req.body.attemptKey.trim() : "";
      if (!orderId) {
        throw new PaymentVerificationError("INVALID_INPUT", "Order identifier is required.", 400);
      }
      const order = await fetchAuthorizedOrder(orderId, caller);
      if (order.paymentStatus === "paid") {
        throw new PaymentVerificationError(
          "ALREADY_PAID",
          "This order has already been paid.",
          409
        );
      }
      if (order.status === "cancelled") {
        throw new PaymentVerificationError(
          "ORDER_CANCELLED",
          "Cancelled orders cannot be paid.",
          400
        );
      }
      const sanitizedAttempt = attemptKeyRaw.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64);
      const idempotencyKey = `pay_${order.id}_${sanitizedAttempt || "initial"}`;
      const existingTx = await findPaymentTransactionByIdempotencyKey(idempotencyKey);
      const provider = getActivePaymentProvider();
      const appOrigin = resolveAppOrigin(req);
      if (existingTx && existingTx.status === "pending" && existingTx.provider === provider.name) {
        if (provider.name === "paystack" && existingTx.providerSessionId) {
          res.json({
            provider: "paystack",
            mode: provider.mode,
            reference: existingTx.reference,
            providerSessionId: existingTx.providerSessionId,
            checkoutUrl: `https://checkout.paystack.com/${encodeURIComponent(existingTx.providerSessionId)}`
          });
          return;
        }
        const reinit = await provider.initializePayment({
          order,
          reference: existingTx.reference,
          idempotencyKey: existingTx.idempotencyKey,
          currency: existingTx.currency,
          appOrigin
        });
        res.json({
          provider: reinit.provider,
          mode: provider.mode,
          reference: reinit.reference,
          providerSessionId: reinit.providerSessionId,
          checkoutUrl: reinit.checkoutUrl
        });
        return;
      }
      const reference = `payref_${crypto6.randomBytes(12).toString("hex")}`;
      const currency = getActivePaymentCurrency();
      const initResult = await provider.initializePayment({
        order,
        reference,
        idempotencyKey,
        currency,
        appOrigin
      });
      await saveNewPaymentTransaction({
        orderId: order.id,
        provider: initResult.provider,
        reference: initResult.reference,
        idempotencyKey,
        expectedAmountCents: order.totalCents,
        currency,
        providerSessionId: initResult.providerSessionId
      });
      res.json({
        provider: initResult.provider,
        mode: provider.mode,
        reference: initResult.reference,
        providerSessionId: initResult.providerSessionId,
        checkoutUrl: initResult.checkoutUrl
      });
    } catch (err) {
      handleApiError(res, err, "Failed to initialize payment session.");
    }
  });
  app2.post("/api/payments/verify", paymentMutationLimiter, async (req, res) => {
    try {
      const caller = await extractCallerIdentity(req.headers);
      const orderId = typeof req.body?.orderId === "string" ? req.body.orderId.trim() : "";
      const reference = typeof req.body?.reference === "string" ? req.body.reference.trim() : "";
      const sessionId = typeof req.body?.sessionId === "string" ? req.body.sessionId.trim() : "";
      const cancelledHint = Boolean(req.body?.cancelled);
      if (!orderId || !reference) {
        throw new PaymentVerificationError(
          "INVALID_INPUT",
          "Both orderId and transaction reference are required for verification.",
          400
        );
      }
      const order = await fetchAuthorizedOrder(orderId, caller);
      const transaction = await findPaymentTransactionByReference(reference);
      if (!transaction || transaction.orderId !== order.id) {
        throw new PaymentVerificationError(
          "INVALID_REFERENCE",
          "Payment transaction reference was not found for this order.",
          404
        );
      }
      const provider = getProviderByName(transaction.provider);
      const outcome = await provider.verifyTransaction({
        orderId: order.id,
        reference: transaction.reference,
        providerSessionId: sessionId || transaction.providerSessionId
      });
      if (cancelledHint && outcome.status === "pending") {
        outcome.status = "cancelled";
        outcome.failureReason = outcome.failureReason || "Customer cancelled payment before completion.";
      }
      const result = await finalizeVerifiedPayment({
        order,
        transaction,
        outcome
      });
      res.json({
        alreadyProcessed: result.alreadyProcessed,
        order: result.order,
        transaction: {
          reference: result.transaction.reference,
          provider: result.transaction.provider,
          status: result.transaction.status,
          failureReason: result.transaction.failureReason ?? null,
          verifiedAt: result.transaction.verifiedAt ?? null
        }
      });
    } catch (err) {
      handleApiError(res, err, "Unable to verify payment status.");
    }
  });
  app2.get("/api/payments/sandbox/session", orderReadLimiter, async (req, res) => {
    try {
      const cfg = getPaymentPublicConfig();
      if (cfg.provider !== "sandbox" || cfg.mode === "live") {
        throw new PaymentVerificationError(
          "SANDBOX_DISABLED",
          "Sandbox payment endpoints are disabled while Paystack is active.",
          403
        );
      }
      const caller = await extractCallerIdentity(req.headers);
      const orderId = typeof req.query.orderId === "string" ? req.query.orderId.trim() : "";
      const reference = typeof req.query.reference === "string" ? req.query.reference.trim() : "";
      if (!orderId || !reference) {
        throw new PaymentVerificationError(
          "INVALID_INPUT",
          "Missing orderId or payment reference.",
          400
        );
      }
      const order = await fetchAuthorizedOrder(orderId, caller);
      const session = sandboxProviderInstance.getPublicSession(reference, order.id);
      if (!session) {
        throw new PaymentVerificationError(
          "INVALID_REFERENCE",
          "Sandbox payment session was not found or has expired.",
          404
        );
      }
      res.json({
        session,
        order: {
          id: order.id,
          orderNumber: order.orderNumber,
          totalCents: order.totalCents,
          paymentStatus: order.paymentStatus,
          status: order.status
        }
      });
    } catch (err) {
      handleApiError(res, err, "Unable to load sandbox payment session.");
    }
  });
  app2.post("/api/payments/sandbox/complete", paymentMutationLimiter, async (req, res) => {
    try {
      const cfg = getPaymentPublicConfig();
      if (cfg.provider !== "sandbox" || cfg.mode === "live") {
        throw new PaymentVerificationError(
          "SANDBOX_DISABLED",
          "Sandbox payment endpoints are disabled while Paystack is active.",
          403
        );
      }
      const caller = await extractCallerIdentity(req.headers);
      const orderId = typeof req.body?.orderId === "string" ? req.body.orderId.trim() : "";
      const reference = typeof req.body?.reference === "string" ? req.body.reference.trim() : "";
      const outcome = req.body?.outcome;
      const failureReason = typeof req.body?.failureReason === "string" ? req.body.failureReason.trim() : void 0;
      if (!orderId || !reference || outcome !== "paid" && outcome !== "failed" && outcome !== "cancelled") {
        throw new PaymentVerificationError(
          "INVALID_INPUT",
          "Valid orderId, reference, and outcome (paid, failed, or cancelled) are required.",
          400
        );
      }
      const order = await fetchAuthorizedOrder(orderId, caller);
      const session = sandboxProviderInstance.completeSession({
        reference,
        orderId: order.id,
        outcome,
        failureReason
      });
      const callbackParams = new URLSearchParams({
        orderId: order.id,
        reference: session.reference
      });
      if (outcome === "cancelled") {
        callbackParams.set("cancelled", "1");
      }
      res.json({
        status: session.status,
        redirectUrl: `/checkout/payment-callback?${callbackParams.toString()}`
      });
    } catch (err) {
      handleApiError(res, err, "Failed to process sandbox payment action.");
    }
  });
  app2.post("/api/contact", contactLimiter, async (req, res) => {
    try {
      const caller = await extractCallerIdentity(req.headers);
      const result = await submitPublicContactMessage({
        name: req.body?.name,
        email: req.body?.email,
        subject: req.body?.subject,
        message: req.body?.message,
        userId: caller.userId
      });
      res.status(201).json(result);
    } catch (err) {
      handleApiError(res, err, "Unable to send your message right now.");
    }
  });
  app2.use("/api/admin", adminLimiter);
  app2.get("/api/admin/overview", async (req, res) => {
    try {
      await requireAdminCaller(req.headers);
      const overview = await getAdminOverviewData();
      res.json(overview);
    } catch (err) {
      handleApiError(res, err, "Unable to load admin overview.");
    }
  });
  app2.get("/api/admin/products", async (req, res) => {
    try {
      await requireAdminCaller(req.headers);
      const products = await listAdminProducts();
      res.json({ products });
    } catch (err) {
      handleApiError(res, err, "Unable to load products.");
    }
  });
  app2.post("/api/admin/products", async (req, res) => {
    try {
      await requireAdminCaller(req.headers);
      const product = await createAdminProduct(req.body ?? {});
      res.status(201).json({ product });
    } catch (err) {
      handleApiError(res, err, "Unable to create product.");
    }
  });
  app2.patch("/api/admin/products/:productId", async (req, res) => {
    try {
      await requireAdminCaller(req.headers);
      const product = await updateAdminProduct(req.params.productId, req.body ?? {});
      res.json({ product });
    } catch (err) {
      handleApiError(res, err, "Unable to update product.");
    }
  });
  app2.delete("/api/admin/products/:productId", async (req, res) => {
    try {
      await requireAdminCaller(req.headers);
      await deleteAdminProduct(req.params.productId);
      res.json({ deleted: true });
    } catch (err) {
      handleApiError(res, err, "Unable to delete product.");
    }
  });
  app2.patch("/api/admin/inventory/:productId", async (req, res) => {
    try {
      await requireAdminCaller(req.headers);
      const stockQuantity = Number(req.body?.stockQuantity);
      const product = await updateAdminInventory(req.params.productId, stockQuantity);
      res.json({ product });
    } catch (err) {
      handleApiError(res, err, "Unable to update inventory.");
    }
  });
  app2.get("/api/admin/categories", async (req, res) => {
    try {
      await requireAdminCaller(req.headers);
      const categories = await listAdminCategories();
      res.json({ categories });
    } catch (err) {
      handleApiError(res, err, "Unable to load categories.");
    }
  });
  app2.post("/api/admin/categories", async (req, res) => {
    try {
      await requireAdminCaller(req.headers);
      const category = await createAdminCategory(req.body ?? {});
      res.status(201).json({ category });
    } catch (err) {
      handleApiError(res, err, "Unable to create category.");
    }
  });
  app2.patch("/api/admin/categories/:categoryId", async (req, res) => {
    try {
      await requireAdminCaller(req.headers);
      const category = await updateAdminCategory(req.params.categoryId, req.body ?? {});
      res.json({ category });
    } catch (err) {
      handleApiError(res, err, "Unable to update category.");
    }
  });
  app2.delete("/api/admin/categories/:categoryId", async (req, res) => {
    try {
      await requireAdminCaller(req.headers);
      await deleteAdminCategory(req.params.categoryId);
      res.json({ deleted: true });
    } catch (err) {
      handleApiError(res, err, "Unable to delete category.");
    }
  });
  app2.get("/api/admin/orders", async (req, res) => {
    try {
      await requireAdminCaller(req.headers);
      const orders = await listAdminOrders();
      res.json({ orders });
    } catch (err) {
      handleApiError(res, err, "Unable to load orders.");
    }
  });
  app2.patch("/api/admin/orders/:orderId/status", async (req, res) => {
    try {
      await requireAdminCaller(req.headers);
      const orderStatus = typeof req.body?.orderStatus === "string" ? req.body.orderStatus.trim() : "";
      const order = await updateAdminOrderStatus(req.params.orderId, orderStatus);
      res.json({ order });
    } catch (err) {
      handleApiError(res, err, "Unable to update order status.");
    }
  });
  app2.get("/api/admin/customers", async (req, res) => {
    try {
      await requireAdminCaller(req.headers);
      const customers = await listAdminCustomers();
      res.json({ customers });
    } catch (err) {
      handleApiError(res, err, "Unable to load customers.");
    }
  });
  app2.patch("/api/admin/customers/:customerId/status", async (req, res) => {
    try {
      const adminCaller = await requireAdminCaller(req.headers);
      const isActive = Boolean(req.body?.isActive);
      const customer = await updateAdminCustomerStatus(
        req.params.customerId,
        isActive,
        adminCaller.userId
      );
      res.json({ customer });
    } catch (err) {
      handleApiError(res, err, "Unable to update customer status.");
    }
  });
  app2.get("/api/admin/reviews", async (req, res) => {
    try {
      await requireAdminCaller(req.headers);
      const reviews = await listAdminReviews();
      res.json({ reviews });
    } catch (err) {
      handleApiError(res, err, "Unable to load reviews.");
    }
  });
  app2.patch("/api/admin/reviews/:reviewId", async (req, res) => {
    try {
      await requireAdminCaller(req.headers);
      const isHidden = Boolean(req.body?.isHidden);
      const review = await updateAdminReviewVisibility(req.params.reviewId, isHidden);
      res.json({ review });
    } catch (err) {
      handleApiError(res, err, "Unable to moderate review.");
    }
  });
  app2.delete("/api/admin/reviews/:reviewId", async (req, res) => {
    try {
      await requireAdminCaller(req.headers);
      await deleteAdminReview(req.params.reviewId);
      res.json({ deleted: true });
    } catch (err) {
      handleApiError(res, err, "Unable to delete review.");
    }
  });
  app2.get("/api/admin/messages", async (req, res) => {
    try {
      await requireAdminCaller(req.headers);
      const result = await listAdminContactMessages();
      res.json(result);
    } catch (err) {
      handleApiError(res, err, "Unable to load contact messages.");
    }
  });
  app2.patch("/api/admin/messages/:messageId", async (req, res) => {
    try {
      await requireAdminCaller(req.headers);
      const status = typeof req.body?.status === "string" ? req.body.status.trim() : "";
      const message = await updateAdminContactMessageStatus(req.params.messageId, status);
      res.json({ message });
    } catch (err) {
      handleApiError(res, err, "Unable to update contact message.");
    }
  });
  app2.get("/api/health", (_req, res) => {
    res.json({
      ok: true,
      supabaseConfigured: isSupabaseServerConfigured()
    });
  });
  app2.use("/api", (_req, res) => {
    res.status(404).json({
      error: "API route not found.",
      code: "ROUTE_NOT_FOUND"
    });
  });
  return app2;
}

// server/vercelHandler.ts
var config = {
  api: {
    bodyParser: false
  }
};
var app = createApiApp();
function handler(req, res) {
  const rawUrl = req.url || "/";
  const parsed = new URL(rawUrl, "http://localhost");
  const vercelPath = parsed.searchParams.get("__vercel_path");
  if (vercelPath !== null) {
    parsed.searchParams.delete("__vercel_path");
    const cleanSubPath = vercelPath.replace(/^\/+/, "");
    const remainingQuery = parsed.searchParams.toString();
    req.url = `/api/${cleanSubPath}${remainingQuery ? `?${remainingQuery}` : ""}`;
  } else if (!rawUrl.startsWith("/api/")) {
    req.url = rawUrl.startsWith("/") ? `/api${rawUrl}` : `/api/${rawUrl}`;
  }
  return app(req, res);
}
export {
  config,
  handler as default
};
