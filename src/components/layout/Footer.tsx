import React from 'react';
import { CATEGORIES } from '../../data/seedCatalog';
import { useRouter } from '../../context/RouterContext';

export function Footer() {
  const { navigate } = useRouter();

  const handleNav = (e: React.MouseEvent, to: string) => {
    e.preventDefault();
    navigate(to);
  };

  return (
    <footer className="border-t border-border bg-surface">
      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8 lg:py-16">
        <div className="grid grid-cols-1 gap-10 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-3">
            <a
              href="/"
              onClick={(e) => handleNav(e, '/')}
              className="inline-flex items-center gap-2 font-[family-name:var(--font-display)] text-lg font-bold tracking-tight text-ink"
            >
              <span
                aria-hidden="true"
                className="flex h-6 w-6 items-center justify-center rounded bg-ink text-xs font-bold text-white"
              >
                S
              </span>
              <span>SactechMart</span>
            </a>
            <p className="max-w-xs text-sm leading-relaxed text-ink-secondary">
              Precision workspace hardware, studio acoustics, and everyday carry engineered for
              reliable daily work.
            </p>
          </div>

          <div>
            <h3 className="text-sm font-semibold text-ink">Shop</h3>
            <ul className="mt-4 space-y-2.5 text-sm text-ink-secondary">
              <li>
                <a
                  href="/shop"
                  onClick={(e) => handleNav(e, '/shop')}
                  className="hover:text-ink transition-colors"
                >
                  All Products
                </a>
              </li>
              {CATEGORIES.map((category) => (
                <li key={category.id}>
                  <a
                    href={`/shop?category=${category.slug}`}
                    onClick={(e) => handleNav(e, `/shop?category=${category.slug}`)}
                    className="hover:text-ink transition-colors"
                  >
                    {category.name}
                  </a>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h3 className="text-sm font-semibold text-ink">Shopping & Orders</h3>
            <ul className="mt-4 space-y-2.5 text-sm text-ink-secondary">
              <li>
                <a
                  href="/cart"
                  onClick={(e) => handleNav(e, '/cart')}
                  className="hover:text-ink transition-colors"
                >
                  Shopping Cart
                </a>
              </li>
              <li>
                <a
                  href="/checkout"
                  onClick={(e) => handleNav(e, '/checkout')}
                  className="hover:text-ink transition-colors"
                >
                  Guest & Member Checkout
                </a>
              </li>
              <li>
                <a
                  href="/orders"
                  onClick={(e) => handleNav(e, '/orders')}
                  className="hover:text-ink transition-colors"
                >
                  Order Tracking & History
                </a>
              </li>
            </ul>
          </div>

          <div>
            <h3 className="text-sm font-semibold text-ink">Company & Account</h3>
            <ul className="mt-4 space-y-2.5 text-sm text-ink-secondary">
              <li>
                <a
                  href="/about"
                  onClick={(e) => handleNav(e, '/about')}
                  className="hover:text-ink transition-colors"
                >
                  About SactechMart
                </a>
              </li>
              <li>
                <a
                  href="/contact"
                  onClick={(e) => handleNav(e, '/contact')}
                  className="hover:text-ink transition-colors"
                >
                  Contact Support
                </a>
              </li>
              <li>
                <a
                  href="/profile"
                  onClick={(e) => handleNav(e, '/profile')}
                  className="hover:text-ink transition-colors"
                >
                  Profile Overview
                </a>
              </li>
              <li>
                <a
                  href="/login"
                  onClick={(e) => handleNav(e, '/login')}
                  className="hover:text-ink transition-colors"
                >
                  Sign In
                </a>
              </li>
              <li>
                <a
                  href="/register"
                  onClick={(e) => handleNav(e, '/register')}
                  className="hover:text-ink transition-colors"
                >
                  Create Account
                </a>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-12 flex flex-col gap-3 border-t border-border pt-6 text-xs text-ink-muted sm:flex-row sm:items-center sm:justify-between">
          <p>© {new Date().getFullYear()} SactechMart. All rights reserved.</p>
          <p>Free standard shipping on orders over $150 · 30-day hardware warranty returns</p>
        </div>
      </div>
    </footer>
  );
}
