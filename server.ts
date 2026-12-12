import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type Request, type Response } from 'express';
import { createServer as createViteServer } from 'vite';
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
} from './server/payments/orderPaymentStore';
import {
  getActivePaymentCurrency,
  getActivePaymentProvider,
  getPaymentPublicConfig,
  getProviderByName,
} from './server/payments/providerRegistry';
import { sandboxProviderInstance } from './server/payments/sandboxProvider';
import { PaymentVerificationError } from './server/payments/verificationCore';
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
} from './server/admin/adminService';

function resolveAppOrigin(req: Request): string {
  const protoHeader = req.headers['x-forwarded-proto'];
  const hostHeader = req.headers['x-forwarded-host'] || req.headers.host;
  const proto = Array.isArray(protoHeader)
    ? protoHeader[0]
    : protoHeader?.split(',')[0]?.trim() || req.protocol || 'http';
  const host = Array.isArray(hostHeader) ? hostHeader[0] : hostHeader || 'localhost:3000';
  return `${proto}://${host}`;
}

function handleApiError(res: Response, err: unknown, fallbackMessage: string) {
  if (err instanceof AdminApiError) {
    res.status(err.httpStatus).json({
      error: err.message,
      code: err.code,
    });
    return;
  }

  if (err instanceof PaymentVerificationError) {
    res.status(err.httpStatus).json({
      error: err.message,
      code: err.code,
    });
    return;
  }

  const rawMessage = err instanceof Error ? err.message : fallbackMessage;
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

  res.status(500).json({ error: rawMessage || fallbackMessage, code: 'INTERNAL_ERROR' });
}

async function startServer() {
  const app = express();
  const port = Number(process.env.PORT) || 3000;

  // 1. Raw body webhook route MUST be registered before express.json() so Paystack HMAC-SHA512 signature verification passes.
  app.post(
    '/api/payments/webhook/paystack',
    express.raw({ type: 'application/json' }),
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
        const msg = err instanceof Error ? err.message : 'Invalid Paystack webhook signature.';
        res.status(400).json({ error: msg });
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

  app.post('/api/orders', async (req: Request, res: Response) => {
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

  app.get('/api/orders', async (req: Request, res: Response) => {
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

  app.get('/api/orders/:orderId', async (req: Request, res: Response) => {
    try {
      const caller = await extractCallerIdentity(req.headers);
      const order = await fetchAuthorizedOrder(req.params.orderId, caller);
      res.json({ order });
    } catch (err) {
      handleApiError(res, err, 'Unable to load order details.');
    }
  });

  // 5. Initialize payment session for an existing pending order
  app.post('/api/payments/initialize', async (req: Request, res: Response) => {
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
  app.post('/api/payments/verify', async (req: Request, res: Response) => {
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

  // 7. Hosted Sandbox Gateway endpoints (for test mode when Paystack keys aren't active)
  app.get('/api/payments/sandbox/session', async (req: Request, res: Response) => {
    try {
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

  app.post('/api/payments/sandbox/complete', async (req: Request, res: Response) => {
    try {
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
  app.post('/api/contact', async (req: Request, res: Response) => {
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

  // 8. Frontend Vite middleware (dev) or static bundle serving (production)
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    const indexHtml = path.join(distDir, 'index.html');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Production build not found.');
      }
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`SactechMart server running on http://0.0.0.0:${port}`);
  });
}

void startServer();
