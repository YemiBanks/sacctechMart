import { useCallback, useEffect, useState } from 'react';
import {
  Boxes,
  FolderTree,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  Package,
  RefreshCw,
  Settings,
  ShoppingBag,
  Star,
  Store,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useRouter } from '../../context/RouterContext';
import { fetchAdminOverview } from '../../services/adminService';
import type { AdminOverviewData } from '../../types/store';
import { AdminCategoriesSection } from '../../components/admin/AdminCategoriesSection';
import { AdminCustomersSection } from '../../components/admin/AdminCustomersSection';
import { AdminInventorySection } from '../../components/admin/AdminInventorySection';
import { AdminMessagesSection } from '../../components/admin/AdminMessagesSection';
import { AdminOrdersSection } from '../../components/admin/AdminOrdersSection';
import { AdminOverviewSection } from '../../components/admin/AdminOverviewSection';
import { AdminProductsSection } from '../../components/admin/AdminProductsSection';
import { AdminReviewsSection } from '../../components/admin/AdminReviewsSection';
import { AdminSettingsSection } from '../../components/admin/AdminSettingsSection';
import { Button } from '../../components/ui/Button';

type AdminSectionKey =
  | 'dashboard'
  | 'products'
  | 'categories'
  | 'inventory'
  | 'orders'
  | 'customers'
  | 'reviews'
  | 'messages'
  | 'settings';

const NAV_ITEMS: Array<{
  key: AdminSectionKey;
  path: string;
  label: string;
  icon: typeof LayoutDashboard;
}> = [
  { key: 'dashboard', path: '/admin', label: 'Dashboard', icon: LayoutDashboard },
  { key: 'products', path: '/admin/products', label: 'Products', icon: Package },
  { key: 'categories', path: '/admin/categories', label: 'Categories', icon: FolderTree },
  { key: 'inventory', path: '/admin/inventory', label: 'Inventory', icon: Boxes },
  { key: 'orders', path: '/admin/orders', label: 'Orders', icon: ShoppingBag },
  { key: 'customers', path: '/admin/customers', label: 'Customers', icon: Users },
  { key: 'reviews', path: '/admin/reviews', label: 'Reviews', icon: Star },
  { key: 'messages', path: '/admin/messages', label: 'Messages', icon: MessageSquare },
  { key: 'settings', path: '/admin/settings', label: 'Settings', icon: Settings },
];

function resolveSectionFromPath(pathname: string): AdminSectionKey {
  const clean = pathname.replace(/\/+$/, '');
  const match = NAV_ITEMS.find((item) => item.path === clean);
  return match ? match.key : 'dashboard';
}

