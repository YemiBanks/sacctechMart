import type { AuthError, Session, User } from '@supabase/supabase-js';
import { getSupabaseClient, isSupabaseConfigured } from '../lib/supabase';
import type { Database } from '../types/database';

export type ProfileRow = Database['public']['Tables']['profiles']['Row'];

export interface RegisterPayload {
  firstName: string;
  lastName: string;
  email: string;
  password: string;
}

export interface UpdateProfilePayload {
  firstName: string;
  lastName: string;
  phone: string;
  avatarUrl: string;
}

export function mapAuthErrorMessage(error: unknown, fallback: string): string {
  if (!error) return fallback;

  if (typeof error === 'object' && error !== null && 'message' in error) {
    const raw = String((error as AuthError | Error).message || '');
    const lower = raw.toLowerCase();

    if (lower.includes('failed to fetch') || lower.includes('network') || lower.includes('fetch')) {
      return 'Network error while contacting authentication service. Please check your connection and try again.';
    }
    if (lower.includes('invalid login credentials')) {
      return 'Invalid email or password. Please check your credentials and try again.';
    }
    if (lower.includes('email not confirmed')) {
      return 'Please verify your email address using the confirmation link sent to your inbox before signing in.';
    }
    if (lower.includes('already registered') || lower.includes('user already exists')) {
      return 'An account with this email already exists. Try signing in or resetting your password.';
    }
    if (lower.includes('jwt expired') || lower.includes('refresh_token') || lower.includes('session')) {
      return 'Your session has expired. Please sign in again to continue.';
    }
    if (lower.includes('rate limit') || lower.includes('too many requests')) {
      return 'Too many attempts. Please wait a moment before trying again.';
    }
    if (lower.includes('same password')) {
      return 'Your new password must be different from your previous password.';
    }
    if (raw.trim()) {
      return raw;
    }
  }

  return fallback;
}

function requireConfiguredClient() {
  const supabase = getSupabaseClient();
  if (!isSupabaseConfigured || !supabase) {
    throw new Error(
      'Supabase Authentication is not configured yet. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to your environment settings.',
    );
  }
  return supabase;
}

export async function getCurrentSession(): Promise<{
  session: Session | null;
  expired: boolean;
}> {
  const supabase = getSupabaseClient();
  if (!isSupabaseConfigured || !supabase) {
    return { session: null, expired: false };
  }

  const { data, error } = await supabase.auth.getSession();
  if (error) {
    return { session: null, expired: true };
  }

  if (!data.session) {
    return { session: null, expired: false };
  }

  // Verify the session token is still valid against Supabase Auth
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData.user) {
    await supabase.auth.signOut().catch(() => undefined);
    return { session: null, expired: true };
  }

  return { session: data.session, expired: false };
}

export async function fetchUserProfile(userId: string): Promise<ProfileRow | null> {
  const supabase = requireConfiguredClient();
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', userId)
    .maybeSingle();

  if (error) {
    throw new Error(mapAuthErrorMessage(error, 'Unable to load your profile.'));
  }

  return data;
}

export async function ensureUserProfile(
  user: User,
  defaults?: { firstName?: string; lastName?: string },
): Promise<ProfileRow | null> {
  const supabase = requireConfiguredClient();
  const existing = await fetchUserProfile(user.id);
  if (existing) return existing;

  const firstName =
    defaults?.firstName?.trim() ||
    String(user.user_metadata?.first_name || '').trim();
  const lastName =
    defaults?.lastName?.trim() ||
    String(user.user_metadata?.last_name || '').trim();

  const { data, error } = await supabase
    .from('profiles')
    .insert({
      id: user.id,
      first_name: firstName,
      last_name: lastName,
    })
    .select('*')
    .single();

  if (error) {
    // Retry read in case DB trigger created it concurrently
    const retry = await fetchUserProfile(user.id).catch(() => null);
    if (retry) return retry;
    throw new Error(mapAuthErrorMessage(error, 'Unable to initialize your profile.'));
  }

  return data;
}

export async function registerWithEmail(payload: RegisterPayload): Promise<{
  user: User | null;
  session: Session | null;
  requiresEmailConfirmation: boolean;
}> {
  const supabase = requireConfiguredClient();
  const cleanEmail = payload.email.trim().toLowerCase();
  const firstName = payload.firstName.trim();
  const lastName = payload.lastName.trim();

  const { data, error } = await supabase.auth.signUp({
    email: cleanEmail,
    password: payload.password,
    options: {
      data: {
        first_name: firstName,
        last_name: lastName,
      },
      emailRedirectTo: `${window.location.origin}/login`,
    },
  });

  if (error) {
    throw new Error(mapAuthErrorMessage(error, 'Unable to create your account.'));
  }

  // Supabase returns an empty identities array when email confirmation is enabled and the email is already registered
  if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
    throw new Error(
      'An account with this email already exists. Try signing in or resetting your password.',
    );
  }

  if (data.user && data.session) {
    await ensureUserProfile(data.user, { firstName, lastName }).catch(() => null);
  }

  return {
    user: data.user,
    session: data.session,
    requiresEmailConfirmation: Boolean(data.user && !data.session),
  };
}

