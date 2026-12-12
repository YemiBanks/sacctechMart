import { AdminRoute } from './components/auth/AdminRoute';
import { ProtectedRoute } from './components/auth/ProtectedRoute';
import { AppLayout } from './components/layout/AppLayout';
import { Button } from './components/ui/Button';
import { EmptyState } from './components/ui/StateFeedback';
import { AuthProvider } from './context/AuthContext';
import { RouterProvider, useRouter } from './context/RouterContext';
import { StorefrontProvider } from './context/StorefrontContext';
import { AboutPage } from './pages/AboutPage';
import { AdminDashboardPage } from './pages/admin/AdminDashboardPage';
import { CartPage } from './pages/CartPage';
import { CheckoutPage } from './pages/CheckoutPage';
import { ContactPage } from './pages/ContactPage';
import { ForgotPasswordPage } from './pages/ForgotPasswordPage';
import { HomePage } from './pages/HomePage';
import { LoginPage } from './pages/LoginPage';
import { OrderDetailsPage } from './pages/OrderDetailsPage';
import { OrdersPage } from './pages/OrdersPage';
import { PaymentCallbackPage } from './pages/PaymentCallbackPage';
import { ProductDetailsPage } from './pages/ProductDetailsPage';
import { ProfilePage } from './pages/ProfilePage';
import { RegisterPage } from './pages/RegisterPage';
import { ResetPasswordPage } from './pages/ResetPasswordPage';
import { SandboxPaymentPage } from './pages/SandboxPaymentPage';
import { ShopPage } from './pages/ShopPage';

function PageSwitch() {
  const { pathname, navigate } = useRouter();
  const normalized = pathname === '/' ? '/' : pathname.replace(/\/+$/, '');

  if (normalized === '/') {
    return <HomePage />;
  }
  if (normalized === '/shop') {
    return <ShopPage />;
  }
  if (normalized.startsWith('/product/')) {
    const slug = normalized.replace('/product/', '');
    return <ProductDetailsPage slug={slug} />;
  }
  if (normalized === '/cart') {
    return <CartPage />;
  }
  if (normalized === '/checkout') {
    return <CheckoutPage />;
  }
  if (normalized === '/checkout/payment-callback') {
    return <PaymentCallbackPage />;
  }
  if (normalized === '/payment/sandbox') {
    return <SandboxPaymentPage />;
  }
  if (normalized === '/login') {
    return <LoginPage />;
  }
  if (normalized === '/register') {
    return <RegisterPage />;
  }
  if (normalized === '/forgot-password') {
    return <ForgotPasswordPage />;
  }
  if (normalized === '/reset-password') {
    return <ResetPasswordPage />;
  }
  if (normalized === '/profile') {
    return (
      <ProtectedRoute>
        <ProfilePage />
      </ProtectedRoute>
    );
  }
  if (normalized === '/orders') {
    return (
      <ProtectedRoute>
        <OrdersPage />
      </ProtectedRoute>
    );
  }
  if (normalized.startsWith('/orders/')) {
    const orderId = normalized.replace('/orders/', '');
    return <OrderDetailsPage orderId={orderId} />;
  }
  if (normalized === '/about') {
    return <AboutPage />;
  }
  if (normalized === '/contact') {
    return <ContactPage />;
  }
  if (normalized === '/admin' || normalized.startsWith('/admin/')) {
    return (
      <AdminRoute>
        <AdminDashboardPage />
      </AdminRoute>
    );
  }

  return (
    <div className="mx-auto max-w-3xl px-4 py-16 sm:px-6 lg:px-8">
      <EmptyState
        title="Page not found"
        description="The page you requested does not exist on SactechMart."
        action={
          <Button variant="primary" onClick={() => navigate('/')}>
            Return Home
          </Button>
        }
      />
    </div>
  );
}

export default function App() {
  return (
    <RouterProvider>
      <AuthProvider>
        <StorefrontProvider>
          <AppLayout>
            <PageSwitch />
          </AppLayout>
        </StorefrontProvider>
      </AuthProvider>
    </RouterProvider>
  );
}
