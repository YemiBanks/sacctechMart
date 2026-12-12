import type { OrderRecord } from '../../src/types/store';
import type {
  PaymentTransactionRecord,
  VerifiedProviderOutcome,
} from './types';

export class PaymentVerificationError extends Error {
  readonly code: string;
  readonly httpStatus: number;

  constructor(code: string, message: string, httpStatus = 400) {
    super(message);
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

export interface VerificationApplyResult {
  alreadyProcessed: boolean;
  order: OrderRecord;
  transaction: PaymentTransactionRecord;
}

/**
 * Pure server-side payment verification & idempotency enforcer.
 * Validates transaction reference, order ownership match, amount, and currency
 * before updating payment_status and order_status.
 */
export function verifyAndApplyPaymentOutcome(params: {
  order: OrderRecord;
  transaction: PaymentTransactionRecord | undefined;
  outcome: VerifiedProviderOutcome;
}): VerificationApplyResult {
  const { order, transaction, outcome } = params;

  if (!transaction || transaction.orderId !== order.id) {
    throw new PaymentVerificationError(
      'INVALID_REFERENCE',
      'Payment transaction reference was not found for this order.',
      404,
    );
  }

  if (outcome.reference !== transaction.reference) {
    throw new PaymentVerificationError(
      'INVALID_REFERENCE',
      'Provider transaction reference does not match expected reference.',
      400,
    );
  }

  if (outcome.orderId !== order.id) {
    throw new PaymentVerificationError(
      'ORDER_MISMATCH',
      'Payment transaction belongs to a different order.',
      400,
    );
  }

  // Idempotency: already paid orders must never be reprocessed or downgraded
  if (order.paymentStatus === 'paid' || transaction.status === 'paid') {
    return {
      alreadyProcessed: true,
      order,
      transaction,
    };
  }

  const nowIso = new Date().toISOString();

  if (outcome.status === 'paid') {
    const normalizedOutcomeCurrency = outcome.currency.trim().toUpperCase();
    const normalizedExpectedCurrency = transaction.currency.trim().toUpperCase();

    if (normalizedOutcomeCurrency !== normalizedExpectedCurrency) {
      throw new PaymentVerificationError(
        'CURRENCY_MISMATCH',
        `Verified currency (${normalizedOutcomeCurrency}) does not match expected (${normalizedExpectedCurrency}).`,
        400,
      );
    }

    if (outcome.amountCents !== order.totalCents) {
      throw new PaymentVerificationError(
        'AMOUNT_MISMATCH',
        `Verified payment amount (${outcome.amountCents}) does not match authoritative order total (${order.totalCents}).`,
        400,
      );
    }

    const updatedTransaction: PaymentTransactionRecord = {
      ...transaction,
      status: 'paid',
      providerSessionId: outcome.providerSessionId ?? transaction.providerSessionId,
      providerPaymentIntentId:
        outcome.providerPaymentIntentId ?? transaction.providerPaymentIntentId,
      failureReason: null,
      verifiedAt: nowIso,
    };

    const updatedOrder: OrderRecord = {
      ...order,
      paymentStatus: 'paid',
      status: order.status === 'pending' ? 'processing' : order.status,
    };

    return {
      alreadyProcessed: false,
      order: updatedOrder,
      transaction: updatedTransaction,
    };
  }

  if (outcome.status === 'cancelled') {
    const updatedTransaction: PaymentTransactionRecord = {
      ...transaction,
      status: 'cancelled',
      providerSessionId: outcome.providerSessionId ?? transaction.providerSessionId,
      failureReason: outcome.failureReason ?? 'Customer cancelled payment before completion.',
    };

    const updatedOrder: OrderRecord = {
      ...order,
      paymentStatus: order.paymentStatus === 'failed' ? 'failed' : 'pending',
    };

    return {
      alreadyProcessed: false,
      order: updatedOrder,
      transaction: updatedTransaction,
    };
  }

  if (outcome.status === 'pending') {
    return {
      alreadyProcessed: false,
      order,
      transaction,
    };
  }

  // Failed payment: never mark order as paid or processing
  const updatedTransaction: PaymentTransactionRecord = {
    ...transaction,
    status: 'failed',
    providerSessionId: outcome.providerSessionId ?? transaction.providerSessionId,
    providerPaymentIntentId:
      outcome.providerPaymentIntentId ?? transaction.providerPaymentIntentId,
    failureReason: outcome.failureReason ?? 'Payment authorization failed.',
  };

  const updatedOrder: OrderRecord = {
    ...order,
    paymentStatus: 'failed',
  };

  return {
    alreadyProcessed: false,
    order: updatedOrder,
    transaction: updatedTransaction,
  };
}
