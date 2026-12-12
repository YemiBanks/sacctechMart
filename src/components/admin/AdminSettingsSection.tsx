import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, ShieldCheck } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { Input } from '../ui/Input';

export function AdminSettingsSection() {
  const { user, profile, saveProfile } = useAuth();
  const [firstName, setFirstName] = useState(profile?.first_name ?? '');
  const [lastName, setLastName] = useState(profile?.last_name ?? '');
  const [phone, setPhone] = useState(profile?.phone ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    setFirstName(profile?.first_name ?? '');
    setLastName(profile?.last_name ?? '');
    setPhone(profile?.phone ?? '');
  }, [profile]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setError(null);
    setSaved(false);

    if (!firstName.trim() || !lastName.trim()) {
      setError('First name and last name are required.');
      return;
    }

    setSaving(true);
    try {
      await saveProfile({
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        phone: phone.trim(),
        avatarUrl: profile?.avatar_url ?? '',
      });
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save profile settings.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold text-ink">Admin Profile & Store Settings</h2>
        <p className="text-sm text-ink-secondary">
          Manage your administrator account details and verify platform security boundaries.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Card padding="lg" className="lg:col-span-7">
          <h3 className="text-base font-semibold text-ink">Administrator Profile</h3>
          <p className="mt-1 text-xs text-ink-muted">
            Updates sync with your verified Supabase Auth profile record.
          </p>

          {error && (
            <div
              role="alert"
              className="mt-4 flex items-start gap-2 rounded-lg border border-danger/30 bg-danger-soft p-3 text-xs text-ink"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-danger" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          {saved && (
            <div
              role="status"
              className="mt-4 flex items-start gap-2 rounded-lg border border-success/30 bg-success-soft p-3 text-xs text-ink"
            >
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden="true" />
              <span>Administrator profile updated.</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-5 space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Input
                label="First Name"
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                disabled={saving}
                required
              />
              <Input
                label="Last Name"
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                disabled={saving}
                required
              />
            </div>

            <Input
              label="Administrator Email"
              value={user?.email ?? ''}
              disabled
              helperText="Role and email permissions are managed through Supabase Auth and PostgreSQL RLS."
            />

            <Input
              label="Phone Number"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              disabled={saving}
            />

            <Button type="submit" variant="primary" size="md" loading={saving} disabled={saving}>
              Save Profile Settings
            </Button>
          </form>
        </Card>

        <div className="space-y-6 lg:col-span-5">
          <Card padding="md">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent">
                <ShieldCheck className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <h3 className="text-base font-semibold text-ink">Security & Role Controls</h3>
                <p className="mt-1 text-sm text-ink-secondary">
                  Role assignments live in PostgreSQL (<code>profiles.role</code>) and are locked by{' '}
                  <code>trg_profiles_prevent_role_escalation</code> so customer accounts cannot
                  self-promote.
                </p>
              </div>
            </div>
          </Card>

          <Card padding="md">
            <h3 className="text-base font-semibold text-ink">Payment Configuration Status</h3>
            <p className="mt-1 text-sm leading-relaxed text-ink-secondary">
              Paystack payment keys remain optional in this phase. All order management, stock
              adjustments, and product updates operate independently of live payment processing.
            </p>
          </Card>
        </div>
      </div>
    </div>
  );
}
