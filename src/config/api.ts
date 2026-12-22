import { Capacitor } from '@capacitor/core';

const RAW_API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || '').trim();

/** Vercel backend used by Capacitor native builds when VITE_API_BASE_URL is unset. */
const CAPACITOR_NATIVE_API_BASE_URL = 'https://musicka-ph.vercel.app';

/** True when running inside Capacitor's native WebView (Android/iOS). */
export const IS_CAPACITOR_NATIVE = typeof window !== 'undefined' && Capacitor.isNativePlatform();

/**
 * Effective API base URL.
 * - Respects VITE_API_BASE_URL when configured.
 * - On Capacitor native with no explicit base, points at the Vercel backend so
 *   relative /api/* calls (e.g. /api/resolve-stream) reach the real backend
 *   instead of the WebView's own origin (which returns index.html).
 * - Empty on web deployments so /api/* requests stay same-origin relative.
 */
export const API_BASE_URL = (
  (RAW_API_BASE_URL || (IS_CAPACITOR_NATIVE ? CAPACITOR_NATIVE_API_BASE_URL : '')).replace(/\/+$/, '')
);

function getOrigin(url: string): string | null {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

export const API_BASE_ORIGIN = API_BASE_URL ? getOrigin(API_BASE_URL) : null;

/**
 * Resolves a backend API path such as "/api/resolve-stream?..." or "/api/stream-proxy?id=..."
 * against VITE_API_BASE_URL when configured, preserving relative paths when unset.
 */
export function resolveApiUrl(pathOrUrl: string): string {
  if (!pathOrUrl) return pathOrUrl;
  if (/^(https?:|blob:|data:)/i.test(pathOrUrl)) {
    return pathOrUrl;
  }
  const normalizedPath = pathOrUrl.startsWith('/') ? pathOrUrl : `/${pathOrUrl}`;
  return API_BASE_URL ? `${API_BASE_URL}${normalizedPath}` : normalizedPath;
}

/**
 * Returns true when a URL belongs to the configured remote VITE_API_BASE_URL origin
 * (which serves explicit CORS headers for Capacitor Android WebView).
 */
export function isConfiguredApiUrl(url: string): boolean {
  if (!url || !API_BASE_ORIGIN) return false;
  try {
    const base = typeof window !== 'undefined' ? window.location.href : API_BASE_URL;
    return new URL(url, base).origin === API_BASE_ORIGIN;
  } catch {
    return false;
  }
}

/**
 * Returns true when a URL is safe to treat as same-origin relative to the current document.
 */
export function isDocumentSameOriginUrl(url: string): boolean {
  if (!url) return true;
  if (url.startsWith('blob:') || url.startsWith('data:')) {
    return true;
  }
  if (url.startsWith('/')) {
    return true;
  }
  if (typeof window === 'undefined') return false;
  try {
    return new URL(url, window.location.href).origin === window.location.origin;
  } catch {
    return false;
  }
}
