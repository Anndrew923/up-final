import type { PluginListenerHandle } from '@capacitor/core';
import { App } from '@capacitor/app';

/** Min gap between foreground entitlement refreshes — Control Center / sheet churn. */
export const ENTITLEMENT_FOREGROUND_REFRESH_COOLDOWN_MS = 30_000;

/**
 * Pure throttle gate for resume refresh.
 * WHY: Rapid appState / visibility flips must not spam RC + Firestore.
 */
export function shouldRefreshEntitlementOnForeground(
  lastRefreshAtMs: number | null,
  nowMs: number,
  cooldownMs: number = ENTITLEMENT_FOREGROUND_REFRESH_COOLDOWN_MS
): boolean {
  if (lastRefreshAtMs == null) return true;
  return nowMs - lastRefreshAtMs >= cooldownMs;
}

export type AttachEntitlementForegroundResumeOptions = {
  /**
   * Throttled path — RC / Firestore reconcile.
   * WHY: Separated from `onEveryResume` so local clock fold is never delayed by cooldown.
   */
  onForeground: () => void;
  /** Fires on every resume (no throttle) — local-only clock fold. */
  onEveryResume?: () => void;
  /** Injectable clock for tests. */
  now?: () => number;
  cooldownMs?: number;
};

/**
 * Listen for native `appStateChange` + web `visibilitychange` and invoke resume callbacks
 * when the surface becomes active. Network refresh is cooldown-gated; local fold is not.
 * Returns a disposer that removes both listeners.
 */
export async function attachEntitlementForegroundResumeRefresh(
  options: AttachEntitlementForegroundResumeOptions
): Promise<() => void> {
  const {
    onForeground,
    onEveryResume,
    now = () => Date.now(),
    cooldownMs = ENTITLEMENT_FOREGROUND_REFRESH_COOLDOWN_MS,
  } = options;

  let disposed = false;
  let lastRefreshAtMs: number | null = null;
  let appStateHandle: PluginListenerHandle | null = null;

  const tryRun = () => {
    if (disposed) return;
    // WHY: Always fold local expiry first — cooldown must not leave a stale Pro badge.
    onEveryResume?.();
    const nowMs = now();
    if (!shouldRefreshEntitlementOnForeground(lastRefreshAtMs, nowMs, cooldownMs)) return;
    lastRefreshAtMs = nowMs;
    onForeground();
  };

  const onVisibilityChange = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      tryRun();
    }
  };

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibilityChange);
  }

  try {
    appStateHandle = await App.addListener('appStateChange', ({ isActive }) => {
      if (isActive) tryRun();
    });
  } catch (error) {
    // WHY: Web / missing plugin must still keep visibilitychange path.
    console.warn('[entitlement] appStateChange listener unavailable', error);
  }

  return () => {
    disposed = true;
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', onVisibilityChange);
    }
    if (appStateHandle) {
      try {
        // WHY: Capacitor returns a Promise; tests / stub plugins may return void.
        void Promise.resolve(appStateHandle.remove()).catch(() => undefined);
      } catch {
        // ignore detach errors
      }
      appStateHandle = null;
    }
  };
}
