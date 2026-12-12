import crypto from 'node:crypto';
import express, { type Express, type Request, type Response } from 'express';
import {
  createFallbackOrder,
  extractCallerIdentity,
  fetchAuthorizedOrder,
  fetchOrderInternal,
  finalizeVerifiedPayment,
  findPaymentTransactionByIdempotencyKey,
  findPaymentTransactionByReference,
  getFallbackCatalogStockSnapshot,
  isSupabaseServerConfigured,
  listFallbackOrdersForUser,
  saveNewPaymentTransaction,
} from './payments/orderPaymentStore';
import {
  getActivePaymentCurrency,
  getActivePaymentProvider,
  getPaymentPublicConfig,
  getProviderByName,
} from './payments/providerRegistry';
import { sandboxProviderInstance } from './payments/sandboxProvider';
import { PaymentVerificationError } from './payments/verificationCore';
import {
  AdminApiError,
  createAdminCategory,
  createAdminProduct,
  deleteAdminCategory,
  deleteAdminProduct,
  deleteAdminReview,
  getAdminOverviewData,
  listAdminCategories,
  listAdminContactMessages,
  listAdminCustomers,
  listAdminOrders,
  listAdminProducts,
  listAdminReviews,
  requireAdminCaller,
  submitPublicContactMessage,
  updateAdminCategory,
  updateAdminContactMessageStatus,
  updateAdminCustomerStatus,
  updateAdminInventory,
  updateAdminOrderStatus,
  updateAdminProduct,
  updateAdminReviewVisibility,
} from './admin/adminService';

const VALID_HOST_REGEX = /^[a-zA-Z0-9.-]+(?::\d{1,5})?$/;

function resolveAppOrigin(req: Request): string {
  const configuredAppUrl = process.env.APP_URL?.trim();
  if (configuredAppUrl) {
    try {
      const parsed = new URL(configuredAppUrl);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return parsed.origin;
      }
    } catch {
      // Fall through to validated request headers
    }
  }

  const protoHeader = req.headers['x-forwarded-proto'];
  const rawProto = Array.isArray(protoHeader)
    ? protoHeader[0]
    : protoHeader?.split(',')[0]?.trim() || req.protocol || 'http';
  const proto = rawProto === 'https' ? 'https' : 'http';

  const hostHeader = req.headers['x-forwarded-host'] || req.headers.host;
  const rawHost = (Array.isArray(hostHeader) ? hostHeader[0] : hostHeader || '')
    .split(',')[0]
    .trim();

  if (rawHost && VALID_HOST_REGEX.test(rawHost) && !rawHost.includes('..')) {
    return `${proto}://${rawHost}`;
  }

  const vercelUrl = process.env.VERCEL_URL?.trim();
  if (vercelUrl && VALID_HOST_REGEX.test(vercelUrl)) {
    return `https://${vercelUrl}`;
  }

  return 'http://localhost:3000';
}

interface RateLimitBucket {
  count: number;
  resetAt: number;
}

const MAX_RATE_LIMIT_BUCKETS = 5000;

function createRateLimiter(options: {
  name: string;
  windowMs: number;
  maxRequests: number;
}) {
  const buckets = new Map<string, RateLimitBucket>();

  return (req: Request, res: Response, next: () => void) => {
    const now = Date.now();
    const ip = (req.ip || req.socket.remoteAddress || 'unknown').slice(0, 128);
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
      const retryAfterSec = Math.max(1, Math.ceil((current.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        error: 'Too many requests. Please wait a moment and try again.',
        code: 'RATE_LIMITED',
      });
      return;
    }

    current.count += 1;
    next();
  };
}

