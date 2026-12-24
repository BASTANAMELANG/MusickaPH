import { App } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { Capacitor } from '@capacitor/core';
import { downloadAndInstallNativeApk } from './nativeMedia';

/**
 * APK Release & Update Flow (GitHub Releases + version.json):
 * 1. Bump versionCode and versionName in android/app/build.gradle and build the signed APK.
 * 2. Create a GitHub Release with a matching tag (e.g. v1.0.1) and upload the .apk as a release asset.
 * 3. Copy the asset's direct download URL:
 *    https://github.com/<owner>/<repo>/releases/download/v1.0.1/MusickaPH-v1.0.1.apk
 * 4. Update public/version.json with the new versionCode, versionName, apkUrl, notes, and mandatory flag.
 * 5. Redeploy the web host (e.g. Vercel) so https://musicka-ph.vercel.app/version.json serves the new manifest.
 */

const DEFAULT_UPDATE_MANIFEST_URL = 'https://musicka-ph.vercel.app/version.json';
const RAW_MANIFEST_URL = (import.meta.env.VITE_UPDATE_MANIFEST_URL || '').trim();
const GITHUB_LATEST_RELEASE_URL =
  'https://api.github.com/repos/BASTANAMELANG/MusickaPH/releases/latest';

export const UPDATE_MANIFEST_URL = RAW_MANIFEST_URL || DEFAULT_UPDATE_MANIFEST_URL;

const FALLBACK_VERSION_NAME = '1.3.2';
const FALLBACK_VERSION_CODE = 8;
const DEFAULT_MIN_VERSION_CODE = 8;
const DEFAULT_TIMEOUT_MS = 6000;

function compareSemver(a: string, b: string): number {
  const parse = (v: string) =>
    v
      .trim()
      .replace(/^v/i, '')
      .split('-')[0]
      .split('.')
      .map((n) => Number.parseInt(n, 10) || 0);
  const pa = parse(a);
  const pb = parse(b);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i += 1) {
    const da = pa[i] || 0;
    const db = pb[i] || 0;
    if (da > db) return 1;
    if (da < db) return -1;
  }
  return 0;
}

interface GitHubReleaseAsset {
  name?: string;
  browser_download_url?: string;
}

interface GitHubReleaseResponse {
  tag_name?: string;
  name?: string;
  body?: string;
  html_url?: string;
  assets?: GitHubReleaseAsset[];
}

