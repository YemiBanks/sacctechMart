import { PaystackPaymentProvider } from './paystackProvider';
import { sandboxProviderInstance } from './sandboxProvider';
import type { PaymentProviderAdapter, PaymentProviderName } from './types';

const paystackProviderInstance = new PaystackPaymentProvider();

export function getActivePaymentCurrency(): string {
  return (
    process.env.PAYSTACK_CURRENCY?.trim() ||
    process.env.PAYMENT_CURRENCY?.trim() ||
    'USD'
  ).toUpperCase();
}

export function getActivePaymentProvider(): PaymentProviderAdapter {
  const configured = (process.env.PAYMENT_PROVIDER?.trim() || '').toLowerCase();
  const hasPaystackKey = Boolean(process.env.PAYSTACK_SECRET_KEY?.trim());

  if (configured === 'paystack') {
    if (!hasPaystackKey) {
      throw new Error(
        'PAYMENT_PROVIDER is set to "paystack", but PAYSTACK_SECRET_KEY is not configured.',
      );
    }
    return paystackProviderInstance;
  }

  if (configured === 'sandbox') {
    return sandboxProviderInstance;
  }

  // Default behavior: use Paystack automatically if PAYSTACK_SECRET_KEY is provided, otherwise Sandbox test mode
  return hasPaystackKey ? paystackProviderInstance : sandboxProviderInstance;
}

export function getProviderByName(name: PaymentProviderName): PaymentProviderAdapter {
  return name === 'paystack' ? paystackProviderInstance : sandboxProviderInstance;
}

export function getPaymentPublicConfig(): {
  provider: PaymentProviderName;
  mode: 'test' | 'live';
  currency: string;
  paystackConfigured: boolean;
} {
  const hasPaystackKey = Boolean(process.env.PAYSTACK_SECRET_KEY?.trim());
  const configured = (process.env.PAYMENT_PROVIDER?.trim() || '').toLowerCase();
  const currency = getActivePaymentCurrency();

  if (configured === 'paystack' || (!configured && hasPaystackKey)) {
    return {
      provider: 'paystack',
      mode: paystackProviderInstance.mode,
      currency,
      paystackConfigured: hasPaystackKey,
    };
  }

  return {
    provider: 'sandbox',
    mode: 'test',
    currency,
    paystackConfigured: hasPaystackKey,
  };
}
