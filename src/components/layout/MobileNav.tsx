import React, { useEffect } from 'react';
import { ChevronRight, LogOut, ShoppingBag, User, X } from 'lucide-react';
import { CATEGORIES } from '../../data/seedCatalog';
import { useAuth } from '../../context/AuthContext';
import { useRouter } from '../../context/RouterContext';
import { useStorefront } from '../../context/StorefrontContext';

interface MobileNavProps {
  open: boolean;
  onClose: () => void;
}

export function MobileNav({ open, onClose }: MobileNavProps) {
  const { pathname, navigate } = useRouter();
  const { cartCount } = useStorefront();
  const { isAuthenticated, isAdmin, profile, signOut } = useAuth();

  useEffect(() => {
    if (!open) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  const go = (to: string) => {
    onClose();
    navigate(to);
  };

  const itemClass = (active: boolean) =>
    [
      'flex min-h-[44px] w-full items-center justify-between rounded-lg px-3.5 py-2.5 text-left text-base font-medium transition-colors',
      active ? 'bg-accent-soft text-accent' : 'text-ink hover:bg-surface-muted',
    ].join(' ');

  return (
    <div
      className="fixed inset-0 z-50 md:hidden"
      role="dialog"
      aria-modal="true"
      aria-label="Mobile navigation menu"
    >
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-slate-900/40 backdrop-blur-[2px]"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Drawer Panel */}
      <nav className="relative flex h-full w-full max-w-xs flex-col bg-surface shadow-xl">
        <div className="flex h-16 items-center justify-between border-b border-border px-4">
          <span className="font-[family-name:var(--font-display)] text-lg font-bold tracking-tight text-ink">
            SactechMart
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close navigation menu"
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-ink-secondary hover:bg-surface-muted hover:text-ink"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-5 space-y-6">
          <div className="space-y-1">
            <button type="button" onClick={() => go('/')} className={itemClass(pathname === '/')}>
              <span>Home</span>
              <ChevronRight className="h-4 w-4 text-ink-muted" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => go('/shop')}
              className={itemClass(pathname === '/shop')}
            >
              <span>Shop All</span>
              <ChevronRight className="h-4 w-4 text-ink-muted" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => go('/about')}
              className={itemClass(pathname === '/about')}
            >
              <span>About</span>
              <ChevronRight className="h-4 w-4 text-ink-muted" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => go('/contact')}
              className={itemClass(pathname === '/contact')}
            >
              <span>Contact</span>
              <ChevronRight className="h-4 w-4 text-ink-muted" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => go('/cart')}
              className={itemClass(pathname === '/cart')}
            >
              <span className="inline-flex items-center gap-2">
                <ShoppingBag className="h-4 w-4" aria-hidden="true" />
                <span>Cart ({cartCount})</span>
              </span>
              <ChevronRight className="h-4 w-4 text-ink-muted" aria-hidden="true" />
            </button>
          </div>

          <div className="border-t border-border pt-5">
            <p className="px-3.5 text-xs font-semibold uppercase tracking-wider text-ink-muted">
              Categories
            </p>
            <div className="mt-2 space-y-1">
              {CATEGORIES.map((category) => (
                <button
                  key={category.id}
                  type="button"
                  onClick={() => go(`/shop?category=${category.slug}`)}
                  className="flex min-h-[44px] w-full items-center justify-between rounded-lg px-3.5 py-2 text-left text-sm font-medium text-ink-secondary hover:bg-surface-muted hover:text-ink"
                >
                  <span>{category.name}</span>
                  <ChevronRight className="h-4 w-4 text-ink-muted" aria-hidden="true" />
                </button>
              ))}
            </div>
          </div>

          <div className="border-t border-border pt-5">
            <p className="px-3.5 text-xs font-semibold uppercase tracking-wider text-ink-muted">
              Account & Orders
            </p>
            <div className="mt-2 space-y-1">
              {isAuthenticated ? (
                <>
                  <button
                    type="button"
                    onClick={() => go('/profile')}
                    className={itemClass(pathname === '/profile')}
                  >
                    <span className="inline-flex items-center gap-2">
                      <User className="h-4 w-4" aria-hidden="true" />
                      <span>{profile?.first_name ? `${profile.first_name}'s Profile` : 'Profile'}</span>
                    </span>
                    <ChevronRight className="h-4 w-4 text-ink-muted" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => go('/orders')}
                    className={itemClass(pathname.startsWith('/orders'))}
                  >
                    <span>Orders</span>
                    <ChevronRight className="h-4 w-4 text-ink-muted" aria-hidden="true" />
                  </button>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => go('/admin')}
                      className={itemClass(pathname.startsWith('/admin'))}
                    >
                      <span>Admin Dashboard</span>
                      <ChevronRight className="h-4 w-4 text-ink-muted" aria-hidden="true" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={async () => {
                      await signOut().catch(() => undefined);
                      go('/login');
                    }}
                    className="flex min-h-[44px] w-full items-center justify-between rounded-lg px-3.5 py-2.5 text-left text-base font-medium text-danger hover:bg-danger-soft transition-colors"
                  >
                    <span className="inline-flex items-center gap-2">
                      <LogOut className="h-4 w-4" aria-hidden="true" />
                      <span>Sign Out</span>
                    </span>
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => go('/login')}
                    className={itemClass(pathname === '/login')}
                  >
                    <span className="inline-flex items-center gap-2">
                      <User className="h-4 w-4" aria-hidden="true" />
                      <span>Sign In</span>
                    </span>
                    <ChevronRight className="h-4 w-4 text-ink-muted" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => go('/register')}
                    className={itemClass(pathname === '/register')}
                  >
                    <span>Create Account</span>
                    <ChevronRight className="h-4 w-4 text-ink-muted" aria-hidden="true" />
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      </nav>
    </div>
  );
}
