import crypto from 'node:crypto';
import type {
  InitializePaymentInput,
  InitializePaymentResult,
  PaymentProviderAdapter,
  VerifiedProviderOutcome,
  VerifyTransactionInput,
} from './types';

interface SandboxGatewaySession {
  reference: string;
  providerSessionId: string;
  orderId: string;
  orderNumber: string;
  customerEmail: string;
  amountCents: number;
  currency: string;
  status: 'pending' | 'paid' | 'failed' | 'cancelled';
  failureReason: string | null;
  signature: string;
  createdAt: string;
}

const EPHEMERAL_FALLBACK_SECRET = crypto.randomBytes(32).toString('hex');

function getSandboxSigningSecret(): string {
  return process.env.PAYMENT_SANDBOX_SECRET?.trim() || EPHEMERAL_FALLBACK_SECRET;
}

function signSessionPayload(reference: string, orderId: string, amountCents: number): string {
  return crypto
    .createHmac('sha256', getSandboxSigningSecret())
    .update(`${reference}:${orderId}:${amountCents}`)
    .digest('hex');
}

const sandboxSessions = new Map<string, SandboxGatewaySession>();

export class SandboxPaymentProvider implements PaymentProviderAdapter {
  readonly name = 'sandbox' as const;
  readonly mode = 'test' as const;

  async initializePayment(input: InitializePaymentInput): Promise<InitializePaymentResult> {
    const existing = sandboxSessions.get(input.reference);
    if (existing) {
      return {
        provider: 'sandbox',
        reference: existing.reference,
        providerSessionId: existing.providerSessionId,
        checkoutUrl: `/payment/sandbox?orderId=${encodeURIComponent(existing.orderId)}&reference=${encodeURIComponent(existing.reference)}`,
      };
    }

    const providerSessionId = `sbx_sess_${crypto.randomBytes(12).toString('hex')}`;
    const signature = signSessionPayload(
      input.reference,
      input.order.id,
      input.order.totalCents,
    );

    sandboxSessions.set(input.reference, {
      reference: input.reference,
      providerSessionId,
      orderId: input.order.id,
      orderNumber: input.order.orderNumber,
      customerEmail: input.order.customerEmail,
      amountCents: input.order.totalCents,
      currency: input.currency.toUpperCase(),
      status: 'pending',
      failureReason: null,
      signature,
      createdAt: new Date().toISOString(),
    });

    return {
      provider: 'sandbox',
      reference: input.reference,
      providerSessionId,
      checkoutUrl: `/payment/sandbox?orderId=${encodeURIComponent(input.order.id)}&reference=${encodeURIComponent(input.reference)}`,
    };
  }

  getPublicSession(reference: string, orderId: string): Omit<SandboxGatewaySession, 'signature'> | null {
    const sess = sandboxSessions.get(reference);
    if (!sess || sess.orderId !== orderId) return null;
    const { signature: _sig, ...safeView } = sess;
    return safeView;
  }

  completeSession(params: {
    reference: string;
    orderId: string;
    outcome: 'paid' | 'failed' | 'cancelled';
    failureReason?: string;
    overrideAmountCents?: number;
  }): SandboxGatewaySession {
    const sess = sandboxSessions.get(params.reference);
    if (!sess || sess.orderId !== params.orderId) {
      throw new Error('INVALID_REFERENCE: Sandbox payment session not found.');
    }

    // Verify server HMAC integrity before changing state
    const expectedSig = signSessionPayload(sess.reference, sess.orderId, sess.amountCents);
    if (
      !crypto.timingSafeEqual(
        Buffer.from(sess.signature, 'utf8'),
        Buffer.from(expectedSig, 'utf8'),
      )
    ) {
      throw new Error('INVALID_SIGNATURE: Sandbox session integrity check failed.');
    }

    if (sess.status === 'paid') {
      return sess;
    }

    sess.status = params.outcome;
    sess.failureReason =
      params.outcome === 'failed'
        ? params.failureReason || 'Simulated card decline from Sandbox Test Gateway.'
        : params.outcome === 'cancelled'
          ? 'Payment cancelled by customer in Sandbox Test Gateway.'
          : null;

    if (typeof params.overrideAmountCents === 'number') {
      sess.amountCents = params.overrideAmountCents;
    }

    return sess;
  }

  async verifyTransaction(input: VerifyTransactionInput): Promise<VerifiedProviderOutcome> {
    const sess = sandboxSessions.get(input.reference);
    if (!sess) {
      throw new Error('INVALID_REFERENCE: Transaction reference was not found on payment provider.');
    }

    return {
      provider: 'sandbox',
      status: sess.status,
      orderId: sess.orderId,
      reference: sess.reference,
      amountCents: sess.amountCents,
      currency: sess.currency,
      providerSessionId: sess.providerSessionId,
      providerPaymentIntentId: `sbx_pi_${sess.reference}`,
      failureReason: sess.failureReason,
    };
  }
}

export const sandboxProviderInstance = new SandboxPaymentProvider();
