import pkg from '../../package.json';

export interface AppVersionInfo {
  version: string;
  buildId: string;
  builtAt: string;
  mode?: 'dev' | 'prod';
}

export interface PendingAppUpdate {
  version: string;
  previousVersion?: string;
  buildId: string;
  reason: 'version_change' | 'service_worker';
}

export interface UpdatedAppNotice {
  version: string;
  previousVersion?: string;
  buildId: string;
  reason: 'version_change' | 'manual_reset' | 'service_worker';
}

const PKG_VERSION =
  typeof pkg?.version === 'string' && pkg.version.trim() ? pkg.version.trim() : '1.2.0';

export const APP_VERSION: string =
  typeof __APP_VERSION__ !== 'undefined' && __APP_VERSION__ ? __APP_VERSION__ : PKG_VERSION;
export const APP_BUILD_ID: string =
  typeof __APP_BUILD_ID__ !== 'undefined' && __APP_BUILD_ID__
    ? __APP_BUILD_ID__
    : `${APP_VERSION}-dev`;
export const APP_BUILT_AT: string =
  typeof __APP_BUILT_AT__ !== 'undefined' ? __APP_BUILT_AT__ : '';

const NOTICE_KEY = 'nexus_app_updated_notice_v1';
const ATTEMPTED_BUILD_KEY = 'nexus_app_update_attempted_build_v1';

export function markUpdateAttempted(buildId: string): void {
  try {
    sessionStorage.setItem(ATTEMPTED_BUILD_KEY, buildId);
  } catch {
    // Ignore storage issues
  }
}

export function getAttemptedUpdateBuild(): string | null {
  try {
    return sessionStorage.getItem(ATTEMPTED_BUILD_KEY);
  } catch {
    return null;
  }
}

export function clearAttemptedUpdateBuild(): void {
  try {
    sessionStorage.removeItem(ATTEMPTED_BUILD_KEY);
  } catch {
    // Ignore storage issues
  }
}

export function stripCacheBustParamFromUrl(): void {
  if (typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    if (url.searchParams.has('__v')) {
      url.searchParams.delete('__v');
      window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
    }
  } catch {
    // Ignore history API errors
  }
}

export async function clearAllAppCachesAndServiceWorkers(
  unregisterServiceWorkers = true
): Promise<void> {
  if (typeof window === 'undefined') return;

  try {
    if ('caches' in window && typeof window.caches?.keys === 'function') {
      const keys = await window.caches.keys();
      await Promise.all(keys.map((key) => window.caches.delete(key)));
    }
  } catch {
    // Ignore cache API restrictions
  }

  try {
    if (
      'serviceWorker' in navigator &&
      typeof navigator.serviceWorker?.getRegistrations === 'function'
    ) {
      const registrations = await navigator.serviceWorker.getRegistrations();
      await Promise.all(
        registrations.map(async (reg) => {
          try {
            if (reg.waiting) {
              reg.waiting.postMessage({ type: 'SKIP_WAITING' });
            }
            if (unregisterServiceWorkers) {
              await reg.unregister();
            } else {
              await reg.update();
            }
          } catch {
            // Ignore SW unregister/update failure
          }
        })
      );
    }
  } catch {
    // Ignore SW errors
  }
}

export async function fetchRemoteVersion(): Promise<AppVersionInfo | null> {
  if (typeof window === 'undefined') return null;
  try {
    const resp = await fetch(`/api/version?t=${Date.now()}`, {
      cache: 'no-store',
      headers: {
        'Cache-Control': 'no-cache',
        Pragma: 'no-cache',
      },
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as Partial<AppVersionInfo>;
    if (typeof data.version !== 'string' || typeof data.buildId !== 'string') {
      return null;
    }
    return {
      version: data.version,
      buildId: data.buildId,
      builtAt: typeof data.builtAt === 'string' ? data.builtAt : '',
      mode: data.mode === 'dev' ? 'dev' : 'prod',
    };
  } catch {
    return null;
  }
}

export function saveUpdatedNotice(notice: UpdatedAppNotice): void {
  try {
    sessionStorage.setItem(NOTICE_KEY, JSON.stringify(notice));
  } catch {
    // Ignore storage issues
  }
}

export function consumeUpdatedNotice(): UpdatedAppNotice | null {
  try {
    const raw = sessionStorage.getItem(NOTICE_KEY);
    if (!raw) return null;
    sessionStorage.removeItem(NOTICE_KEY);
    const parsed = JSON.parse(raw) as Partial<UpdatedAppNotice>;
    if (typeof parsed.version !== 'string' || typeof parsed.buildId !== 'string') {
      return null;
    }
    return {
      version: parsed.version,
      previousVersion:
        typeof parsed.previousVersion === 'string' ? parsed.previousVersion : undefined,
      buildId: parsed.buildId,
      reason:
        parsed.reason === 'manual_reset' || parsed.reason === 'service_worker'
          ? parsed.reason
          : 'version_change',
    };
  } catch {
    return null;
  }
}

export async function resetCacheServiceWorkerAndReload(
  notice: UpdatedAppNotice
): Promise<void> {
  saveUpdatedNotice(notice);
  await clearAllAppCachesAndServiceWorkers(true);
  try {
    const url = new URL(window.location.href);
    url.searchParams.set('__v', String(Date.now()));
    window.location.replace(url.toString());
  } catch {
    window.location.reload();
  }
}
