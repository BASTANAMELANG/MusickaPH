import { Browser } from '@capacitor/browser';
import { Capacitor } from '@capacitor/core';

export type AuthProvider = 'google' | 'facebook' | 'email' | 'guest';

export interface AuthSession {
  provider: AuthProvider;
  email?: string;
  displayName?: string;
  avatarUrl?: string;
  signedInAt: number;
}

export interface AuthActionResult {
  ok: boolean;
  session?: AuthSession;
  redirecting?: boolean;
  message?: string;
  error?: string;
  providerConfigured: boolean;
}

export const AUTH_SESSION_STORAGE_KEY = 'musicka_auth_session_v1';
const OAUTH_STATE_STORAGE_KEY = 'musicka_google_oauth_state_v1';
const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;
const GOOGLE_AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_USERINFO_ENDPOINT = 'https://openidconnect.googleapis.com/v1/userinfo';
const PRODUCTION_FALLBACK_REDIRECT_URL = 'https://musicka-ph.vercel.app/';

// OAuth configuration — set these in .env / Vercel environment variables.
// Note: client-side OAuth intentionally uses only the public Client ID / App ID (no client secrets).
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
  return PRODUCTION_FALLBACK_REDIRECT_URL;
}

function isSafeHttpsUrl(rawUrl: unknown): rawUrl is string {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return false;
  try {
    return new URL(rawUrl).protocol === 'https:';
  } catch {
    return false;
  }
}

