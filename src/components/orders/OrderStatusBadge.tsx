import React from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  RotateCcw,
  Truck,
  XCircle,
} from 'lucide-react';
import type { OrderStatus, PaymentStatus } from '../../types/store';

export function OrderStatusLabel({ status }: { status: OrderStatus }) {
  const config: Record<
    OrderStatus,
    { label: string; className: string; icon: React.ReactNode }
  > = {
    pending: {
      label: 'Pending',
      className: 'text-warning',
      icon: <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />,
    },
    confirmed: {
      label: 'Confirmed',
      className: 'text-accent',
      icon: <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />,
    },
    processing: {
      label: 'Processing',
      className: 'text-warning',
      icon: <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />,
    },
    shipped: {
      label: 'Shipped',
      className: 'text-accent',
      icon: <Truck className="h-4 w-4 shrink-0" aria-hidden="true" />,
    },
    delivered: {
      label: 'Delivered',
      className: 'text-success',
      icon: <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />,
    },
    cancelled: {
      label: 'Cancelled',
      className: 'text-danger',
      icon: <XCircle className="h-4 w-4 shrink-0" aria-hidden="true" />,
    },
  };

  const current = config[status] ?? config.pending;
  return (
    <span className={`inline-flex items-center gap-1.5 text-sm font-medium ${current.className}`}>
      {current.icon}
      <span>{current.label}</span>
    </span>
  );
}

export function PaymentStatusLabel({ status }: { status: PaymentStatus }) {
  const config: Record<
    PaymentStatus,
    { label: string; className: string; icon: React.ReactNode }
  > = {
    pending: {
      label: 'Payment Pending',
      className: 'text-ink-secondary',
      icon: <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />,
    },
    paid: {
      label: 'Paid',
      className: 'text-success',
      icon: <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />,
    },
    failed: {
      label: 'Payment Failed',
      className: 'text-danger',
      icon: <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />,
    },
    refunded: {
      label: 'Refunded',
      className: 'text-ink-muted',
      icon: <RotateCcw className="h-4 w-4 shrink-0" aria-hidden="true" />,
    },
  };

  const current = config[status] ?? config.pending;
  return (
    <span className={`inline-flex items-center gap-1.5 text-sm font-medium ${current.className}`}>
      {current.icon}
      <span>{current.label}</span>
    </span>
  );
}
