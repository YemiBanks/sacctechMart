import React, { useEffect } from 'react';
import { ShieldAlert } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useRouter } from '../../context/RouterContext';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { LoadingState } from '../ui/StateFeedback';

interface AdminRouteProps {
  children: React.ReactNode;
}

export function AdminRoute({ children }: AdminRouteProps) {
  const { isAuthenticated, isAdmin, loading, profile } = useAuth();
  const { pathname, navigate } = useRouter();

  useEffect(() => {
    if (!loading && !isAuthenticated) {
      navigate(`/login?redirect=${encodeURIComponent(pathname)}`);
    }
  }, [loading, isAuthenticated, pathname, navigate]);

  if (loading) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-20 sm:px-6 lg:px-8">
        <LoadingState
          label="Verifying administrator access"
          description="Checking your SactechMart session and database role permissions."
        />
      </div>
    );
  }

  if (!isAuthenticated) {
    return null;
  }

  if (!isAdmin) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16 sm:px-6 lg:py-24">
        <Card padding="lg" className="text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-danger-soft text-danger">
            <ShieldAlert className="h-6 w-6" aria-hidden="true" />
          </div>
          <p className="mt-5 text-xs font-medium tracking-wide text-ink-muted">
            Access Restricted · 403 Unauthorized
          </p>
          <h1 className="mt-2 text-2xl font-bold tracking-tight text-ink">
            Administrator access required
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-ink-secondary">
            Your signed-in account ({profile?.role || 'customer'}) does not have administrator
            permissions to inspect store operations, orders, inventory, or customer records.
          </p>
          <div className="mt-7 flex flex-col gap-3 sm:flex-row sm:justify-center">
            <Button variant="primary" onClick={() => navigate('/')}>
              Return to Storefront
            </Button>
            <Button variant="outline" onClick={() => navigate('/profile')}>
              Go to My Account
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  return <>{children}</>;
}
