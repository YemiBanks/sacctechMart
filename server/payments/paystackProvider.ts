import crypto from 'node:crypto';
import { Paystack } from '@paystack/paystack-sdk';
import type {
  InitializePaymentInput,
  InitializePaymentResult,
  PaymentProviderAdapter,
  VerifiedProviderOutcome,
  VerifyTransactionInput,
} from './types';

function getPaystackSecretKey(): string {
  const key = process.env.PAYSTACK_SECRET_KEY?.trim() || '';
  if (!key) {
    throw new Error('PAYSTACK_SECRET_KEY is not configured on the server.');
  }
  return key;
}

function getPaystackClient(): Paystack {
  return new Paystack(getPaystackSecretKey());
}

interface PaystackInitializeData {
  authorization_url?: string;
  access_code?: string;
  reference?: string;
}

interface PaystackVerifyData {
  id?: number | string;
  status?: string;
  reference?: string;
  amount?: number | string;
  currency?: string;
  gateway_response?: string;
  metadata?: unknown;
}

function parsePaystackMetadata(rawMetadata: unknown): Record<string, string> {
  if (!rawMetadata) return {};
  let obj: unknown = rawMetadata;
  if (typeof rawMetadata === 'string') {
    try {
      obj = JSON.parse(rawMetadata);
    } catch {
      return {};
    }
  }
  if (!obj || typeof obj !== 'object') return {};
  const record = obj as Record<string, unknown>;
  const out: Record<string, string> = {};
  if (typeof record.order_id === 'string') out.order_id = record.order_id;
  if (typeof record.order_number === 'string') out.order_number = record.order_number;
  if (typeof record.reference === 'string') out.reference = record.reference;
  return out;
}

function mapPaystackStatus(
  rawStatus: string | undefined,
  gatewayResponse?: string,
): { status: VerifiedProviderOutcome['status']; failureReason: string | null } {
  const normalized = (rawStatus || '').trim().toLowerCase();
  if (normalized === 'success') {
    return { status: 'paid', failureReason: null };
  }
  if (normalized === 'abandoned') {
    return {
      status: 'cancelled',
      failureReason: gatewayResponse || 'Payment session was abandoned before completion.',
    };
  }
  if (normalized === 'failed' || normalized === 'reversed') {
    return {
      status: 'failed',
      failureReason: gatewayResponse || 'Card or bank payment was declined by Paystack.',
    };
  }
  return {
    status: 'pending',
    failureReason: null,
  };
}

export class PaystackPaymentProvider implements PaymentProviderAdapter {
  readonly name = 'paystack' as const;

  get mode(): 'test' | 'live' {
    const key = process.env.PAYSTACK_SECRET_KEY?.trim() || '';
    return key.startsWith('sk_live_') ? 'live' : 'test';
  }

  async initializePayment(input: InitializePaymentInput): Promise<InitializePaymentResult> {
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
        reference,
      }),
    });

    const data = (response.data ?? {}) as PaystackInitializeData;
    if (!response.status || !data.authorization_url || !data.access_code) {
      throw new Error(
        response.message || 'Paystack did not return a hosted checkout authorization URL.',
      );
    }

    return {
      provider: 'paystack',
      reference: data.reference || reference,
      providerSessionId: data.access_code,
      checkoutUrl: data.authorization_url,
    };
  }

  async verifyTransaction(input: VerifyTransactionInput): Promise<VerifiedProviderOutcome> {
    const reference = input.reference.trim();
    if (!reference) {
      throw new Error('Missing Paystack transaction reference for verification.');
    }

    const paystack = getPaystackClient();
    const response = await paystack.transaction.verify({ reference });

    if (!response.status || !response.data) {
      throw new Error(
        response.message || 'Paystack could not verify the specified transaction reference.',
      );
    }

    const data = response.data as PaystackVerifyData;
    const meta = parsePaystackMetadata(data.metadata);
    const { status, failureReason } = mapPaystackStatus(
      data.status,
      typeof data.gateway_response === 'string' ? data.gateway_response : undefined,
    );

    const amountSubunit =
      typeof data.amount === 'number'
        ? Math.round(data.amount)
        : Math.round(Number(data.amount || 0));

    return {
      provider: 'paystack',
      status,
      orderId: meta.order_id || input.orderId,
      reference: data.reference || reference,
      amountCents: Number.isFinite(amountSubunit) ? amountSubunit : 0,
      currency: String(data.currency || '').trim().toUpperCase(),
      providerSessionId: input.providerSessionId ?? null,
      providerPaymentIntentId: data.id !== undefined ? String(data.id) : null,
      failureReason,
    };
  }

  async verifyWebhook(
    rawBody: Buffer,
    signatureHeader: string | undefined,
  ): Promise<VerifiedProviderOutcome | null> {
    const secretKey = getPaystackSecretKey();
    if (!signatureHeader) {
      throw new Error('Missing x-paystack-signature header.');
    }

    const expectedHashHex = crypto
      .createHmac('sha512', secretKey)
      .update(rawBody)
      .digest('hex');

    const normalizedSig = signatureHeader.trim().toLowerCase();
    if (
      normalizedSig.length !== expectedHashHex.length ||
      !/^[0-9a-f]+$/.test(normalizedSig) ||
      !crypto.timingSafeEqual(
        Buffer.from(expectedHashHex, 'hex'),
        Buffer.from(normalizedSig, 'hex'),
      )
    ) {
      throw new Error('Invalid Paystack webhook signature.');
    }

    const payload = JSON.parse(rawBody.toString('utf8')) as {
      event?: string;
      data?: PaystackVerifyData;
    };

    const eventType = payload?.event || '';
    const data = payload?.data;
    if (!data || !data.reference) {
      return null;
    }

    if (
      eventType !== 'charge.success' &&
      eventType !== 'charge.failed'
    ) {
      return null;
    }

    const meta = parsePaystackMetadata(data.metadata);
    const orderId = meta.order_id || '';
    if (!orderId) {
      return null;
    }

    const mapped =
      eventType === 'charge.success' && (data.status || 'success').toLowerCase() === 'success'
        ? { status: 'paid' as const, failureReason: null }
        : {
            status: 'failed' as const,
            failureReason:
              typeof data.gateway_response === 'string'
                ? data.gateway_response
                : 'Charge failed on Paystack.',
          };

    const amountSubunit =
      typeof data.amount === 'number'
        ? Math.round(data.amount)
        : Math.round(Number(data.amount || 0));

    return {
      provider: 'paystack',
      status: mapped.status,
      orderId,
      reference: data.reference,
      amountCents: Number.isFinite(amountSubunit) ? amountSubunit : 0,
      currency: String(data.currency || '').trim().toUpperCase(),
      providerSessionId: null,
      providerPaymentIntentId: data.id !== undefined ? String(data.id) : null,
      failureReason: mapped.failureReason,
    };
  }
}
