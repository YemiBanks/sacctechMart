import { getSupabaseClient, isSupabaseConfigured } from '../lib/supabase';
import type { OrderRecord } from '../types/store';
import { getGuestReceiptEntry } from '../utils/orderHelpers';

export interface PaymentPublicConfig {
  provider: 'paystack' | 'sandbox';
  mode: 'test' | 'live';
  currency: string;
  paystackConfigured: boolean;
}

export interface InitializePaymentResponse {
  provider: 'paystack' | 'sandbox';
  mode: 'test' | 'live';
  reference: string;
  providerSessionId: string;
  checkoutUrl: string;
}

export interface VerifiedPaymentResponse {
  alreadyProcessed: boolean;
  order: OrderRecord;
  transaction: {
    reference: string;
    provider: 'paystack' | 'sandbox';
    status: 'pending' | 'paid' | 'failed' | 'cancelled' | 'refunded';
    failureReason: string | null;
    verifiedAt: string | null;
  };
}

export interface SandboxSessionView {
  session: {
    reference: string;
    providerSessionId: string;
    orderId: string;
    orderNumber: string;
    customerEmail: string;
    amountCents: number;
    currency: string;
    status: 'pending' | 'paid' | 'failed' | 'cancelled';
    failureReason: string | null;
    createdAt: string;
  };
  order: {
    id: string;
    orderNumber: string;
    totalCents: number;
    paymentStatus: OrderRecord['paymentStatus'];
    status: OrderRecord['status'];
  };
}

export async function buildPaymentAuthHeaders(
  orderIdOrNumber?: string,
): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };

  const supabase = getSupabaseClient();
  if (isSupabaseConfigured && supabase) {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  }

  if (orderIdOrNumber) {
    const guestEntry = getGuestReceiptEntry(orderIdOrNumber);
    if (guestEntry?.guestAccessToken) {
      headers['x-guest-token'] = guestEntry.guestAccessToken;
    }
  }

  return headers;
}

async function parseApiJson<T>(response: Response, defaultError: string): Promise<T> {
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message =
      typeof payload?.error === 'string' && payload.error.trim()
        ? payload.error
        : defaultError;
    throw new Error(message);
  }
  return payload as T;
}

export async function fetchPaymentConfig(): Promise<PaymentPublicConfig> {
  const response = await fetch('/api/payments/config', {
    method: 'GET',
    headers: { Accept: 'application/json' },
  });
  return parseApiJson<PaymentPublicConfig>(
    response,
    'Unable to retrieve payment gateway configuration.',
  );
}

export async function initializeOrderPayment(params: {
  orderId: string;
  attemptKey?: string;
}): Promise<InitializePaymentResponse> {
  const headers = await buildPaymentAuthHeaders(params.orderId);
  const response = await fetch('/api/payments/initialize', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      orderId: params.orderId,
      attemptKey: params.attemptKey || 'initial',
    }),
  });
  return parseApiJson<InitializePaymentResponse>(
    response,
    'Failed to initialize payment checkout session.',
  );
}

export async function verifyOrderPayment(params: {
  orderId: string;
  reference: string;
  sessionId?: string | null;
  cancelled?: boolean;
}): Promise<VerifiedPaymentResponse> {
  const headers = await buildPaymentAuthHeaders(params.orderId);
  const response = await fetch('/api/payments/verify', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      orderId: params.orderId,
      reference: params.reference,
      sessionId: params.sessionId || undefined,
      cancelled: Boolean(params.cancelled),
    }),
  });
  return parseApiJson<VerifiedPaymentResponse>(
    response,
    'Unable to verify payment status with the server.',
  );
}

export async function fetchSandboxPaymentSession(
  orderId: string,
  reference: string,
): Promise<SandboxSessionView> {
  const headers = await buildPaymentAuthHeaders(orderId);
  const query = new URLSearchParams({ orderId, reference }).toString();
  const response = await fetch(`/api/payments/sandbox/session?${query}`, {
    method: 'GET',
    headers,
  });
  return parseApiJson<SandboxSessionView>(
    response,
    'Unable to load sandbox payment session.',
  );
}

export async function completeSandboxPayment(params: {
  orderId: string;
  reference: string;
  outcome: 'paid' | 'failed' | 'cancelled';
  failureReason?: string;
}): Promise<{ status: string; redirectUrl: string }> {
  const headers = await buildPaymentAuthHeaders(params.orderId);
  const response = await fetch('/api/payments/sandbox/complete', {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });
  return parseApiJson<{ status: string; redirectUrl: string }>(
    response,
    'Unable to complete sandbox payment action.',
  );
}