export function AdminDashboardPage() {
  const { pathname, navigate } = useRouter();
  const { user, profile, signOut } = useAuth();

  const activeSection = resolveSectionFromPath(pathname);
  const activeMeta = NAV_ITEMS.find((item) => item.key === activeSection) ?? NAV_ITEMS[0];

  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [overviewData, setOverviewData] = useState<AdminOverviewData | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(false);
  const [overviewError, setOverviewError] = useState<string | null>(null);
  const [signingOut, setSigningOut] = useState(false);

  const loadOverview = useCallback(async () => {
    setOverviewLoading(true);
    setOverviewError(null);
    try {
      const data = await fetchAdminOverview();
      setOverviewData(data);
    } catch (err) {
      setOverviewError(err instanceof Error ? err.message : 'Unable to load dashboard overview.');
    } finally {
      setOverviewLoading(false);
    }
  }, []);

  useEffect(() => {
    if (activeSection === 'dashboard') {
      void loadOverview();
    }
  }, [activeSection, loadOverview]);

  const goSection = (path: string) => {
    setMobileSidebarOpen(false);
    navigate(path);
  };

  const handleLogout = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await signOut();
      navigate('/login');
    } finally {
      setSigningOut(false);
    }
  };

  const sidebarContent = (
    <div className="flex h-full flex-col bg-surface">
      <div className="flex h-16 items-center justify-between border-b border-border px-5">
        <a
          href="/admin"
          onClick={(e) => {
            e.preventDefault();
            goSection('/admin');
          }}
          className="inline-flex items-center gap-2.5 font-[family-name:var(--font-display)] text-base font-bold tracking-tight text-ink whitespace-nowrap"
        >
          <span
            aria-hidden="true"
            className="flex h-7 w-7 items-center justify-center rounded-md bg-ink text-xs font-bold text-white"
          >
            S
          </span>
          <span>SactechMart Admin</span>
        </a>
        <button
          type="button"
          onClick={() => setMobileSidebarOpen(false)}
          aria-label="Close admin sidebar"
          className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-ink-muted hover:bg-surface-muted lg:hidden"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <nav aria-label="Admin navigation" className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = item.key === activeSection;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => goSection(item.path)}
              className={[
                'flex min-h-[42px] w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm font-medium transition-colors cursor-pointer whitespace-nowrap',
                isActive
                  ? 'bg-accent-soft text-accent'
                  : 'text-ink-secondary hover:bg-surface-muted hover:text-ink',
              ].join(' ')}
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="border-t border-border p-3 space-y-1.5">
        <button
          type="button"
          onClick={() => goSection('/')}
          className="flex min-h-[40px] w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm font-medium text-ink-secondary hover:bg-surface-muted hover:text-ink cursor-pointer"
        >
          <Store className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>View Storefront</span>
        </button>
        <button
          type="button"
          onClick={() => void handleLogout()}
          disabled={signingOut}
          className="flex min-h-[40px] w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm font-medium text-danger hover:bg-danger-soft cursor-pointer"
        >
          <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{signingOut ? 'Signing Out...' : 'Logout'}</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-canvas text-ink">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 border-r border-border bg-surface lg:block">
        <div className="sticky top-0 h-screen">{sidebarContent}</div>
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileSidebarOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Admin navigation menu"
        >
          <div
            className="fixed inset-0 bg-slate-900/40 backdrop-blur-[2px]"
            onClick={() => setMobileSidebarOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative h-full w-72 max-w-[85vw] border-r border-border bg-surface shadow-xl">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content Workspace */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-border bg-surface/95 px-4 backdrop-blur-sm sm:px-6 lg:px-8">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileSidebarOpen(true)}
              aria-label="Open admin navigation"
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-ink hover:bg-surface-muted lg:hidden"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>
            <div className="min-w-0">
              <p className="truncate text-xs text-ink-muted">
                SactechMart Admin / {activeMeta.label}
              </p>
              <h1 className="truncate text-base font-bold text-ink sm:text-lg">
                {activeMeta.label}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {activeSection === 'dashboard' && (
              <Button
                variant="outline"
                size="sm"
                leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
                loading={overviewLoading}
                onClick={() => void loadOverview()}
              >
                Refresh
              </Button>
            )}
            <div className="hidden text-right sm:block">
              <p className="text-xs font-semibold text-ink">
                {profile?.first_name
                  ? `${profile.first_name} ${profile.last_name || ''}`.trim()
                  : 'Administrator'}
              </p>
              <p className="text-[11px] text-ink-muted">{user?.email}</p>
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          {activeSection === 'dashboard' && (
            <AdminOverviewSection
              data={overviewData}
              loading={overviewLoading}
              error={overviewError}
              onRetry={loadOverview}
              onNavigateSection={goSection}
            />
          )}
          {activeSection === 'products' && <AdminProductsSection />}
          {activeSection === 'categories' && <AdminCategoriesSection />}
          {activeSection === 'inventory' && <AdminInventorySection />}
          {activeSection === 'orders' && <AdminOrdersSection />}
          {activeSection === 'customers' && <AdminCustomersSection />}
          {activeSection === 'reviews' && <AdminReviewsSection />}
          {activeSection === 'messages' && <AdminMessagesSection />}
          {activeSection === 'settings' && <AdminSettingsSection />}
        </main>
      </div>
    </div>
  );
}