function handleApiError(res: Response, err: unknown, fallbackMessage: string) {
  if (err instanceof AdminApiError) {
    if (err.httpStatus >= 500) {
      console.error(`[AdminApiError:${err.code}]`, err.message);
      res.status(err.httpStatus).json({
        error: fallbackMessage,
        code: err.code,
      });
      return;
    }
    res.status(err.httpStatus).json({
      error: err.message,
      code: err.code,
    });
    return;
  }

  if (err instanceof PaymentVerificationError) {
    if (err.httpStatus >= 500) {
      console.error(`[PaymentVerificationError:${err.code}]`, err.message);
      res.status(err.httpStatus).json({
        error: fallbackMessage,
        code: err.code,
      });
      return;
    }
    res.status(err.httpStatus).json({
      error: err.message,
      code: err.code,
    });
    return;
  }

  const rawMessage = err instanceof Error ? err.message : '';
  if (rawMessage.startsWith('INVALID_REFERENCE:')) {
    res.status(404).json({
      error: rawMessage.replace('INVALID_REFERENCE:', '').trim(),
      code: 'INVALID_REFERENCE',
    });
    return;
  }

  if (
    rawMessage.startsWith('EMPTY_CART:') ||
    rawMessage.startsWith('INVALID_INPUT:') ||
    rawMessage.startsWith('INVALID_QUANTITY:') ||
    rawMessage.startsWith('UNAVAILABLE_PRODUCT:') ||
    rawMessage.startsWith('OUT_OF_STOCK:') ||
    rawMessage.startsWith('INSUFFICIENT_STOCK:')
  ) {
    res.status(400).json({ error: rawMessage, code: 'ORDER_VALIDATION_ERROR' });
    return;
  }

  console.error('[UnhandledApiError]', err);
  res.status(500).json({ error: fallbackMessage, code: 'INTERNAL_ERROR' });
}