function generateOAuthState(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function constantTimeEquals(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function savePendingOAuthState(state: string): void {
  const payload = JSON.stringify({ value: state, createdAt: Date.now() });
  try {
    localStorage.setItem(OAUTH_STATE_STORAGE_KEY, payload);
  } catch {
    // Ignore localStorage errors
  }
  try {
    sessionStorage.setItem(OAUTH_STATE_STORAGE_KEY, payload);
  } catch {
    // Ignore sessionStorage errors in restricted browser modes
  }
}

function consumePendingOAuthState(): { value: string; createdAt: number } | null {
  try {
    const raw =
      localStorage.getItem(OAUTH_STATE_STORAGE_KEY) ||
      sessionStorage.getItem(OAUTH_STATE_STORAGE_KEY);
    localStorage.removeItem(OAUTH_STATE_STORAGE_KEY);
    sessionStorage.removeItem(OAUTH_STATE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { value?: unknown; createdAt?: unknown };
    if (typeof parsed?.value !== 'string' || typeof parsed?.createdAt !== 'number') {
      return null;
    }
    return { value: parsed.value, createdAt: parsed.createdAt };
  } catch {
    return null;
  }
}

function extractHashFragment(rawHashOrUrl?: string): string {
  if (typeof rawHashOrUrl === 'string') {
    const hashIdx = rawHashOrUrl.indexOf('#');
    return hashIdx >= 0 ? rawHashOrUrl.slice(hashIdx + 1) : '';
  }
  if (typeof window === 'undefined') return '';
  return window.location.hash.startsWith('#')
    ? window.location.hash.slice(1)
    : window.location.hash;
}

export function hasOAuthCallbackParams(rawHashOrUrl?: string): boolean {
  const fragment = extractHashFragment(rawHashOrUrl);
  if (!fragment || fragment.startsWith('/')) return false;
  const params = new URLSearchParams(fragment);
  return (
    params.has('access_token') ||
    (params.has('error') && params.has('state')) ||
    (params.has('state') && params.has('token_type'))
  );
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
      avatarUrl: isSafeHttpsUrl(parsed.avatarUrl) ? parsed.avatarUrl : undefined,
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
 * Starts Google OAuth 2.0 using VITE_GOOGLE_CLIENT_ID and VITE_OAUTH_REDIRECT_URL
 * (defaults to the current origin on web, or https://musicka-ph.vercel.app/).
 * Uses a browser-bound CSRF state value stored in sessionStorage.
 */
export async function signInWithGoogle(): Promise<AuthActionResult> {
  if (!OAUTH_ENV.googleClientId) {
    return {
      ok: false,
      providerConfigured: false,
      error:
        'Google Sign-In is not configured yet. Set VITE_GOOGLE_CLIENT_ID and VITE_OAUTH_REDIRECT_URL (https://musicka-ph.vercel.app/) to enable live sign-in.',
    };
  }

  const redirectUri = getDefaultOAuthRedirectUrl();
  const state = generateOAuthState();
  savePendingOAuthState(state);

  const params = new URLSearchParams({
    client_id: OAUTH_ENV.googleClientId,
    redirect_uri: redirectUri,
    response_type: 'token',
    scope: 'openid email profile',
    state,
    prompt: 'select_account',
  });
  const authUrl = `${GOOGLE_AUTH_ENDPOINT}?${params.toString()}`;

  if (Capacitor.isNativePlatform()) {
    try {
      await Browser.open({ url: authUrl });
      return {
        ok: true,
        redirecting: true,
        providerConfigured: true,
        message: 'Opening Google Sign-In...',
      };
    } catch {
      return {
        ok: false,
        providerConfigured: true,
        error: 'Could not open the system browser for Google Sign-In.',
      };
    }
  }

  if (typeof window === 'undefined') {
    return {
      ok: false,
      providerConfigured: true,
      error: 'Google Sign-In requires a browser environment.',
    };
  }

  window.location.assign(authUrl);
  return {
    ok: true,
    redirecting: true,
    providerConfigured: true,
    message: 'Redirecting to Google...',
  };
}

/**
 * Validates and completes a Google OAuth 2.0 callback fragment (`#access_token=...&state=...`).
 * Removes the sensitive hash fragment immediately and persists only safe profile metadata
 * (never stores the raw OAuth access token in localStorage).
 */
export async function handleGoogleOAuthCallback(
  rawHashOrUrl?: string
): Promise<AuthActionResult | null> {
  if (!hasOAuthCallbackParams(rawHashOrUrl)) {
    return null;
  }

  const fragment = extractHashFragment(rawHashOrUrl);
  const params = new URLSearchParams(fragment);

  // Strip the OAuth fragment from the address bar right away so tokens do not linger in history
  if (rawHashOrUrl === undefined && typeof window !== 'undefined') {
    const cleanUrl = `${window.location.pathname}${window.location.search}`;
    window.history.replaceState(null, '', cleanUrl);
  }

  const oauthError = params.get('error');
  if (oauthError) {
    consumePendingOAuthState();
    if (oauthError === 'access_denied') {
      return {
        ok: false,
        providerConfigured: true,
        error: 'Google sign-in was cancelled.',
      };
    }
    const desc = (params.get('error_description') || '').trim();
    return {
      ok: false,
      providerConfigured: true,
      error: desc || `Google sign-in failed (${oauthError}).`,
    };
  }

  const returnedState = params.get('state') || '';
  const storedState = consumePendingOAuthState();
  if (
    !storedState ||
    !returnedState ||
    Date.now() - storedState.createdAt > OAUTH_STATE_TTL_MS ||
    !constantTimeEquals(returnedState, storedState.value)
  ) {
    return {
      ok: false,
      providerConfigured: true,
      error: 'Google sign-in verification expired or did not match. Please try again.',
    };
  }

  const accessToken = (params.get('access_token') || '').trim();
  if (!accessToken) {
    return {
      ok: false,
      providerConfigured: true,
      error: 'Google sign-in did not return a valid session token.',
    };
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(GOOGLE_USERINFO_ENDPOINT, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/json',
      },
      signal: controller.signal,
    });

    if (!res.ok) {
      return {
        ok: false,
        providerConfigured: true,
        error: `Could not load your Google profile (HTTP ${res.status}).`,
      };
    }

    const profile = (await res.json()) as {
      name?: unknown;
      email?: unknown;
      picture?: unknown;
    };

    const email = typeof profile.email === 'string' ? profile.email.trim() : undefined;
    const displayName =
      typeof profile.name === 'string' && profile.name.trim()
        ? profile.name.trim()
        : email;
    const avatarUrl = isSafeHttpsUrl(profile.picture) ? profile.picture : undefined;

    const session: AuthSession = {
      provider: 'google',
      email,
      displayName,
      avatarUrl,
      signedInAt: Date.now(),
    };
    saveAuthSession(session);

    return {
      ok: true,
      providerConfigured: true,
      session,
      message: displayName ? `Signed in as ${displayName}.` : 'Signed in with Google.',
    };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return {
        ok: false,
        providerConfigured: true,
        error: 'Google sign-in timed out while loading your profile. Please try again.',
      };
    }
    return {
      ok: false,
      providerConfigured: true,
      error: 'Could not reach Google to verify your sign-in. Check your connection and try again.',
    };
  } finally {
    clearTimeout(timeoutId);
  }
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
