import React, { useEffect, useState } from 'react';
import { CheckCircle2, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useStorefront } from '../../context/StorefrontContext';
import { useRouter } from '../../context/RouterContext';
import { Footer } from './Footer';
import { Header } from './Header';
import { MobileNav } from './MobileNav';

export function AppLayout({ children }: { children: React.ReactNode }) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const { lastAddedMessage, clearLastAddedMessage } = useStorefront();
  const { pathname, navigate } = useRouter();
  const { isAdmin, loading: authLoading } = useAuth();

  const isAdminWorkspace =
    !authLoading &&
    isAdmin &&
    (pathname === '/admin' || pathname.startsWith('/admin/'));

  useEffect(() => {
    if (!lastAddedMessage) return;
    const timer = window.setTimeout(clearLastAddedMessage, 3600);
    return () => window.clearTimeout(timer);
  }, [lastAddedMessage, clearLastAddedMessage]);

  if (isAdminWorkspace) {
    return (
      <div className="min-h-screen bg-canvas text-ink">
        {children}
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-canvas text-ink">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-accent focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-white"
      >
        Skip to main content
      </a>

      <Header onOpenMobileMenu={() => setMobileMenuOpen(true)} />
      <MobileNav open={mobileMenuOpen} onClose={() => setMobileMenuOpen(false)} />

      <main id="main-content" className="flex-1">
        {children}
      </main>

      <Footer />

      {lastAddedMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-4 right-4 z-50 flex max-w-sm items-center gap-3 rounded-xl border border-border bg-surface px-4 py-3 shadow-lg"
        >
          <CheckCircle2 className="h-5 w-5 shrink-0 text-success" aria-hidden="true" />
          <div className="min-w-0 flex-1 text-sm">
            <p className="truncate font-medium text-ink">{lastAddedMessage}</p>
            <button
              type="button"
              onClick={() => {
                clearLastAddedMessage();
                navigate('/cart');
              }}
              className="text-xs font-semibold text-accent hover:underline cursor-pointer"
            >
              View cart
            </button>
          </div>
          <button
            type="button"
            onClick={clearLastAddedMessage}
            aria-label="Dismiss notification"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-ink-muted hover:bg-surface-muted hover:text-ink cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}