function parseReleaseNotes(body?: string): string[] {
  if (!body || typeof body !== 'string') return [];
  return body
    .split(/\r?\n/)
    .map((line) =>
      line
        .replace(/^#+\s*/, '')
        .replace(/^[-*•]\s*/, '')
        .replace(/\*\*([^*]+)\*\*/g, '$1')
        .replace(/`([^`]+)`/g, '$1')
        .replace(/\s*\([0-9a-f]{7,40}\)\s*/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim()
    )
    .filter((line) => Boolean(line) && !/^(full changelog|sha-?256|checksum|commit)\b/i.test(line))
    .slice(0, 8);
}

export interface InstalledAppVersion {
  versionCode: number;
  versionName: string;
  isNative: boolean;
}

export interface AppUpdateManifest {
  versionCode: number;
  versionName: string;
  apkUrl: string;
  downloadPageUrl?: string;
  notes: string[];
  mandatory: boolean;
  forceUpdate: boolean;
  minVersionCode?: number;
}

export type UpdateCheckResult =
  | {
      status: 'update-available';
      current: InstalledAppVersion;
      manifest: AppUpdateManifest;
    }
  | {
      status: 'up-to-date';
      current: InstalledAppVersion;
      manifest: AppUpdateManifest;
    }
  | {
      status: 'error';
      current: InstalledAppVersion;
      message: string;
    };

function isSafeHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function getWebFallbackVersion(): InstalledAppVersion {
  return {
    versionCode: FALLBACK_VERSION_CODE,
    versionName: FALLBACK_VERSION_NAME,
    isNative: false,
  };
}

/**
 * Reads the installed Android app version via @capacitor/app on native builds,
 * falling back safely on web previews or if native info is unavailable.
 */
export async function getInstalledAppVersion(): Promise<InstalledAppVersion> {
  if (!Capacitor.isNativePlatform()) {
    return getWebFallbackVersion();
  }

  try {
    const info = await App.getInfo();
    const parsedCode = Number.parseInt(String(info.build || '').trim(), 10);
    const versionCode =
      Number.isFinite(parsedCode) && parsedCode > 0 ? parsedCode : FALLBACK_VERSION_CODE;
    const versionName =
      typeof info.version === 'string' && info.version.trim().length > 0
        ? info.version.trim()
        : FALLBACK_VERSION_NAME;

    return {
      versionCode,
      versionName,
      isNative: true,
    };
  } catch {
    return getWebFallbackVersion();
  }
}

export function parseUpdateManifest(raw: unknown): AppUpdateManifest | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as Record<string, unknown>;

  const versionCode = candidate.versionCode;
  if (typeof versionCode !== 'number' || !Number.isFinite(versionCode) || versionCode <= 0) {
    return null;
  }

  const versionName =
    typeof candidate.versionName === 'string' ? candidate.versionName.trim() : '';
  if (!versionName) return null;

  const apkUrl = typeof candidate.apkUrl === 'string' ? candidate.apkUrl.trim() : '';
  if (!apkUrl || !isSafeHttpUrl(apkUrl)) return null;

  const notes = Array.isArray(candidate.notes)
    ? candidate.notes
        .filter((item): item is string => typeof item === 'string')
        .map((item) => item.trim())
        .filter(Boolean)
    : [];

  const forceUpdate = Boolean(candidate.forceUpdate || candidate.mandatory);
  const rawMinCode = candidate.minVersionCode;
  const minVersionCode =
    typeof rawMinCode === 'number' && Number.isFinite(rawMinCode) && rawMinCode > 0
      ? Math.floor(rawMinCode)
      : undefined;
  const mandatory = forceUpdate;

  const rawDownloadPageUrl =
    typeof candidate.downloadPageUrl === 'string' ? candidate.downloadPageUrl.trim() : '';
  const downloadPageUrl =
    rawDownloadPageUrl && isSafeHttpUrl(rawDownloadPageUrl) ? rawDownloadPageUrl : undefined;

  return {
    versionCode: Math.floor(versionCode),
    versionName,
    apkUrl,
    downloadPageUrl,
    notes,
    mandatory,
    forceUpdate,
    minVersionCode,
  };
}

/**
 * Checks the configured remote version.json manifest against the installed build.
 * Never throws or blocks startup on offline state, timeouts, 404s, or malformed JSON.
 */
export async function checkForAppUpdate(options?: {
  timeoutMs?: number;
}): Promise<UpdateCheckResult> {
  const current = await getInstalledAppVersion();

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      status: 'error',
      current,
      message: 'You appear to be offline. Connect to check for updates.',
    };
  }

  const timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(UPDATE_MANIFEST_URL, {
      method: 'GET',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });

    if (!response.ok) {
      return {
        status: 'error',
        current,
        message:
          response.status === 404
            ? 'Update manifest not found (404).'
            : `Update check failed (HTTP ${response.status}).`,
      };
    }

    const data: unknown = await response.json();
    const manifest = parseUpdateManifest(data);

    if (!manifest) {
      return {
        status: 'error',
        current,
        message: 'Invalid update manifest format.',
      };
    }

    // Cross-check GitHub Releases API for the latest APK asset and release notes
    let effectiveManifest = manifest;
    try {
      const ghRes = await fetch(GITHUB_LATEST_RELEASE_URL, {
        method: 'GET',
        cache: 'no-store',
        headers: { Accept: 'application/vnd.github+json' },
        signal: controller.signal,
      });
      if (ghRes.ok) {
        const gh = (await ghRes.json()) as GitHubReleaseResponse;
        const tag = (gh.tag_name || '').trim().replace(/^v/i, '');
        const apkAsset = (gh.assets || []).find(
          (a) =>
            typeof a.name === 'string' &&
            a.name.toLowerCase().endsWith('.apk') &&
            typeof a.browser_download_url === 'string' &&
            isSafeHttpUrl(a.browser_download_url)
        );
        if (tag && compareSemver(tag, effectiveManifest.versionName) >= 0) {
          const isNewerTag = compareSemver(tag, effectiveManifest.versionName) > 0;
          const ghNotes = parseReleaseNotes(gh.body);
          effectiveManifest = {
            ...effectiveManifest,
            versionName: tag,
            versionCode: isNewerTag
              ? Math.max(effectiveManifest.versionCode + 1, current.versionCode + 1)
              : effectiveManifest.versionCode,
            apkUrl:
              apkAsset?.browser_download_url ||
              effectiveManifest.apkUrl ||
              gh.html_url ||
              effectiveManifest.apkUrl,
            notes: ghNotes.length > 0 ? ghNotes : effectiveManifest.notes,
          };
        }
      } else {
        console.warn(`[appUpdate] GitHub Releases API returned HTTP ${ghRes.status}`);
      }
    } catch (ghErr) {
      console.warn(
        '[appUpdate] GitHub Releases API check failed:',
        ghErr instanceof Error ? ghErr.message : String(ghErr)
      );
    }

    const minVersionCode =
      typeof effectiveManifest.minVersionCode === 'number'
        ? effectiveManifest.minVersionCode
        : DEFAULT_MIN_VERSION_CODE;
    const isBelowMin = current.versionCode < minVersionCode;
    const isNewerCode = effectiveManifest.versionCode > current.versionCode;
    const isNewerSemver = compareSemver(effectiveManifest.versionName, current.versionName) > 0;

    if (isNewerCode || isNewerSemver || isBelowMin) {
      return {
        status: 'update-available',
        current,
        manifest: isBelowMin
          ? { ...effectiveManifest, mandatory: true, forceUpdate: true }
          : effectiveManifest,
      };
    }

    return {
      status: 'up-to-date',
      current,
      manifest: effectiveManifest,
    };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return {
        status: 'error',
        current,
        message: 'Update check timed out. Try again later.',
      };
    }
    return {
      status: 'error',
      current,
      message: 'Could not reach the update server.',
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Opens an APK download URL externally using Capacitor Browser on native builds,
 * or window.open on web previews.
 */
export async function openExternalApkUrl(url: string): Promise<boolean> {
  if (!isSafeHttpUrl(url)) return false;

  if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android') {
    try {
      const started = await downloadAndInstallNativeApk(url);
      if (started) return true;
    } catch (err) {
      console.warn(
        '[appUpdate] Native APK download/install failed, falling back to browser:',
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  if (Capacitor.isNativePlatform()) {
    try {
      await Browser.open({ url });
      return true;
    } catch (err) {
      console.warn(
        '[appUpdate] Browser.open failed:',
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  try {
    window.open(url, '_blank', 'noopener,noreferrer');
    return true;
  } catch {
    return false;
  }
}