export async function loginWithEmail(email: string, password: string): Promise<{
  user: User;
  session: Session;
}> {
  const supabase = requireConfiguredClient();
  const { data, error } = await supabase.auth.signInWithPassword({
    email: email.trim().toLowerCase(),
    password,
  });

  if (error || !data.session || !data.user) {
    throw new Error(mapAuthErrorMessage(error, 'Unable to sign in. Please check your credentials.'));
  }

  const profile = await fetchUserProfile(data.user.id).catch(() => null);
  if (profile && profile.is_active === false) {
    await supabase.auth.signOut().catch(() => undefined);
    throw new Error('This account has been deactivated. Contact SactechMart support for assistance.');
  }

  return { user: data.user, session: data.session };
}

export async function logoutCurrentUser(): Promise<void> {
  const supabase = getSupabaseClient();
  if (!isSupabaseConfigured || !supabase) return;

  const { error } = await supabase.auth.signOut();
  if (error) {
    throw new Error(mapAuthErrorMessage(error, 'Unable to sign out cleanly.'));
  }
}

export async function resendSignupConfirmation(email: string): Promise<void> {
  const supabase = requireConfiguredClient();
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail) {
    throw new Error('Please enter your email address to resend the confirmation link.');
  }

  const { error } = await supabase.auth.resend({
    type: 'signup',
    email: cleanEmail,
    options: {
      emailRedirectTo: `${window.location.origin}/login`,
    },
  });

  if (error) {
    throw new Error(
      mapAuthErrorMessage(error, 'Unable to resend verification email. Please try again shortly.'),
    );
  }
}

export async function verifyEmailOtp(
  email: string,
  token: string,
): Promise<{ user: User; session: Session | null }> {
  const supabase = requireConfiguredClient();
  const cleanEmail = email.trim().toLowerCase();
  const cleanToken = token.trim().replace(/\s+/g, '');

  if (!cleanEmail || !cleanToken) {
    throw new Error('Both your email address and verification code are required.');
  }

  const { data, error } = await supabase.auth.verifyOtp({
    email: cleanEmail,
    token: cleanToken,
    type: 'signup',
  });

  if (error || !data.user) {
    throw new Error(
      mapAuthErrorMessage(
        error,
        'The verification code is invalid or expired. Request a new confirmation email and try again.',
      ),
    );
  }

  if (data.session) {
    await ensureUserProfile(data.user).catch(() => null);
  }

  return { user: data.user, session: data.session };
}

export function extractAuthCallbackError(): {
  code: string | null;
  message: string | null;
} {
  if (typeof window === 'undefined') {
    return { code: null, message: null };
  }

  const searchParams = new URLSearchParams(window.location.search);
  const hashRaw = window.location.hash.startsWith('#')
    ? window.location.hash.slice(1)
    : window.location.hash;
  const hashParams = new URLSearchParams(hashRaw);

  const error = searchParams.get('error') || hashParams.get('error');
  const errorCode = searchParams.get('error_code') || hashParams.get('error_code');
  const errorDescription =
    searchParams.get('error_description') || hashParams.get('error_description');

  if (!error && !errorCode && !errorDescription) {
    return { code: null, message: null };
  }

  const decodedDescription = errorDescription
    ? decodeURIComponent(errorDescription.replace(/\+/g, ' '))
    : '';

  if (errorCode === 'otp_expired' || decodedDescription.toLowerCase().includes('expired')) {
    return {
      code: errorCode || 'otp_expired',
      message:
        'That verification link could not be used (often because an email security scanner pre-opened the single-use link, an older link was clicked, or the Redirect URL is not allow-listed in Supabase). Request a new link below or verify with a 6-digit code.',
    };
  }

  return {
    code: errorCode || error,
    message:
      decodedDescription ||
      'Unable to verify your email link. Request a fresh verification link below.',
  };
}

export async function sendPasswordResetEmail(email: string): Promise<void> {
  const supabase = requireConfiguredClient();
  const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
    redirectTo: `${window.location.origin}/reset-password`,
  });

  if (error) {
    throw new Error(
      mapAuthErrorMessage(error, 'Unable to send password reset email. Please try again.'),
    );
  }
}

export async function updateUserPassword(newPassword: string): Promise<void> {
  const supabase = requireConfiguredClient();
  const { error } = await supabase.auth.updateUser({ password: newPassword });

  if (error) {
    throw new Error(
      mapAuthErrorMessage(error, 'Unable to update password. Your reset link may have expired.'),
    );
  }
}

export async function updateUserProfile(
  userId: string,
  payload: UpdateProfilePayload,
): Promise<ProfileRow> {
  const supabase = requireConfiguredClient();

  const cleanPhone = payload.phone.trim();
  const cleanAvatar = payload.avatarUrl.trim();
  if (cleanAvatar && !/^https?:\/\/.+/i.test(cleanAvatar)) {
    throw new Error('Avatar URL must start with http:// or https://.');
  }

  const { data, error } = await supabase
    .from('profiles')
    .update({
      first_name: payload.firstName.trim(),
      last_name: payload.lastName.trim(),
      phone: cleanPhone || null,
      avatar_url: cleanAvatar || null,
    })
    .eq('id', userId)
    .select('*')
    .single();

  if (error || !data) {
    throw new Error(mapAuthErrorMessage(error, 'Unable to save profile changes.'));
  }

  return data;
}
