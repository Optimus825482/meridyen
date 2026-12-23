import { useCallback, useEffect, useRef, useState } from 'react';
import { registerSW } from 'virtual:pwa-register';
import {
  APP_BUILD_ID,
  APP_VERSION,
  clearAttemptedUpdateBuild,
  consumeUpdatedNotice,
  fetchRemoteVersion,
  getAttemptedUpdateBuild,
  markUpdateAttempted,
  resetCacheServiceWorkerAndReload,
  stripCacheBustParamFromUrl,
  type PendingAppUpdate,
  type UpdatedAppNotice,
} from '../utils/appUpdater';

const VERSION_POLL_INTERVAL_MS = 3 * 60 * 1000;
const LAST_KNOWN_BUILD_KEY = 'nexus_last_known_build_id_v1';

export function useAppVersionUpdater() {
  const [pendingUpdate, setPendingUpdate] = useState<PendingAppUpdate | null>(null);
  const [isUpdating, setIsUpdating] = useState(false);
  const [isChecking, setIsChecking] = useState(false);
  const [updatedNotice, setUpdatedNotice] = useState<UpdatedAppNotice | null>(() =>
    consumeUpdatedNotice()
  );

  const confirmingRef = useRef(false);

  useEffect(() => {
    stripCacheBustParamFromUrl();
    try {
      localStorage.setItem(LAST_KNOWN_BUILD_KEY, APP_BUILD_ID);
    } catch {
      // Ignore storage access errors
    }
  }, []);

  // Auto-dismiss post-reload confirmation toast after 8 seconds
  useEffect(() => {
    if (!updatedNotice) return;
    const timer = window.setTimeout(() => {
      setUpdatedNotice(null);
    }, 8000);
    return () => window.clearTimeout(timer);
  }, [updatedNotice]);

  const checkForUpdate = useCallback(
    async (manual = false): Promise<'updated' | 'latest' | 'offline'> => {
      if (confirmingRef.current) return 'updated';
      setIsChecking(true);
      try {
        const remote = await fetchRemoteVersion();
        if (!remote) return 'offline';

        const isDev = remote.mode === 'dev' || APP_BUILD_ID.endsWith('-dev');
        const isDifferent = isDev
          ? remote.version !== APP_VERSION
          : remote.buildId !== APP_BUILD_ID;

        if (!isDifferent) {
          clearAttemptedUpdateBuild();
          return 'latest';
        }

        // Prevent infinite loop if a proxy/CDN/browser briefly serves an old bundle right after reload
        if (!manual && getAttemptedUpdateBuild() === remote.buildId) {
          return 'latest';
        }

        setPendingUpdate({
          version: remote.version,
          previousVersion: APP_VERSION !== remote.version ? APP_VERSION : undefined,
          buildId: remote.buildId,
          reason: 'version_change',
        });
        return 'updated';
      } finally {
        setIsChecking(false);
      }
    },
    []
  );

  const confirmUpdateAndReset = useCallback(async () => {
    if (confirmingRef.current) return;
    confirmingRef.current = true;
    setIsUpdating(true);
    const target = pendingUpdate;
    const targetBuildId = target?.buildId || APP_BUILD_ID;
    markUpdateAttempted(targetBuildId);
    await resetCacheServiceWorkerAndReload({
      version: target?.version || APP_VERSION,
      previousVersion: target?.previousVersion,
      buildId: targetBuildId,
      reason: target?.reason || 'version_change',
    });
  }, [pendingUpdate]);

  const forceResetCacheAndReload = useCallback(async () => {
    if (confirmingRef.current) return;
    confirmingRef.current = true;
    setIsUpdating(true);
    await resetCacheServiceWorkerAndReload({
      version: APP_VERSION,
      buildId: APP_BUILD_ID,
      reason: 'manual_reset',
    });
  }, []);

  useEffect(() => {
    let swInterval: number | null = null;

    registerSW({
      immediate: true,
      onNeedRefresh() {
        setPendingUpdate((prev) =>
          prev ?? {
            version: APP_VERSION,
            buildId: APP_BUILD_ID,
            reason: 'service_worker',
          }
        );
      },
      onRegisteredSW(_swUrl, registration) {
        if (!registration) return;
        swInterval = window.setInterval(() => {
          if (document.visibilityState === 'visible') {
            void registration.update().catch(() => {});
          }
        }, VERSION_POLL_INTERVAL_MS);
      },
    });

    const initTimer = window.setTimeout(() => {
      void checkForUpdate(false);
    }, 2000);

    const pollTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void checkForUpdate(false);
      }
    }, VERSION_POLL_INTERVAL_MS);

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void checkForUpdate(false);
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      window.clearTimeout(initTimer);
      window.clearInterval(pollTimer);
      if (swInterval !== null) window.clearInterval(swInterval);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [checkForUpdate]);

  const dismissUpdatedNotice = useCallback(() => {
    setUpdatedNotice(null);
  }, []);

  return {
    currentVersion: APP_VERSION,
    currentBuildId: APP_BUILD_ID,
    pendingUpdate,
    isUpdating,
    confirmUpdateAndReset,
    updatedNotice,
    dismissUpdatedNotice,
    isChecking,
    checkForUpdate,
    forceResetCacheAndReload,
  };
}
