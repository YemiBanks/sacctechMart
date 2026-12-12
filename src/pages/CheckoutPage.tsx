import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  CreditCard,
  Lock,
  RefreshCw,
  ShieldCheck,
  Truck,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useRouter } from '../context/RouterContext';
import { useStorefront } from '../context/StorefrontContext';
import {
  fetchPaymentConfig,
  initializeOrderPayment,
  type PaymentPublicConfig,
} from '../services/paymentService';
import type { CheckoutCustomerInput, CheckoutPaymentMethod, OrderRecord } from '../types/store';
import { formatCurrency, formatShortDate } from '../utils/format';
import { mapCheckoutRpcErrorMessage, validateCheckoutCustomerInput } from '../utils/orderHelpers';
import { OrderStatusLabel, PaymentStatusLabel } from '../components/orders/OrderStatusBadge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Input, Select } from '../components/ui/Input';
import { SafeImage } from '../components/ui/SafeImage';
import { EmptyState, LoadingState } from '../components/ui/StateFeedback';

type CheckoutStep = 'details' | 'review';

function createIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `idem-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export function CheckoutPage() {
  const { navigate } = useRouter();
  const { user, profile, isAuthenticated } = useAuth();
  const {
    cartItems,
    cartCount,
    cartSubtotalCents,
    deliveryFeeCents,
    cartTotalCents,
    cartLoading,
    cartSyncing,
    refreshAndValidateCart,
    submitCheckoutOrder,
  } = useStorefront();

  const [step, setStep] = useState<CheckoutStep>('details');
  const [placedOrder, setPlacedOrder] = useState<OrderRecord | null>(null);
  const [pendingPaymentOrder, setPendingPaymentOrder] = useState<OrderRecord | null>(null);
  const [paymentConfig, setPaymentConfig] = useState<PaymentPublicConfig | null>(null);

  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [shippingName, setShippingName] = useState('');
  const [shippingAddress, setShippingAddress] = useState('');
  const [shippingCity, setShippingCity] = useState('');
  const [shippingState, setShippingState] = useState('');
  const [shippingPostalCode, setShippingPostalCode] = useState('');
  const [shippingCountry, setShippingCountry] = useState('United States');
  const [paymentMethod, setPaymentMethod] = useState<CheckoutPaymentMethod>('card_placeholder');

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [paymentInitError, setPaymentInitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const prefilledForUserRef = useRef<string | null>(null);
  const idempotencyKeyRef = useRef<string>(createIdempotencyKey());

  useEffect(() => {
    let mounted = true;
    fetchPaymentConfig()
      .then((cfg) => {
        if (mounted) setPaymentConfig(cfg);
      })
      .catch(() => {
        // Fallback label handled cleanly when config endpoint is unreachable
      });
    return () => {
      mounted = false;
    };
  }, []);

  // Reset idempotency key when cart items change so intentional new orders get a fresh key
  const cartSignature = useMemo(
    () => cartItems.map((i) => `${i.productId}:${i.quantity}`).join('|'),
    [cartItems],
  );
  useEffect(() => {
    idempotencyKeyRef.current = createIdempotencyKey();
  }, [cartSignature]);

  // Autofill profile details for registered users while keeping fields editable
  useEffect(() => {
    if (!isAuthenticated || !user) return;
    if (prefilledForUserRef.current === user.id) return;

    const fullName = [profile?.first_name, profile?.last_name]
      .filter((part): part is string => Boolean(part && part.trim()))
      .join(' ')
      .trim();

    if (user.email && !email) setEmail(user.email);
    if (fullName && !shippingName) setShippingName(fullName);
    if (profile?.phone && !phone) setPhone(profile.phone);

    if (profile || user.email) {
      prefilledForUserRef.current = user.id;
    }
  }, [email, isAuthenticated, phone, profile, shippingName, user]);

  const customerInput: CheckoutCustomerInput = {
    email,
    phone,
    shippingName,
    shippingAddress,
    shippingCity,
    shippingState,
    shippingPostalCode,
    shippingCountry,
    paymentMethod,
  };

  const handleContinueToReview = (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    const errors = validateCheckoutCustomerInput(customerInput);
    setFieldErrors(errors);
    if (Object.keys(errors).length === 0) {
      setStep('review');
      if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    }
  };

  const launchGatewayForOrder = async (order: OrderRecord, attemptKey: string) => {
    const initialized = await initializeOrderPayment({
      orderId: order.id,
      attemptKey,
    });

    if (initialized.checkoutUrl.startsWith('/') && !initialized.checkoutUrl.startsWith('//')) {
      navigate(initialized.checkoutUrl);
      return;
    }

    const parsed = new URL(initialized.checkoutUrl);
    if (
      parsed.protocol === 'https:' &&
      (parsed.hostname === 'checkout.paystack.com' || parsed.hostname.endsWith('.paystack.com'))
    ) {
      window.location.assign(parsed.toString());
      return;
    }

    throw new Error('Payment provider returned an untrusted checkout URL.');
  };

  const handlePlaceOrder = async () => {
    if (isSubmitting) return;
    if (!pendingPaymentOrder && cartItems.length === 0) return;

    if (!pendingPaymentOrder) {
      const errors = validateCheckoutCustomerInput(customerInput);
      if (Object.keys(errors).length > 0) {
        setFieldErrors(errors);
        setStep('details');
        return;
      }
    }

    setSubmitError(null);
    setPaymentInitError(null);
    setIsSubmitting(true);

    try {
      let targetOrder = pendingPaymentOrder;
      if (!targetOrder) {
        targetOrder = await submitCheckoutOrder(customerInput, idempotencyKeyRef.current);
      }

      if (customerInput.paymentMethod === 'cash_on_delivery') {
        setPlacedOrder(targetOrder);
        if (typeof window !== 'undefined') {
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
        return;
      }

      // Online payment flow: retain created pending order so initialization retries never duplicate orders
      setPendingPaymentOrder(targetOrder);
      try {
        const attemptKey = pendingPaymentOrder ? `retry_${Date.now()}` : 'initial';
        await launchGatewayForOrder(targetOrder, attemptKey);
      } catch (payErr) {
        setPaymentInitError(
          payErr instanceof Error
            ? payErr.message
            : 'Unable to connect to the payment provider.',
        );
      }
    } catch (err) {
      setSubmitError(mapCheckoutRpcErrorMessage(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  // Recovery screen if pending order was created but gateway initialization needs a retry
  if (pendingPaymentOrder && !placedOrder) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-12 sm:px-6 lg:px-8">
        <Card padding="lg">
          <div className="flex items-start gap-3.5 border-b border-border pb-6">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-warning-soft text-warning">
              <AlertTriangle className="h-6 w-6" aria-hidden="true" />
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-warning">
                Payment Required
              </p>
              <h1 className="mt-0.5 text-2xl font-bold tracking-tight text-ink">
                Complete payment for {pendingPaymentOrder.orderNumber}
              </h1>
              <p className="mt-1.5 text-sm text-ink-secondary">
                {paymentInitError ||
                  'Your pending order has been reserved. Continue to the payment gateway to complete authorization.'}
              </p>
            </div>
          </div>

          <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-b border-border pb-6">
            <div>
              <p className="text-xs text-ink-muted">Order Number</p>
              <p className="font-mono font-semibold text-ink">
                {pendingPaymentOrder.orderNumber}
              </p>
            </div>
            <div>
              <p className="text-xs text-ink-muted">Payment Status</p>
              <PaymentStatusLabel status={pendingPaymentOrder.paymentStatus} />
            </div>
            <div>
              <p className="text-xs text-ink-muted">Amount Due</p>
              <p className="font-mono text-lg font-bold tabular-nums text-ink">
                {formatCurrency(pendingPaymentOrder.totalCents)}
              </p>
            </div>
          </div>

          <div className="mt-6 flex flex-col gap-3 sm:flex-row">
            <Button
              variant="primary"
              size="lg"
              loading={isSubmitting}
              disabled={isSubmitting}
              onClick={() => void handlePlaceOrder()}
              leftIcon={<CreditCard className="h-4 w-4" />}
            >
              {isSubmitting ? 'Connecting to Gateway...' : 'Proceed to Payment'}
            </Button>
            <Button
              variant="outline"
              size="lg"
              onClick={() => navigate(`/orders/${pendingPaymentOrder.id}`)}
            >
              View Order
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  // Step 3: Confirmation Screen (rendered for Cash on Delivery)
  if (placedOrder) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6 lg:px-8 lg:py-14">
        <Card padding="lg">
          <div className="flex flex-col gap-4 border-b border-border pb-6 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex items-start gap-3.5">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-success-soft text-success">
                <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
              </div>
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-success">
                  Confirmation
                </p>
                <h1 className="mt-0.5 text-2xl font-bold tracking-tight text-ink sm:text-3xl">
                  Order placed successfully
                </h1>
                <p className="mt-1.5 text-sm text-ink-secondary">
                  Thank you, {placedOrder.customerName}. A confirmation receipt for{' '}
                  <span className="font-mono font-semibold text-ink">
                    {placedOrder.orderNumber}
                  </span>{' '}
                  has been recorded for {placedOrder.customerEmail}.
                </p>
              </div>
            </div>

            <div className="sm:text-right">
              <p className="text-xs text-ink-muted">Order Number</p>
              <p className="font-mono text-lg font-bold tabular-nums text-ink">
                {placedOrder.orderNumber}
              </p>
            </div>
          </div>

          <div className="mt-6 grid grid-cols-1 gap-4 border-b border-border pb-6 sm:grid-cols-3">
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-ink-muted">
                Order Status
              </p>
              <div className="mt-1.5">
                <OrderStatusLabel status={placedOrder.status} />
              </div>
            </div>
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-ink-muted">
                Payment Status
              </p>
              <div className="mt-1.5">
                <PaymentStatusLabel status={placedOrder.paymentStatus} />
              </div>
            </div>
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-ink-muted">
                Order Total
              </p>
              <p className="mt-1 font-mono text-lg font-bold tabular-nums text-ink">
                {formatCurrency(placedOrder.totalCents)}
              </p>
            </div>
          </div>

          <div className="mt-6 grid grid-cols-1 gap-8 md:grid-cols-12">
            <div className="md:col-span-7">
              <h2 className="text-base font-semibold text-ink">Order Summary</h2>
              <ul className="mt-3 divide-y divide-border text-sm">
                {placedOrder.items.map((item) => (
                  <li key={item.id} className="flex items-start justify-between gap-4 py-3">
                    <div>
                      <p className="font-medium text-ink">{item.name}</p>
                      <p className="mt-0.5 text-xs text-ink-muted">
                        {formatCurrency(item.unitPriceCents)} × {item.quantity}
                      </p>
                    </div>
                    <span className="font-mono font-semibold tabular-nums text-ink">
                      {formatCurrency(item.unitPriceCents * item.quantity)}
                    </span>
                  </li>
                ))}
              </ul>

              <dl className="mt-4 space-y-2 border-t border-border pt-4 text-sm">
                <div className="flex justify-between">
                  <dt className="text-ink-secondary">Subtotal</dt>
                  <dd className="font-mono tabular-nums text-ink">
                    {formatCurrency(placedOrder.subtotalCents)}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-ink-secondary">Delivery Fee</dt>
                  <dd className="font-mono tabular-nums text-ink">
                    {placedOrder.shippingCents === 0
                      ? 'Free'
                      : formatCurrency(placedOrder.shippingCents)}
                  </dd>
                </div>
                <div className="flex justify-between border-t border-border pt-2.5 text-base font-semibold text-ink">
                  <dt>Total</dt>
                  <dd className="font-mono tabular-nums">
                    {formatCurrency(placedOrder.totalCents)}
                  </dd>
                </div>
              </dl>
            </div>

            <div className="space-y-4 md:col-span-5">
              <div className="rounded-lg border border-border bg-surface-muted/50 p-4 text-sm">
                <h3 className="font-semibold text-ink">Delivery Details</h3>
                <div className="mt-2 space-y-1 text-ink-secondary">
                  <p className="font-medium text-ink">{placedOrder.customerName}</p>
                  <p>{placedOrder.shippingAddress.line1}</p>
                  <p>
                    {placedOrder.shippingAddress.city}, {placedOrder.shippingAddress.state}{' '}
                    {placedOrder.shippingAddress.postalCode}
                  </p>
                  <p>{placedOrder.shippingAddress.country}</p>
                  <p className="pt-2 text-xs text-ink-muted">
                    {placedOrder.customerEmail} · {placedOrder.customerPhone}
                  </p>
                  <p className="text-xs text-ink-muted">
                    Placed {formatShortDate(placedOrder.placedAt)}
                  </p>
                </div>
              </div>

              <div className="space-y-3">
                <Button
                  variant="primary"
                  size="lg"
                  fullWidth
                  onClick={() => navigate(`/orders/${placedOrder.id}`)}
                  rightIcon={<ArrowRight className="h-4 w-4" />}
                >
                  View Order
                </Button>
                <Button
                  variant="outline"
                  size="md"
                  fullWidth
                  onClick={() => navigate('/shop')}
                >
                  Continue Shopping
                </Button>
              </div>
            </div>
          </div>
        </Card>
      </div>
    );
  }

  if (cartLoading) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-14 sm:px-6 lg:px-8">
        <LoadingState
          label="Preparing checkout"
          description="Checking your shopping cart items and live stock availability."
        />
      </div>
    );
  }

  if (cartItems.length === 0) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-14 sm:px-6 lg:px-8">
        <EmptyState
          title="Your cart is empty"
          description="Add hardware products to your shopping cart before proceeding to checkout."
          action={
            <Button variant="primary" onClick={() => navigate('/shop')}>
              Return to Shop
            </Button>
          }
        />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8 lg:py-14">
      {/* Checkout Header & Step Indicator */}
      <div className="border-b border-border pb-6">
        <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
              Checkout
            </p>
            <h1 className="mt-1 text-3xl font-bold tracking-tight text-ink">
              {step === 'details' ? 'Customer & Delivery Information' : 'Order Review & Payment'}
            </h1>
            <p className="mt-1.5 text-sm text-ink-secondary">
              {isAuthenticated ? (
                'Signed in — your profile contact information has been prefilled and can be edited below.'
              ) : (
                <>
                  Checking out as a guest — no account required. Have an account?{' '}
                  <a
                    href="/login?redirect=%2Fcheckout"
                    onClick={(e) => {
                      e.preventDefault();
                      navigate('/login?redirect=%2Fcheckout');
                    }}
                    className="font-medium text-accent hover:underline"
                  >
                    Sign in
                  </a>
                  .
                </>
              )}
            </p>
          </div>

          <ol className="flex items-center gap-3 text-xs font-medium">
            <li className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setStep('details')}
                disabled={isSubmitting}
                className={[
                  'inline-flex min-h-[36px] items-center gap-2 rounded-lg px-3 py-1.5 transition-colors cursor-pointer',
                  step === 'details'
                    ? 'bg-ink text-white'
                    : 'bg-surface-muted text-ink hover:bg-border/60',
                ].join(' ')}
              >
                <span className="font-mono tabular-nums">1.</span>
                <span>Customer & Delivery</span>
              </button>
            </li>
            <span className="text-ink-muted" aria-hidden="true">
              /
            </span>
            <li className="flex items-center gap-2">
              <span
                className={[
                  'inline-flex min-h-[36px] items-center gap-2 rounded-lg px-3 py-1.5',
                  step === 'review' ? 'bg-ink text-white' : 'bg-surface-muted text-ink-muted',
                ].join(' ')}
              >
                <span className="font-mono tabular-nums">2.</span>
                <span>Review & Payment</span>
              </span>
            </li>
          </ol>
        </div>
      </div>

      {submitError && (
        <div
          role="alert"
          className="mt-6 flex flex-col gap-3 rounded-xl border border-danger/30 bg-danger-soft/60 p-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-danger" aria-hidden="true" />
            <div className="text-sm">
              <p className="font-semibold text-ink">Unable to place order</p>
              <p className="mt-0.5 text-ink-secondary">{submitError}</p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              loading={cartSyncing}
              onClick={() => {
                setSubmitError(null);
                void refreshAndValidateCart();
              }}
              leftIcon={<RefreshCw className="h-4 w-4" />}
            >
              Sync Cart Stock
            </Button>
          </div>
        </div>
      )}

      <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-12">
        {/* Main Left Column */}
        <div className="space-y-6 lg:col-span-7">
          {step === 'details' ? (
            <form onSubmit={handleContinueToReview} noValidate className="space-y-6">
              <Card padding="lg">
                <h2 className="text-lg font-semibold text-ink">Customer Contact</h2>
                <p className="mt-1 text-sm text-ink-secondary">
                  We send your order number and delivery updates here.
                </p>

                <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Input
                    label="Full Name"
                    autoComplete="name"
                    placeholder="Alex Rivera"
                    value={shippingName}
                    onChange={(e) => setShippingName(e.target.value)}
                    error={fieldErrors.shippingName}
                    required
                  />
                  <Input
                    label="Email Address"
                    type="email"
                    autoComplete="email"
                    placeholder="alex@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    error={fieldErrors.email}
                    required
                  />
                  <div className="sm:col-span-2">
                    <Input
                      label="Phone Number"
                      type="tel"
                      autoComplete="tel"
                      placeholder="+1 (415) 555-0192"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      error={fieldErrors.phone}
                      helperText="Used only by the carrier if delivery coordination is needed."
                      required
                    />
                  </div>
                </div>
              </Card>

              <Card padding="lg">
                <h2 className="text-lg font-semibold text-ink">Delivery Information</h2>
                <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <Input
                      label="Street Address"
                      autoComplete="street-address"
                      placeholder="420 Market Street, Suite 300"
                      value={shippingAddress}
                      onChange={(e) => setShippingAddress(e.target.value)}
                      error={fieldErrors.shippingAddress}
                      required
                    />
                  </div>
                  <Input
                    label="City"
                    autoComplete="address-level2"
                    placeholder="San Francisco"
                    value={shippingCity}
                    onChange={(e) => setShippingCity(e.target.value)}
                    error={fieldErrors.shippingCity}
                    required
                  />
                  <Input
                    label="State / Region"
                    autoComplete="address-level1"
                    placeholder="CA"
                    value={shippingState}
                    onChange={(e) => setShippingState(e.target.value)}
                    error={fieldErrors.shippingState}
                    required
                  />
                  <Input
                    label="Postal Code"
                    autoComplete="postal-code"
                    placeholder="94111"
                    value={shippingPostalCode}
                    onChange={(e) => setShippingPostalCode(e.target.value)}
                    error={fieldErrors.shippingPostalCode}
                    required
                  />
                  <Select
                    label="Country"
                    value={shippingCountry}
                    onChange={(e) => setShippingCountry(e.target.value)}
                    required
                  >
                    <option value="Nigeria">Nigeria</option>
                    <option value="United States">United States</option>
                    <option value="Canada">Canada</option>
                    <option value="United Kingdom">United Kingdom</option>
                    <option value="Germany">Germany</option>
                  </Select>
                </div>

                <div className="mt-6 flex flex-col-reverse gap-3 border-t border-border pt-6 sm:flex-row sm:items-center sm:justify-between">
                  <Button
                    type="button"
                    variant="ghost"
                    size="md"
                    onClick={() => navigate('/cart')}
                    leftIcon={<ArrowLeft className="h-4 w-4" />}
                  >
                    Return to Cart
                  </Button>
                  <Button
                    type="submit"
                    variant="primary"
                    size="lg"
                    rightIcon={<ArrowRight className="h-4 w-4" />}
                  >
                    Continue to Order Review
                  </Button>
                </div>
              </Card>
            </form>
          ) : (
            <div className="space-y-6">
              {/* Shipping & Contact Summary */}
              <Card padding="md">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <h2 className="text-base font-semibold text-ink">
                      Customer & Delivery Details
                    </h2>
                    <div className="mt-2 space-y-1 text-sm text-ink-secondary">
                      <p className="font-medium text-ink">
                        {shippingName} · {phone}
                      </p>
                      <p>{email}</p>
                      <p>
                        {shippingAddress}, {shippingCity}, {shippingState} {shippingPostalCode},{' '}
                        {shippingCountry}
                      </p>
                    </div>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={isSubmitting}
                    onClick={() => setStep('details')}
                  >
                    Edit Details
                  </Button>
                </div>
              </Card>

              {/* Itemized Review */}
              <Card padding="lg">
                <h2 className="text-lg font-semibold text-ink">Review Items</h2>
                <ul className="mt-4 divide-y divide-border">
                  {cartItems.map((item) => (
                    <li
                      key={`${item.productId}-${item.variant}`}
                      className="flex items-center gap-4 py-4 first:pt-0 last:pb-0"
                    >
                      <div className="h-16 w-20 shrink-0 overflow-hidden rounded-lg bg-surface-muted">
                        <SafeImage
                          src={item.imageUrl}
                          alt={item.name}
                          fallbackTitle={item.name}
                          className="h-full w-full object-cover"
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium text-ink">{item.name}</p>
                        <p className="mt-0.5 text-xs text-ink-muted">
                          {item.variant} · {formatCurrency(item.priceCents)} each · Qty{' '}
                          {item.quantity}
                        </p>
                      </div>
                      <span className="font-mono text-sm font-semibold tabular-nums text-ink">
                        {formatCurrency(item.priceCents * item.quantity)}
                      </span>
                    </li>
                  ))}
                </ul>
              </Card>

              {/* Modular Online Payment / Delivery Settlement Selection */}
              <Card padding="lg">
                <h2 className="text-lg font-semibold text-ink">Payment Method</h2>
                <p className="mt-1 text-sm text-ink-secondary">
                  Select how you would like to settle this order. Payment verification executes
                  strictly on the server after checkout.
                </p>

                <div className="mt-4 space-y-3" role="radiogroup" aria-label="Payment method">
                  <button
                    type="button"
                    role="radio"
                    aria-checked={paymentMethod === 'card_placeholder'}
                    disabled={isSubmitting}
                    onClick={() => setPaymentMethod('card_placeholder')}
                    className={[
                      'flex w-full items-start gap-3.5 rounded-xl border p-4 text-left transition-colors cursor-pointer',
                      paymentMethod === 'card_placeholder'
                        ? 'border-accent bg-accent-soft/40'
                        : 'border-border bg-surface hover:bg-surface-muted/60',
                    ].join(' ')}
                  >
                    <CreditCard
                      className={`mt-0.5 h-5 w-5 shrink-0 ${
                        paymentMethod === 'card_placeholder' ? 'text-accent' : 'text-ink-muted'
                      }`}
                      aria-hidden="true"
                    />
                    <div className="flex-1">
                      <p className="text-sm font-semibold text-ink">
                        Online Card Checkout (
                        {paymentConfig?.provider === 'paystack'
                          ? 'Paystack Hosted Checkout'
                          : 'Sandbox Test Gateway'}
                        )
                      </p>
                      <p className="mt-0.5 text-xs text-ink-secondary">
                        Creates your pending order and redirects to{' '}
                        {paymentConfig?.provider === 'paystack'
                          ? 'Paystack Checkout'
                          : 'the SactechMart Sandbox Test Gateway'}{' '}
                        ({paymentConfig?.mode === 'live' ? 'Live' : 'Test Mode'}). Order status
                        moves to Processing after server verification confirms payment.
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    role="radio"
                    aria-checked={paymentMethod === 'cash_on_delivery'}
                    disabled={isSubmitting}
                    onClick={() => setPaymentMethod('cash_on_delivery')}
                    className={[
                      'flex w-full items-start gap-3.5 rounded-xl border p-4 text-left transition-colors cursor-pointer',
                      paymentMethod === 'cash_on_delivery'
                        ? 'border-accent bg-accent-soft/40'
                        : 'border-border bg-surface hover:bg-surface-muted/60',
                    ].join(' ')}
                  >
                    <Truck
                      className={`mt-0.5 h-5 w-5 shrink-0 ${
                        paymentMethod === 'cash_on_delivery' ? 'text-accent' : 'text-ink-muted'
                      }`}
                      aria-hidden="true"
                    />
                    <div className="flex-1">
                      <p className="text-sm font-semibold text-ink">Pay on Delivery</p>
                      <p className="mt-0.5 text-xs text-ink-secondary">
                        Settle via card or cash upon courier delivery. Payment status remains
                        Pending until collected.
                      </p>
                    </div>
                  </button>
                </div>

                <div className="mt-6 flex flex-col-reverse gap-3 border-t border-border pt-6 sm:flex-row sm:items-center sm:justify-between">
                  <Button
                    type="button"
                    variant="ghost"
                    size="md"
                    disabled={isSubmitting}
                    onClick={() => setStep('details')}
                    leftIcon={<ArrowLeft className="h-4 w-4" />}
                  >
                    Back to Details
                  </Button>
                  <Button
                    type="button"
                    variant="primary"
                    size="lg"
                    loading={isSubmitting}
                    disabled={isSubmitting}
                    onClick={() => void handlePlaceOrder()}
                    leftIcon={<Lock className="h-4 w-4" />}
                  >
                    {isSubmitting
                      ? 'Preparing Order...'
                      : paymentMethod === 'card_placeholder'
                        ? 'Proceed to Payment'
                        : 'Place Order'}
                  </Button>
                </div>
              </Card>
            </div>
          )}
        </div>

        {/* Sticky Order Summary Sidebar */}
        <div className="lg:col-span-5">
          <Card padding="lg" className="lg:sticky lg:top-24">
            <h2 className="text-lg font-semibold text-ink">
              Order Summary ({cartCount} {cartCount === 1 ? 'item' : 'items'})
            </h2>

            <ul className="mt-4 divide-y divide-border text-sm">
              {cartItems.map((item) => (
                <li
                  key={`${item.productId}-${item.variant}`}
                  className="flex items-center justify-between gap-4 py-3"
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium text-ink">{item.name}</p>
                    <p className="text-xs text-ink-muted">
                      {item.variant} · {formatCurrency(item.priceCents)} × {item.quantity}
                    </p>
                  </div>
                  <span className="font-mono font-medium tabular-nums text-ink">
                    {formatCurrency(item.priceCents * item.quantity)}
                  </span>
                </li>
              ))}
            </ul>

            <dl className="mt-4 space-y-2.5 border-t border-border pt-4 text-sm">
              <div className="flex justify-between">
                <dt className="text-ink-secondary">Subtotal</dt>
                <dd className="font-mono tabular-nums text-ink">
                  {formatCurrency(cartSubtotalCents)}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-ink-secondary">Delivery Fee</dt>
                <dd className="font-mono tabular-nums text-ink">
                  {deliveryFeeCents === 0 ? 'Free' : formatCurrency(deliveryFeeCents)}
                </dd>
              </div>
              <div className="flex justify-between border-t border-border pt-3 text-base font-semibold text-ink">
                <dt>Total</dt>
                <dd className="font-mono tabular-nums">{formatCurrency(cartTotalCents)}</dd>
              </div>
            </dl>

            <div className="mt-4 flex items-start gap-2.5 rounded-lg border border-border bg-surface-muted/50 p-3 text-xs text-ink-secondary">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
              <p>
                Final product prices, inventory availability, delivery fee, and order total are
                verified and computed server-side at order creation and payment callback.
              </p>
            </div>

            {step === 'review' && (
              <div className="mt-5">
                <Button
                  type="button"
                  variant="primary"
                  size="lg"
                  fullWidth
                  loading={isSubmitting}
                  disabled={isSubmitting}
                  onClick={() => void handlePlaceOrder()}
                  leftIcon={<Lock className="h-4 w-4" />}
                >
                  {isSubmitting
                    ? 'Preparing Order...'
                    : paymentMethod === 'card_placeholder'
                      ? 'Proceed to Payment'
                      : 'Place Order'}
                </Button>
              </div>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
