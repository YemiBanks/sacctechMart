import type { OrderRecord } from '../../src/types/store';

export type PaymentProviderName = 'paystack' | 'sandbox';

export type PaymentTransactionStatus =
  | 'pending'
  | 'paid'
  | 'failed'
  | 'cancelled'
  | 'refunded';

export interface PaymentTransactionRecord {
  id: string;
  orderId: string;
  provider: PaymentProviderName;
  reference: string;
  idempotencyKey: string;
  expectedAmountCents: number;
  currency: string;
  status: PaymentTransactionStatus;
  providerSessionId?: string | null;
  providerPaymentIntentId?: string | null;
  failureReason?: string | null;
  verifiedAt?: string | null;
  createdAt: string;
}

export interface InitializePaymentInput {
  order: OrderRecord;
  reference: string;
  idempotencyKey: string;
  currency: string;
  appOrigin: string;
}

export interface InitializePaymentResult {
  provider: PaymentProviderName;
  reference: string;
  providerSessionId: string;
  checkoutUrl: string;
}

export interface VerifyTransactionInput {
  orderId: string;
  reference: string;
  providerSessionId?: string | null;
}

export interface VerifiedProviderOutcome {
  provider: PaymentProviderName;
  status: 'paid' | 'failed' | 'cancelled' | 'pending';
  orderId: string;
  reference: string;
  amountCents: number;
  currency: string;
  providerSessionId?: string | null;
  providerPaymentIntentId?: string | null;
  failureReason?: string | null;
}

export interface PaymentProviderAdapter {
  readonly name: PaymentProviderName;
  readonly mode: 'test' | 'live';
  initializePayment(input: InitializePaymentInput): Promise<InitializePaymentResult>;
  verifyTransaction(input: VerifyTransactionInput): Promise<VerifiedProviderOutcome>;
  verifyWebhook?: (
    rawBody: Buffer,
    signatureHeader: string | undefined,
  ) => Promise<VerifiedProviderOutcome | null>;
}
