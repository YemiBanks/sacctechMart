import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { getSupabaseClient, isSupabaseConfigured } from '../lib/supabase';
import {
  ensureUserProfile,
  extractAuthCallbackError,
  getCurrentSession,
  loginWithEmail,
  logoutCurrentUser,
  mapAuthErrorMessage,
  registerWithEmail,
  sendPasswordResetEmail,
  updateUserPassword,
  updateUserProfile,
  type ProfileRow,
  type RegisterPayload,
  type UpdateProfilePayload,
} from '../services/authService';
import { useRouter } from './RouterContext';

interface AuthContextValue {
  user: User | null;
  session: Session | null;
  profile: ProfileRow | null;
  loading: boolean;
  isAuthenticated: boolean;
  isAdmin: boolean;
  isConfigured: boolean;
  sessionExpiredMessage: string | null;
  clearSessionExpiredMessage: () => void;
  signUp: (payload: RegisterPayload) => Promise<{ requiresEmailConfirmation: boolean }>;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  requestPasswordReset: (email: string) => Promise<void>;
  completePasswordReset: (newPassword: string) => Promise<void>;
  saveProfile: (payload: UpdateProfilePayload) => Promise<ProfileRow>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const { navigate } = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<ProfileRow | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [sessionExpiredMessage, setSessionExpiredMessage] = useState<string | null>(null);

  const loadProfileForUser = useCallback(async (authUser: User | null) => {
    if (!authUser) {
      setProfile(null);
      return;
    }
    try {
      const loaded = await ensureUserProfile(authUser);
      if (loaded && loaded.is_active === false) {
        await logoutCurrentUser().catch(() => undefined);
        setSession(null);
        setUser(null);
        setProfile(null);
        setSessionExpiredMessage(
          'This account has been deactivated. Contact SactechMart support for assistance.',
        );
        return;
      }
      setProfile(loaded);
    } catch {
      setProfile(null);
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    const supabase = getSupabaseClient();
    const callbackError = extractAuthCallbackError();

    if (!isSupabaseConfigured || !supabase) {
      setLoading(false);
      return;
    }

    getCurrentSession()
      .then(async ({ session: activeSession, expired }) => {
        if (!mounted) return;
        if (callbackError.message && !activeSession) {
          setSession(null);
          setUser(null);
          setProfile(null);
          setSessionExpiredMessage(callbackError.message);
          window.history.replaceState({}, '', window.location.pathname);
          if (
            window.location.pathname === '/' ||
            window.location.pathname === '/reset-password'
          ) {
            navigate('/login');
          }
          return;
        }
        if (expired) {
          setSession(null);
          setUser(null);
          setProfile(null);
          setSessionExpiredMessage('Your previous session expired. Please sign in again.');
          return;
        }
        setSession(activeSession);
        setUser(activeSession?.user ?? null);
        await loadProfileForUser(activeSession?.user ?? null);
      })
      .catch(() => {
        if (!mounted) return;
        setSession(null);
        setUser(null);
        setProfile(null);
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!mounted) return;

      setSession(nextSession);
      setUser(nextSession?.user ?? null);

      if (event === 'SIGNED_OUT') {
        setProfile(null);
      } else if (event === 'PASSWORD_RECOVERY') {
        navigate('/reset-password');
      } else if (nextSession?.user) {
        loadProfileForUser(nextSession.user);
      }
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, [loadProfileForUser, navigate]);

  const signUp = useCallback(
    async (payload: RegisterPayload) => {
      setSessionExpiredMessage(null);
      const result = await registerWithEmail(payload);
      if (result.session && result.user) {
        setSession(result.session);
        setUser(result.user);
        await loadProfileForUser(result.user);
      }
      return { requiresEmailConfirmation: result.requiresEmailConfirmation };
    },
    [loadProfileForUser],
  );

  const signIn = useCallback(
    async (email: string, password: string) => {
      setSessionExpiredMessage(null);
      const { user: signedInUser, session: nextSession } = await loginWithEmail(email, password);
      setSession(nextSession);
      setUser(signedInUser);
      await loadProfileForUser(signedInUser);
    },
    [loadProfileForUser],
  );

  const signOut = useCallback(async () => {
    await logoutCurrentUser();
    setSession(null);
    setUser(null);
    setProfile(null);
    setSessionExpiredMessage(null);
  }, []);

  const requestPasswordReset = useCallback(async (email: string) => {
    await sendPasswordResetEmail(email);
  }, []);

  const completePasswordReset = useCallback(async (newPassword: string) => {
    await updateUserPassword(newPassword);
  }, []);

  const saveProfile = useCallback(
    async (payload: UpdateProfilePayload) => {
      if (!user) {
        throw new Error('Your session has expired. Please sign in again.');
      }
      try {
        const updated = await updateUserProfile(user.id, payload);
        setProfile(updated);
        return updated;
      } catch (err) {
        const msg = mapAuthErrorMessage(err, 'Unable to update profile.');
        if (msg.toLowerCase().includes('session has expired')) {
          setSession(null);
          setUser(null);
          setProfile(null);
          setSessionExpiredMessage(msg);
        }
        throw new Error(msg);
      }
    },
    [user],
  );

  const refreshProfile = useCallback(async () => {
    await loadProfileForUser(user);
  }, [loadProfileForUser, user]);

  return (
    <AuthContext.Provider
      value={{
        user,
        session,
        profile,
        loading,
        isAuthenticated: Boolean(user && session),
        isAdmin: Boolean(
          user && session && profile?.role === 'admin' && profile?.is_active !== false,
        ),
        isConfigured: isSupabaseConfigured,
        sessionExpiredMessage,
        clearSessionExpiredMessage: () => setSessionExpiredMessage(null),
        signUp,
        signIn,
        signOut,
        requestPasswordReset,
        completePasswordReset,
        saveProfile,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
