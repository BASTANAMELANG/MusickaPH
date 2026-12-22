import { Capacitor } from '@capacitor/core';
import { resolveApiUrl } from '../config/api';

const ANON_ID_STORAGE_KEY = 'musicka_anon_id_v1';

function generateAnonId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
  } catch {
    // Fallback below
  }
  return `anon_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
}

export function getOrCreateAnonId(): string {
  try {
    const existing = localStorage.getItem(ANON_ID_STORAGE_KEY);
    if (existing && existing.trim().length > 0) {
      return existing.trim();
    }
    const created = generateAnonId();
    localStorage.setItem(ANON_ID_STORAGE_KEY, created);
    return created;
  } catch {
    return generateAnonId();
  }
}

/**
 * Produces a non-PII opaque identifier (SHA-256 hex prefix) from an account key
 * so we never send or store raw emails, names, or tokens in analytics.
 */
export async function toOpaqueUserId(rawKey: string): Promise<string | null> {
  const cleaned = rawKey.trim().toLowerCase();
  if (!cleaned) return null;
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const data = new TextEncoder().encode(`musicka_uid:${cleaned}`);
      const digest = await crypto.subtle.digest('SHA-256', data);
      const hex = Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
      return `u_${hex.slice(0, 24)}`;
    }
  } catch {
    // Fallback below
  }
  let hash = 0;
  for (let i = 0; i < cleaned.length; i += 1) {
    hash = (hash * 31 + cleaned.charCodeAt(i)) | 0;
  }
  return `u_${Math.abs(hash).toString(16)}`;
}

export async function sendUserPing(options?: {
  userKey?: string;
  versionCode?: number;
}): Promise<void> {
  try {
    const anonId = getOrCreateAnonId();
    const userId = options?.userKey ? await toOpaqueUserId(options.userKey) : undefined;
    const platform = Capacitor.isNativePlatform() ? 'android_apk' : 'web';
    const versionCode =
      typeof options?.versionCode === 'number' && Number.isFinite(options.versionCode)
        ? Math.floor(options.versionCode)
        : undefined;

    await fetch(resolveApiUrl('/api/ping'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        anon_id: anonId,
        ...(userId ? { user_id: userId } : {}),
        platform,
        ...(versionCode ? { versionCode } : {}),
      }),
      keepalive: true,
    });
  } catch {
    // Never block or crash app startup on analytics failure
  }
}
