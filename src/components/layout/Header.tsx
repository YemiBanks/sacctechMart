import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, Menu, Search, ShoppingBag, User, X } from 'lucide-react';
import { CATEGORIES } from '../../data/seedCatalog';
import { useAuth } from '../../context/AuthContext';
import { useRouter } from '../../context/RouterContext';
import { useStorefront } from '../../context/StorefrontContext';

interface HeaderProps {
  onOpenMobileMenu: () => void;
}

export function Header({ onOpenMobileMenu }: HeaderProps) {
  const { pathname, navigate } = useRouter();
  const { cartCount } = useStorefront();
  const { isAuthenticated, isAdmin, profile } = useAuth();

  const [categoriesOpen, setCategoriesOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const categoriesRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (categoriesRef.current && !categoriesRef.current.contains(event.target as Node)) {
        setCategoriesOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setCategoriesOpen(false);
        setSearchOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  useEffect(() => {
    if (searchOpen) {
      searchInputRef.current?.focus();
    }
  }, [searchOpen]);

  const handleLinkClick = (e: React.MouseEvent, to: string) => {
    e.preventDefault();
    setCategoriesOpen(false);
    setSearchOpen(false);
    navigate(to);
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = searchQuery.trim();
    setSearchOpen(false);
    navigate(trimmed ? `/shop?q=${encodeURIComponent(trimmed)}` : '/shop');
  };

  const navLinkClass = (active: boolean) =>
    [
      'text-sm font-medium whitespace-nowrap shrink-0 transition-colors py-1.5',
      active
        ? 'text-ink underline underline-offset-8 decoration-2 decoration-accent'
        : 'text-ink-secondary hover:text-ink',
    ].join(' ');

  return (
    <header className="sticky top-0 z-40 border-b border-border bg-surface/95 backdrop-blur-sm">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:gap-8 lg:px-8">
        {/* Left: Mobile Hamburger + Brand Logo */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            aria-label="Open navigation menu"
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-ink hover:bg-surface-muted md:hidden"
          >
            <Menu className="h-5 w-5" aria-hidden="true" />
          </button>

          <a
            href="/"
            onClick={(e) => handleLinkClick(e, '/')}
            className="inline-flex min-h-[44px] items-center gap-2.5 font-[family-name:var(--font-display)] text-lg font-bold tracking-tight text-ink whitespace-nowrap shrink-0"
          >
            <span
              aria-hidden="true"
              className="flex h-7 w-7 items-center justify-center rounded-md bg-ink text-xs font-bold text-white"
            >
              S
            </span>
            <span>SactechMart</span>
          </a>
        </div>

        {/* Center: Desktop Navigation */}
        <nav aria-label="Main navigation" className="hidden md:flex items-center gap-6 lg:gap-7">
          <a
            href="/"
            onClick={(e) => handleLinkClick(e, '/')}
            className={navLinkClass(pathname === '/')}
          >
            Home
          </a>
          <a
            href="/shop"
            onClick={(e) => handleLinkClick(e, '/shop')}
            className={navLinkClass(pathname === '/shop')}
          >
            Shop
          </a>

          <div className="relative" ref={categoriesRef}>
            <button
              type="button"
              aria-expanded={categoriesOpen}
              aria-haspopup="true"
              onClick={() => setCategoriesOpen((prev) => !prev)}
              className="inline-flex min-h-[40px] items-center gap-1 text-sm font-medium text-ink-secondary hover:text-ink whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>Categories</span>
              <ChevronDown
                className={`h-4 w-4 transition-transform duration-150 ${
                  categoriesOpen ? 'rotate-180' : ''
                }`}
                aria-hidden="true"
              />
            </button>

            {categoriesOpen && (
              <div
                role="menu"
                aria-label="Product categories"
                className="absolute left-0 top-full mt-2 w-64 rounded-xl border border-border bg-surface p-2 shadow-lg"
              >
                <a
                  href="/shop"
                  role="menuitem"
                  onClick={(e) => handleLinkClick(e, '/shop')}
                  className="block rounded-lg px-3 py-2.5 text-sm font-medium text-ink hover:bg-surface-muted"
                >
                  All Products
                </a>
                <div className="my-1 border-t border-border" />
                {CATEGORIES.map((category) => (
                  <a
                    key={category.id}
                    href={`/shop?category=${category.slug}`}
                    role="menuitem"
                    onClick={(e) => handleLinkClick(e, `/shop?category=${category.slug}`)}
                    className="block rounded-lg px-3 py-2 text-sm text-ink-secondary hover:bg-surface-muted hover:text-ink"
                  >
                    {category.name}
                  </a>
                ))}
              </div>
            )}
          </div>

          <a
            href="/about"
            onClick={(e) => handleLinkClick(e, '/about')}
            className={navLinkClass(pathname === '/about')}
          >
            About
          </a>
          <a
            href="/contact"
            onClick={(e) => handleLinkClick(e, '/contact')}
            className={navLinkClass(pathname === '/contact')}
          >
            Contact
          </a>
          {isAdmin && (
            <a
              href="/admin"
              onClick={(e) => handleLinkClick(e, '/admin')}
              className={navLinkClass(pathname.startsWith('/admin'))}
            >
              Admin
            </a>
          )}
        </nav>

        {/* Right: Search, Account (Desktop), Cart */}
        <div className="flex items-center gap-1 sm:gap-2 shrink-0">
          {/* Desktop inline search */}
          <form
            onSubmit={handleSearchSubmit}
            role="search"
            className="hidden lg:flex items-center relative"
          >
            <Search
              className="pointer-events-none absolute left-3 h-4 w-4 text-ink-muted"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search hardware..."
              aria-label="Search products"
              className="h-10 w-52 xl:w-64 rounded-lg border border-border-strong bg-canvas pl-9 pr-3 text-sm text-ink placeholder:text-ink-muted focus:border-accent focus:bg-surface focus:outline-none"
            />
          </form>

          {/* Mobile & Tablet Search toggle button */}
          <button
            type="button"
            onClick={() => setSearchOpen((prev) => !prev)}
            aria-label={searchOpen ? 'Close search' : 'Search products'}
            aria-expanded={searchOpen}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-lg px-2.5 text-sm font-medium text-ink-secondary hover:bg-surface-muted hover:text-ink lg:hidden cursor-pointer"
          >
            {searchOpen ? (
              <X className="h-5 w-5" aria-hidden="true" />
            ) : (
              <Search className="h-5 w-5" aria-hidden="true" />
            )}
            <span className="hidden md:inline">Search</span>
          </button>

          {/* Desktop Account link */}
          <a
            href={isAuthenticated ? '/profile' : '/login'}
            onClick={(e) => handleLinkClick(e, isAuthenticated ? '/profile' : '/login')}
            className="hidden md:inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-3 text-sm font-medium text-ink-secondary hover:bg-surface-muted hover:text-ink whitespace-nowrap shrink-0"
          >
            <User className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="max-w-[12ch] truncate">
              {isAuthenticated ? profile?.first_name || 'Account' : 'Account'}
            </span>
          </a>

          {/* Cart button (Desktop & Mobile) */}
          <a
            href="/cart"
            onClick={(e) => handleLinkClick(e, '/cart')}
            aria-label={`Shopping cart with ${cartCount} ${cartCount === 1 ? 'item' : 'items'}`}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-ink px-3.5 py-2 text-sm font-medium text-white hover:bg-slate-800 whitespace-nowrap shrink-0 transition-colors"
          >
            <ShoppingBag className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="hidden sm:inline">Cart</span>
            <span className="font-mono text-xs font-semibold tabular-nums text-slate-200">
              ({cartCount})
            </span>
          </a>
        </div>
      </div>

      {/* Expandable Search Drawer for Mobile & Tablet */}
      {searchOpen && (
        <div className="border-t border-border bg-surface px-4 py-3 lg:hidden">
          <form onSubmit={handleSearchSubmit} role="search" className="mx-auto flex max-w-7xl gap-2">
            <div className="relative flex-1">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted"
                aria-hidden="true"
              />
              <input
                ref={searchInputRef}
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search headphones, keyboards, docks..."
                aria-label="Search SactechMart catalog"
                className="min-h-[44px] w-full rounded-lg border border-border-strong bg-canvas pl-10 pr-3 text-sm text-ink placeholder:text-ink-muted focus:border-accent focus:bg-surface focus:outline-none"
              />
            </div>
            <button
              type="submit"
              className="min-h-[44px] rounded-lg bg-accent px-4 text-sm font-medium text-white hover:bg-accent-hover whitespace-nowrap shrink-0 cursor-pointer"
            >
              Search
            </button>
          </form>
        </div>
      )}
    </header>
  );
}
