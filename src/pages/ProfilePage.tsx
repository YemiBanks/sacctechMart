import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  LogOut,
  Package,
  Phone,
  ShoppingBag,
  User,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useRouter } from '../context/RouterContext';
import { useStorefront } from '../context/StorefrontContext';
import { formatShortDate } from '../utils/format';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Input } from '../components/ui/Input';

export function ProfilePage() {
  const { navigate } = useRouter();
  const { user, profile, isAdmin, saveProfile, signOut } = useAuth();
  const { orders, cartCount } = useStorefront();

  const [firstName, setFirstName] = useState(profile?.first_name ?? '');
  const [lastName, setLastName] = useState(profile?.last_name ?? '');
  const [phone, setPhone] = useState(profile?.phone ?? '');
  const [avatarUrl, setAvatarUrl] = useState(profile?.avatar_url ?? '');

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);

  useEffect(() => {
    setFirstName(profile?.first_name ?? '');
    setLastName(profile?.last_name ?? '');
    setPhone(profile?.phone ?? '');
    setAvatarUrl(profile?.avatar_url ?? '');
  }, [profile]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;

    setSaveError(null);
    setSaveSuccess(false);

    const nextErrors: Record<string, string> = {};
    if (!firstName.trim()) {
      nextErrors.firstName = 'First name is required.';
    }
    if (!lastName.trim()) {
      nextErrors.lastName = 'Last name is required.';
    }
    const cleanPhone = phone.trim();
    if (cleanPhone && (cleanPhone.length < 7 || cleanPhone.length > 32)) {
      nextErrors.phone = 'Phone number must be between 7 and 32 characters.';
    }
    const cleanAvatar = avatarUrl.trim();
    if (cleanAvatar && !/^https?:\/\/.+/i.test(cleanAvatar)) {
      nextErrors.avatarUrl = 'Avatar URL must start with http:// or https://.';
    }

    setFieldErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setIsSaving(true);
    try {
      await saveProfile({
        firstName,
        lastName,
        phone: cleanPhone,
        avatarUrl: cleanAvatar,
      });
      setSaveSuccess(true);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Unable to update profile.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleSignOut = async () => {
    if (isSigningOut) return;
    setIsSigningOut(true);
    try {
      await signOut();
      navigate('/login');
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Unable to sign out.');
      setIsSigningOut(false);
    }
  };

  return (
    <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6 lg:px-8 lg:py-14">
      <div className="flex flex-col gap-4 border-b border-border pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">Account</p>
          <h1 className="mt-1 text-3xl font-bold tracking-tight text-ink">
            {profile?.first_name
              ? `Welcome, ${profile.first_name}`
              : 'Customer Profile'}
          </h1>
          <p className="mt-1 text-sm text-ink-secondary">
            Manage your personal contact information, account security, and order activity.
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          loading={isSigningOut}
          disabled={isSigningOut}
          onClick={handleSignOut}
          leftIcon={<LogOut className="h-4 w-4" />}
        >
          {isSigningOut ? 'Signing Out...' : 'Sign Out'}
        </Button>
      </div>

      <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-12">
        {/* Editable Profile Form */}
        <div className="lg:col-span-7">
          <Card padding="lg">
            <h2 className="text-lg font-semibold text-ink">Profile Information</h2>
            <p className="mt-1 text-sm text-ink-secondary">
              Update your name, contact phone, and avatar image URL.
            </p>

            {saveError && (
              <div
                role="alert"
                className="mt-5 flex items-start gap-2.5 rounded-lg border border-danger/30 bg-danger-soft p-3 text-xs text-ink"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-danger" aria-hidden="true" />
                <span>{saveError}</span>
              </div>
            )}

            {saveSuccess && (
              <div
                role="status"
                className="mt-5 flex items-start gap-2.5 rounded-lg border border-success/30 bg-success-soft p-3 text-xs text-ink"
              >
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden="true" />
                <span>Your profile information has been saved.</span>
              </div>
            )}

            <form onSubmit={handleSaveProfile} noValidate className="mt-6 space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Input
                  label="First Name"
                  autoComplete="given-name"
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  error={fieldErrors.firstName}
                  disabled={isSaving}
                  required
                />
                <Input
                  label="Last Name"
                  autoComplete="family-name"
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                  error={fieldErrors.lastName}
                  disabled={isSaving}
                  required
                />
              </div>

              <Input
                label="Email Address"
                type="email"
                value={user?.email ?? ''}
                disabled
                helperText="Account email is managed through Supabase Authentication."
              />

              <Input
                label="Phone Number"
                type="tel"
                autoComplete="tel"
                placeholder="+1 (415) 555-0192"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                error={fieldErrors.phone}
                leftAddon={<Phone className="h-4 w-4" />}
                disabled={isSaving}
              />

              <Input
                label="Avatar URL (Optional)"
                type="url"
                placeholder="https://example.com/avatar.jpg"
                value={avatarUrl}
                onChange={(e) => setAvatarUrl(e.target.value)}
                error={fieldErrors.avatarUrl}
                disabled={isSaving}
              />

              <div className="pt-2">
                <Button
                  type="submit"
                  variant="primary"
                  size="md"
                  loading={isSaving}
                  disabled={isSaving}
                >
                  {isSaving ? 'Saving Changes...' : 'Save Changes'}
                </Button>
              </div>
            </form>
          </Card>
        </div>

        {/* Account Summary & Quick Navigation */}
        <div className="space-y-6 lg:col-span-5">
          <Card padding="md">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-surface-muted text-ink overflow-hidden">
                {profile?.avatar_url && /^https?:\/\//i.test(profile.avatar_url.trim()) ? (
                  <img
                    src={profile.avatar_url.trim()}
                    alt={`${firstName || 'Customer'} avatar`}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <User className="h-5 w-5" aria-hidden="true" />
                )}
              </div>
              <div>
                <h2 className="text-base font-semibold text-ink">Account Status</h2>
                <p className="text-xs text-ink-muted">Verified Supabase Session</p>
              </div>
            </div>
            <dl className="mt-4 space-y-2 border-t border-border pt-4 text-sm">
              <div className="flex justify-between gap-2">
                <dt className="text-ink-muted">Role</dt>
                <dd className="font-medium capitalize text-ink">{profile?.role ?? 'customer'}</dd>
              </div>
              {profile?.created_at && (
                <div className="flex justify-between gap-2">
                  <dt className="text-ink-muted">Member Since</dt>
                  <dd className="font-medium text-ink">{formatShortDate(profile.created_at)}</dd>
                </div>
              )}
            </dl>
            {isAdmin && (
              <div className="mt-4 border-t border-border pt-4">
                <Button variant="secondary" size="sm" fullWidth onClick={() => navigate('/admin')}>
                  Open Admin Dashboard
                </Button>
              </div>
            )}
          </Card>

          <Card padding="md">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-surface-muted text-ink">
                <Package className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-ink">Orders</h2>
                <p className="text-xs text-ink-muted tabular-nums">
                  {orders.length} recent records
                </p>
              </div>
            </div>
            <p className="mt-3 text-sm text-ink-secondary">
              Track shipments, review past purchases, and inspect itemized receipts.
            </p>
            <div className="mt-4">
              <Button variant="outline" size="sm" fullWidth onClick={() => navigate('/orders')}>
                View Orders
              </Button>
            </div>
          </Card>

          <Card padding="md">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-surface-muted text-ink">
                <ShoppingBag className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-ink">Active Cart</h2>
                <p className="text-xs text-ink-muted tabular-nums">
                  {cartCount} {cartCount === 1 ? 'item' : 'items'} in bag
                </p>
              </div>
            </div>
            <div className="mt-4">
              <Button variant="primary" size="sm" fullWidth onClick={() => navigate('/cart')}>
                Open Cart
              </Button>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
