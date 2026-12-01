/* @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const remove = vi.fn().mockResolvedValue(undefined);
const addListener = vi.fn().mockResolvedValue({ remove });

vi.mock('@capacitor/app', () => ({
  App: {
    addListener,
  },
}));

const {
  ENTITLEMENT_FOREGROUND_REFRESH_COOLDOWN_MS,
  attachEntitlementForegroundResumeRefresh,
  shouldRefreshEntitlementOnForeground,
} = await import('../entitlementForegroundResume');

describe('shouldRefreshEntitlementOnForeground', () => {
  it('allows the first resume immediately', () => {
    expect(shouldRefreshEntitlementOnForeground(null, 1_000)).toBe(true);
  });

  it('blocks resumes inside the cooldown window', () => {
    const last = 10_000;
    expect(
      shouldRefreshEntitlementOnForeground(
        last,
        last + ENTITLEMENT_FOREGROUND_REFRESH_COOLDOWN_MS - 1
      )
    ).toBe(false);
  });

  it('allows resumes after the cooldown elapses', () => {
    const last = 10_000;
    expect(
      shouldRefreshEntitlementOnForeground(
        last,
        last + ENTITLEMENT_FOREGROUND_REFRESH_COOLDOWN_MS
      )
    ).toBe(true);
  });
});

describe('attachEntitlementForegroundResumeRefresh', () => {
  beforeEach(() => {
    addListener.mockClear();
    remove.mockClear();
    addListener.mockResolvedValue({ remove });
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'visible',
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('fires onForeground when appStateChange becomes active', async () => {
    const onForeground = vi.fn();
    const onEveryResume = vi.fn();
    let nowMs = 1_000_000;
    const dispose = await attachEntitlementForegroundResumeRefresh({
      onForeground,
      onEveryResume,
      now: () => nowMs,
      cooldownMs: 30_000,
    });

    expect(addListener).toHaveBeenCalledWith('appStateChange', expect.any(Function));
    const handler = addListener.mock.calls[0][1] as (payload: { isActive: boolean }) => void;

    handler({ isActive: true });
    expect(onEveryResume).toHaveBeenCalledTimes(1);
    expect(onForeground).toHaveBeenCalledTimes(1);

    // Inside cooldown — network refresh blocked, but local clock fold still runs.
    nowMs += 5_000;
    handler({ isActive: true });
    expect(onEveryResume).toHaveBeenCalledTimes(2);
    expect(onForeground).toHaveBeenCalledTimes(1);

    nowMs += 30_000;
    handler({ isActive: true });
    expect(onEveryResume).toHaveBeenCalledTimes(3);
    expect(onForeground).toHaveBeenCalledTimes(2);

    // Inactive transitions never refresh.
    handler({ isActive: false });
    expect(onEveryResume).toHaveBeenCalledTimes(3);
    expect(onForeground).toHaveBeenCalledTimes(2);

    dispose();
    expect(remove).toHaveBeenCalledTimes(1);

    // After dispose, further events are ignored.
    nowMs += 60_000;
    handler({ isActive: true });
    expect(onEveryResume).toHaveBeenCalledTimes(3);
    expect(onForeground).toHaveBeenCalledTimes(2);
  });

  it('fires onForeground when document becomes visible again', async () => {
    const onForeground = vi.fn();
    let visibility: DocumentVisibilityState = 'hidden';
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => visibility,
    });

    let nowMs = 2_000_000;
    const dispose = await attachEntitlementForegroundResumeRefresh({
      onForeground,
      now: () => nowMs,
      cooldownMs: 30_000,
    });

    visibility = 'visible';
    document.dispatchEvent(new Event('visibilitychange'));
    expect(onForeground).toHaveBeenCalledTimes(1);

    dispose();
  });
});
