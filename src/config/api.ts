const RAW_API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || '').trim();

/**
 * Normalized backend API origin (e.g. "https://api.musickaph.com").
 * Empty string on web deployments so requests stay same-origin relative (/api/*).
 */
export const API_BASE_URL = RAW_API_BASE_URL.replace(/\/+$/, '');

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