export function createApiApp(): Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  const contactLimiter = createRateLimiter({ name: 'contact', windowMs: 60_000, maxRequests: 5 });
  const paymentMutationLimiter = createRateLimiter({
    name: 'payment-mutation',
    windowMs: 60_000,
    maxRequests: 30,
  });
  const orderReadLimiter = createRateLimiter({
    name: 'order-read',
    windowMs: 60_000,
    maxRequests: 60,
  });
  const adminLimiter = createRateLimiter({ name: 'admin', windowMs: 60_000, maxRequests: 120 });
  const webhookLimiter = createRateLimiter({
    name: 'webhook',
    windowMs: 60_000,
    maxRequests: 120,
  });

  // Baseline security headers on all responses
  app.use((req: Request, res: Response, next: () => void) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    if (
      req.path.startsWith('/api/admin') ||
      req.path.startsWith('/api/orders') ||
      req.path.startsWith('/api/payments')
    ) {
      res.setHeader('Cache-Control', 'no-store');
    }
    next();
  });

  // 1. Raw body webhook route MUST be registered before express.json() so Paystack HMAC-SHA512 signature verification passes.
  app.post(
    '/api/payments/webhook/paystack',
    webhookLimiter,
    express.raw({ type: 'application/json', limit: '256kb' }),
    async (req: Request, res: Response) => {
      try {
        const paystackProvider = getProviderByName('paystack');
        if (!paystackProvider.verifyWebhook) {
          res.status(501).json({ error: 'Paystack webhook verification not supported.' });
          return;
        }

        const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from(req.body || '');
        const outcome = await paystackProvider.verifyWebhook(
          rawBody,
          req.header('x-paystack-signature'),
        );

        if (!outcome) {
          res.status(200).json({ received: true, ignored: true });
          return;
        }

        const [order, tx] = await Promise.all([
          fetchOrderInternal(outcome.orderId),
          findPaymentTransactionByReference(outcome.reference),
        ]);

        if (!order || !tx) {
          res.status(404).json({ error: 'Referenced order or transaction not found.' });
          return;
        }

        const applied = await finalizeVerifiedPayment({
          order,
          transaction: tx,
          outcome,
        });

        res.status(200).json({
          received: true,
          alreadyProcessed: applied.alreadyProcessed,
          paymentStatus: applied.order.paymentStatus,
          orderStatus: applied.order.status,
        });
      } catch (err) {
        console.error('[PaystackWebhookError]', err);
        res.status(400).json({ error: 'Invalid Paystack webhook request.' });
      }
    },
  );

  // 2. JSON parser for standard API routes
  app.use(express.json({ limit: '1mb' }));

  // 3. Payment public configuration endpoint (never exposes secrets)
  app.get('/api/payments/config', (_req: Request, res: Response) => {
    res.json(getPaymentPublicConfig());
  });

  // 4. Server fallback catalog stock & orders (used when Supabase isn't configured)
  app.get('/api/catalog/stock', (_req: Request, res: Response) => {
    res.json({
      stockByProductId: getFallbackCatalogStockSnapshot(),
    });
  });

  app.post('/api/orders', paymentMutationLimiter, async (req: Request, res: Response) => {
    try {
      if (isSupabaseServerConfigured()) {
        res.status(400).json({
          error: 'Orders must be created via Supabase RPC when Supabase is configured.',
        });
        return;
      }

      const caller = await extractCallerIdentity(req.headers);
      const { items, customer, idempotencyKey } = req.body ?? {};
      const result = createFallbackOrder({
        items,
        customer,
        userId: caller.userId,
        idempotencyKey: typeof idempotencyKey === 'string' ? idempotencyKey : '',
      });

      res.status(201).json(result);
    } catch (err) {
      handleApiError(res, err, 'Failed to create order.');
    }
  });

  app.get('/api/orders', orderReadLimiter, async (req: Request, res: Response) => {
    try {
      if (isSupabaseServerConfigured()) {
        res.status(400).json({
          error: 'Use Supabase client queries when Supabase is configured.',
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
      handleApiError(res, err, 'Failed to list orders.');
    }
  });

  app.get('/api/orders/:orderId', orderReadLimiter, async (req: Request, res: Response) => {
    try {
      const caller = await extractCallerIdentity(req.headers);
      const order = await fetchAuthorizedOrder(req.params.orderId, caller);
      res.json({ order });
    } catch (err) {
      handleApiError(res, err, 'Unable to load order details.');
    }
  });

  // 5. Initialize payment session for an existing pending order
  app.post('/api/payments/initialize', paymentMutationLimiter, async (req: Request, res: Response) => {
    try {
      const caller = await extractCallerIdentity(req.headers);
      const orderId = typeof req.body?.orderId === 'string' ? req.body.orderId.trim() : '';
      const attemptKeyRaw =
        typeof req.body?.attemptKey === 'string' ? req.body.attemptKey.trim() : '';

      if (!orderId) {
        throw new PaymentVerificationError('INVALID_INPUT', 'Order identifier is required.', 400);
      }

      const order = await fetchAuthorizedOrder(orderId, caller);

      if (order.paymentStatus === 'paid') {
        throw new PaymentVerificationError(
          'ALREADY_PAID',
          'This order has already been paid.',
          409,
        );
      }

      if (order.status === 'cancelled') {
        throw new PaymentVerificationError(
          'ORDER_CANCELLED',
          'Cancelled orders cannot be paid.',
          400,
        );
      }

      const sanitizedAttempt = attemptKeyRaw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
      const idempotencyKey = `pay_${order.id}_${sanitizedAttempt || 'initial'}`;
      const existingTx = await findPaymentTransactionByIdempotencyKey(idempotencyKey);

      const provider = getActivePaymentProvider();
      const appOrigin = resolveAppOrigin(req);

      if (existingTx && existingTx.status === 'pending' && existingTx.provider === provider.name) {
        if (provider.name === 'paystack' && existingTx.providerSessionId) {
          res.json({
            provider: 'paystack',
            mode: provider.mode,
            reference: existingTx.reference,
            providerSessionId: existingTx.providerSessionId,
            checkoutUrl: `https://checkout.paystack.com/${encodeURIComponent(existingTx.providerSessionId)}`,
          });
          return;
        }

        const reinit = await provider.initializePayment({
          order,
          reference: existingTx.reference,
          idempotencyKey: existingTx.idempotencyKey,
          currency: existingTx.currency,
          appOrigin,
        });

        res.json({
          provider: reinit.provider,
          mode: provider.mode,
          reference: reinit.reference,
          providerSessionId: reinit.providerSessionId,
          checkoutUrl: reinit.checkoutUrl,
        });
        return;
      }

      const reference = `payref_${crypto.randomBytes(12).toString('hex')}`;
      const currency = getActivePaymentCurrency();

      const initResult = await provider.initializePayment({
        order,
        reference,
        idempotencyKey,
        currency,
        appOrigin,
      });

      await saveNewPaymentTransaction({
        orderId: order.id,
        provider: initResult.provider,
        reference: initResult.reference,
        idempotencyKey,
        expectedAmountCents: order.totalCents,
        currency,
        providerSessionId: initResult.providerSessionId,
      });

      res.json({
        provider: initResult.provider,
        mode: provider.mode,
        reference: initResult.reference,
        providerSessionId: initResult.providerSessionId,
        checkoutUrl: initResult.checkoutUrl,
      });
    } catch (err) {
      handleApiError(res, err, 'Failed to initialize payment session.');
    }
  });

  // 6. Server-side payment verification (never trusts client payment status claims)
  app.post('/api/payments/verify', paymentMutationLimiter, async (req: Request, res: Response) => {
    try {
      const caller = await extractCallerIdentity(req.headers);
      const orderId = typeof req.body?.orderId === 'string' ? req.body.orderId.trim() : '';
      const reference = typeof req.body?.reference === 'string' ? req.body.reference.trim() : '';
      const sessionId = typeof req.body?.sessionId === 'string' ? req.body.sessionId.trim() : '';
      const cancelledHint = Boolean(req.body?.cancelled);

      if (!orderId || !reference) {
        throw new PaymentVerificationError(
          'INVALID_INPUT',
          'Both orderId and transaction reference are required for verification.',
          400,
        );
      }

      const order = await fetchAuthorizedOrder(orderId, caller);
      const transaction = await findPaymentTransactionByReference(reference);

      if (!transaction || transaction.orderId !== order.id) {
        throw new PaymentVerificationError(
          'INVALID_REFERENCE',
          'Payment transaction reference was not found for this order.',
          404,
        );
      }

      const provider = getProviderByName(transaction.provider);
      const outcome = await provider.verifyTransaction({
        orderId: order.id,
        reference: transaction.reference,
        providerSessionId: sessionId || transaction.providerSessionId,
      });

      if (cancelledHint && outcome.status === 'pending') {
        outcome.status = 'cancelled';
        outcome.failureReason =
          outcome.failureReason || 'Customer cancelled payment before completion.';
      }

      const result = await finalizeVerifiedPayment({
        order,
        transaction,
        outcome,
      });

      res.json({
        alreadyProcessed: result.alreadyProcessed,
        order: result.order,
        transaction: {
          reference: result.transaction.reference,
          provider: result.transaction.provider,
          status: result.transaction.status,
          failureReason: result.transaction.failureReason ?? null,
          verifiedAt: result.transaction.verifiedAt ?? null,
        },
      });
    } catch (err) {
      handleApiError(res, err, 'Unable to verify payment status.');
    }
  });

  // 7. Hosted Sandbox Gateway endpoints (strictly disabled whenever Paystack or live mode is active)
  app.get('/api/payments/sandbox/session', orderReadLimiter, async (req: Request, res: Response) => {
    try {
      const cfg = getPaymentPublicConfig();
      if (cfg.provider !== 'sandbox' || cfg.mode === 'live') {
        throw new PaymentVerificationError(
          'SANDBOX_DISABLED',
          'Sandbox payment endpoints are disabled while Paystack is active.',
          403,
        );
      }

      const caller = await extractCallerIdentity(req.headers);
      const orderId = typeof req.query.orderId === 'string' ? req.query.orderId.trim() : '';
      const reference =
        typeof req.query.reference === 'string' ? req.query.reference.trim() : '';

      if (!orderId || !reference) {
        throw new PaymentVerificationError(
          'INVALID_INPUT',
          'Missing orderId or payment reference.',
          400,
        );
      }

      const order = await fetchAuthorizedOrder(orderId, caller);
      const session = sandboxProviderInstance.getPublicSession(reference, order.id);
      if (!session) {
        throw new PaymentVerificationError(
          'INVALID_REFERENCE',
          'Sandbox payment session was not found or has expired.',
          404,
        );
      }

      res.json({
        session,
        order: {
          id: order.id,
          orderNumber: order.orderNumber,
          totalCents: order.totalCents,
          paymentStatus: order.paymentStatus,
          status: order.status,
        },
      });
    } catch (err) {
      handleApiError(res, err, 'Unable to load sandbox payment session.');
    }
  });

  app.post('/api/payments/sandbox/complete', paymentMutationLimiter, async (req: Request, res: Response) => {
    try {
      const cfg = getPaymentPublicConfig();
      if (cfg.provider !== 'sandbox' || cfg.mode === 'live') {
        throw new PaymentVerificationError(
          'SANDBOX_DISABLED',
          'Sandbox payment endpoints are disabled while Paystack is active.',
          403,
        );
      }

      const caller = await extractCallerIdentity(req.headers);
      const orderId = typeof req.body?.orderId === 'string' ? req.body.orderId.trim() : '';
      const reference = typeof req.body?.reference === 'string' ? req.body.reference.trim() : '';
      const outcome = req.body?.outcome;
      const failureReason =
        typeof req.body?.failureReason === 'string' ? req.body.failureReason.trim() : undefined;

      if (
        !orderId ||
        !reference ||
        (outcome !== 'paid' && outcome !== 'failed' && outcome !== 'cancelled')
      ) {
        throw new PaymentVerificationError(
          'INVALID_INPUT',
          'Valid orderId, reference, and outcome (paid, failed, or cancelled) are required.',
          400,
        );
      }

      const order = await fetchAuthorizedOrder(orderId, caller);
      const session = sandboxProviderInstance.completeSession({
        reference,
        orderId: order.id,
        outcome,
        failureReason,
      });

      const callbackParams = new URLSearchParams({
        orderId: order.id,
        reference: session.reference,
      });
      if (outcome === 'cancelled') {
        callbackParams.set('cancelled', '1');
      }

      res.json({
        status: session.status,
        redirectUrl: `/checkout/payment-callback?${callbackParams.toString()}`,
      });
    } catch (err) {
      handleApiError(res, err, 'Failed to process sandbox payment action.');
    }
  });

  // 7b. Public Contact Us message submission (never exposes others' messages)
  app.post('/api/contact', contactLimiter, async (req: Request, res: Response) => {
    try {
      const caller = await extractCallerIdentity(req.headers);
      const result = await submitPublicContactMessage({
        name: req.body?.name,
        email: req.body?.email,
        subject: req.body?.subject,
        message: req.body?.message,
        userId: caller.userId,
      });
      res.status(201).json(result);
    } catch (err) {
      handleApiError(res, err, 'Unable to send your message right now.');
    }
  });

  // 7c. Admin Dashboard APIs (Every route verifies Supabase JWT + profiles.role === 'admin')
  app.use('/api/admin', adminLimiter);

  app.get('/api/admin/overview', async (req: Request, res: Response) => {
    try {
      await requireAdminCaller(req.headers);
      const overview = await getAdminOverviewData();
      res.json(overview);
    } catch (err) {
      handleApiError(res, err, 'Unable to load admin overview.');
    }
  });

  app.get('/api/admin/products', async (req: Request, res: Response) => {
    try {
      await requireAdminCaller(req.headers);
      const products = await listAdminProducts();
      res.json({ products });
    } catch (err) {
      handleApiError(res, err, 'Unable to load products.');
    }
  });

  app.post('/api/admin/products', async (req: Request, res: Response) => {
    try {
      await requireAdminCaller(req.headers);
      const product = await createAdminProduct(req.body ?? {});
      res.status(201).json({ product });
    } catch (err) {
      handleApiError(res, err, 'Unable to create product.');
    }
  });

  app.patch('/api/admin/products/:productId', async (req: Request, res: Response) => {
    try {
      await requireAdminCaller(req.headers);
      const product = await updateAdminProduct(req.params.productId, req.body ?? {});
      res.json({ product });
    } catch (err) {
      handleApiError(res, err, 'Unable to update product.');
    }
  });

  app.delete('/api/admin/products/:productId', async (req: Request, res: Response) => {
    try {
      await requireAdminCaller(req.headers);
      await deleteAdminProduct(req.params.productId);
      res.json({ deleted: true });
    } catch (err) {
      handleApiError(res, err, 'Unable to delete product.');
    }
  });

  app.patch('/api/admin/inventory/:productId', async (req: Request, res: Response) => {
    try {
      await requireAdminCaller(req.headers);
      const stockQuantity = Number(req.body?.stockQuantity);
      const product = await updateAdminInventory(req.params.productId, stockQuantity);
      res.json({ product });
    } catch (err) {
      handleApiError(res, err, 'Unable to update inventory.');
    }
  });

  app.get('/api/admin/categories', async (req: Request, res: Response) => {
    try {
      await requireAdminCaller(req.headers);
      const categories = await listAdminCategories();
      res.json({ categories });
    } catch (err) {
      handleApiError(res, err, 'Unable to load categories.');
    }
  });

  app.post('/api/admin/categories', async (req: Request, res: Response) => {
    try {
      await requireAdminCaller(req.headers);
      const category = await createAdminCategory(req.body ?? {});
      res.status(201).json({ category });
    } catch (err) {
      handleApiError(res, err, 'Unable to create category.');
    }
  });

  app.patch('/api/admin/categories/:categoryId', async (req: Request, res: Response) => {
    try {
      await requireAdminCaller(req.headers);
      const category = await updateAdminCategory(req.params.categoryId, req.body ?? {});
      res.json({ category });
    } catch (err) {
      handleApiError(res, err, 'Unable to update category.');
    }
  });

  app.delete('/api/admin/categories/:categoryId', async (req: Request, res: Response) => {
    try {
      await requireAdminCaller(req.headers);
      await deleteAdminCategory(req.params.categoryId);
      res.json({ deleted: true });
    } catch (err) {
      handleApiError(res, err, 'Unable to delete category.');
    }
  });

  app.get('/api/admin/orders', async (req: Request, res: Response) => {
    try {
      await requireAdminCaller(req.headers);
      const orders = await listAdminOrders();
      res.json({ orders });
    } catch (err) {
      handleApiError(res, err, 'Unable to load orders.');
    }
  });

  app.patch('/api/admin/orders/:orderId/status', async (req: Request, res: Response) => {
    try {
      await requireAdminCaller(req.headers);
      const orderStatus = typeof req.body?.orderStatus === 'string' ? req.body.orderStatus.trim() : '';
      const order = await updateAdminOrderStatus(req.params.orderId, orderStatus);
      res.json({ order });
    } catch (err) {
      handleApiError(res, err, 'Unable to update order status.');
    }
  });

  app.get('/api/admin/customers', async (req: Request, res: Response) => {
    try {
      await requireAdminCaller(req.headers);
      const customers = await listAdminCustomers();
      res.json({ customers });
    } catch (err) {
      handleApiError(res, err, 'Unable to load customers.');
    }
  });

  app.patch('/api/admin/customers/:customerId/status', async (req: Request, res: Response) => {
    try {
      const adminCaller = await requireAdminCaller(req.headers);
      const isActive = Boolean(req.body?.isActive);
      const customer = await updateAdminCustomerStatus(
        req.params.customerId,
        isActive,
        adminCaller.userId,
      );
      res.json({ customer });
    } catch (err) {
      handleApiError(res, err, 'Unable to update customer status.');
    }
  });

  app.get('/api/admin/reviews', async (req: Request, res: Response) => {
    try {
      await requireAdminCaller(req.headers);
      const reviews = await listAdminReviews();
      res.json({ reviews });
    } catch (err) {
      handleApiError(res, err, 'Unable to load reviews.');
    }
  });

  app.patch('/api/admin/reviews/:reviewId', async (req: Request, res: Response) => {
    try {
      await requireAdminCaller(req.headers);
      const isHidden = Boolean(req.body?.isHidden);
      const review = await updateAdminReviewVisibility(req.params.reviewId, isHidden);
      res.json({ review });
    } catch (err) {
      handleApiError(res, err, 'Unable to moderate review.');
    }
  });

  app.delete('/api/admin/reviews/:reviewId', async (req: Request, res: Response) => {
    try {
      await requireAdminCaller(req.headers);
      await deleteAdminReview(req.params.reviewId);
      res.json({ deleted: true });
    } catch (err) {
      handleApiError(res, err, 'Unable to delete review.');
    }
  });

  app.get('/api/admin/messages', async (req: Request, res: Response) => {
    try {
      await requireAdminCaller(req.headers);
      const result = await listAdminContactMessages();
      res.json(result);
    } catch (err) {
      handleApiError(res, err, 'Unable to load contact messages.');
    }
  });

  app.patch('/api/admin/messages/:messageId', async (req: Request, res: Response) => {
    try {
      await requireAdminCaller(req.headers);
      const status = typeof req.body?.status === 'string' ? req.body.status.trim() : '';
      const message = await updateAdminContactMessageStatus(req.params.messageId, status);
      res.json({ message });
    } catch (err) {
      handleApiError(res, err, 'Unable to update contact message.');
    }
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      supabaseConfigured: isSupabaseServerConfigured(),
    });
  });

  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({
      error: 'API route not found.',
      code: 'ROUTE_NOT_FOUND',
    });
  });

  return app;
}
