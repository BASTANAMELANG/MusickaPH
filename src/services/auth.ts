import { Capacitor } from '@capacitor/core';

export type AuthProvider = 'google' | 'facebook' | 'email' | 'guest';

export interface AuthSession {
  provider: AuthProvider;
  email?: string;
  displayName?: string;
  signedInAt: number;
}

export interface AuthActionResult {
  ok: boolean;
  session?: AuthSession;
  message?: string;
  error?: string;
  providerConfigured: boolean;
}

export const AUTH_SESSION_STORAGE_KEY = 'musicka_auth_session_v1';

// OAuth configuration placeholders — set these in .env / Vercel environment variables
// when connecting Supabase Auth, Firebase Auth, or native Capacitor OAuth plugins.
export const OAUTH_ENV = {
  googleClientId: (import.meta.env.VITE_GOOGLE_CLIENT_ID || '').trim(),
  facebookAppId: (import.meta.env.VITE_FACEBOOK_APP_ID || '').trim(),
  redirectUrl: (import.meta.env.VITE_OAUTH_REDIRECT_URL || '').trim(),
  supabaseUrl: (import.meta.env.VITE_SUPABASE_URL || '').trim(),
  supabaseAnonKey: (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim(),
} as const;

export function getDefaultOAuthRedirectUrl(): string {
  if (OAUTH_ENV.redirectUrl) return OAUTH_ENV.redirectUrl;
  if (Capacitor.isNativePlatform()) {
    return 'com.musickaph.app://auth/callback';
  }
  if (typeof window !== 'undefined') {
    return `${window.location.origin}/`;
  }
  return 'https://musickaph.vercel.app/';
}

export function getStoredAuthSession(): AuthSession | null {
  try {
    const raw = localStorage.getItem(AUTH_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AuthSession>;
    if (!parsed || typeof parsed.provider !== 'string' || typeof parsed.signedInAt !== 'number') {
      return null;
    }
    return {
      provider: parsed.provider as AuthProvider,
      email: typeof parsed.email === 'string' ? parsed.email : undefined,
      displayName: typeof parsed.displayName === 'string' ? parsed.displayName : undefined,
      signedInAt: parsed.signedInAt,
    };
  } catch {
    return null;
  }
}

export function saveAuthSession(session: AuthSession): void {
  try {
    localStorage.setItem(AUTH_SESSION_STORAGE_KEY, JSON.stringify(session));
  } catch {
    // Ignore storage quota or privacy-mode errors
  }
}

export function clearAuthSession(): void {
  try {
    localStorage.removeItem(AUTH_SESSION_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Placeholder hook for Google OAuth sign-in.
 * Wire this to Supabase (`supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo } })`),
 * Firebase Auth, or `@codetrix-studio/capacitor-google-auth` / `@capacitor/browser` on Android.
 */
export async function signInWithGoogle(): Promise<AuthActionResult> {
  await delay(450);

  const hasSupabase = Boolean(OAUTH_ENV.supabaseUrl && OAUTH_ENV.supabaseAnonKey);
  if (!OAUTH_ENV.googleClientId && !hasSupabase) {
    return {
      ok: false,
      providerConfigured: false,
      error:
        'Google Sign-In is not configured yet. Set VITE_GOOGLE_CLIENT_ID (or Supabase OAuth keys) and VITE_OAUTH_REDIRECT_URL to enable live sign-in.',
    };
  }

  return {
    ok: false,
    providerConfigured: true,
    error: `Google OAuth config detected. Connect the redirect handler to ${getDefaultOAuthRedirectUrl()} to complete sign-in.`,
  };
}

/**
 * Placeholder hook for Facebook OAuth sign-in.
 * Wire this to Supabase (`supabase.auth.signInWithOAuth({ provider: 'facebook', options: { redirectTo } })`),
 * Firebase Auth, or a native Capacitor Facebook login plugin on Android.
 */
export async function signInWithFacebook(): Promise<AuthActionResult> {
  await delay(450);

  const hasSupabase = Boolean(OAUTH_ENV.supabaseUrl && OAUTH_ENV.supabaseAnonKey);
  if (!OAUTH_ENV.facebookAppId && !hasSupabase) {
    return {
      ok: false,
      providerConfigured: false,
      error:
        'Facebook Login is not configured yet. Set VITE_FACEBOOK_APP_ID (or Supabase OAuth keys) and VITE_OAUTH_REDIRECT_URL to enable live sign-in.',
    };
  }

  return {
    ok: false,
    providerConfigured: true,
    error: `Facebook OAuth config detected. Connect the redirect handler to ${getDefaultOAuthRedirectUrl()} to complete sign-in.`,
  };
}

/**
 * Placeholder hook for optional email/password authentication.
 * Replace with Supabase (`signInWithPassword` / `signUp`) or Firebase Auth later.
 */
export async function signInWithEmailPassword(
  email: string,
  password: string
): Promise<AuthActionResult> {
  const cleanedEmail = email.trim();
  if (!cleanedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanedEmail)) {
    return {
      ok: false,
      providerConfigured: false,
      error: 'Enter a valid email address.',
    };
  }
  if (password.length < 6) {
    return {
      ok: false,
      providerConfigured: false,
      error: 'Password must be at least 6 characters.',
    };
  }

  await delay(450);

  const hasSupabase = Boolean(OAUTH_ENV.supabaseUrl && OAUTH_ENV.supabaseAnonKey);
  if (!hasSupabase) {
    return {
      ok: false,
      providerConfigured: false,
      error:
        'Email/password sign-in needs an auth backend (set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY or wire Firebase Auth). You can continue as Guest in the meantime.',
    };
  }

  return {
    ok: false,
    providerConfigured: true,
    error: 'Supabase auth endpoint detected. Connect signInWithPassword() in src/services/auth.ts.',
  };
}

export function continueAsGuest(): AuthSession {
  const session: AuthSession = {
    provider: 'guest',
    displayName: 'Guest Listener',
    signedInAt: Date.now(),
  };
  saveAuthSession(session);
  return session;
}
