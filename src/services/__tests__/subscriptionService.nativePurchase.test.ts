/* @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const memory = new Map<string, string>();

const triggerProPurchaseCelebration = vi.fn().mockResolvedValue(undefined);

const isCapacitorNativePlatform = vi.hoisted(() => vi.fn(() => true));

type CustomerInfoLike = {
  entitlements: {
    active: Record<
      string,
      {
        productIdentifier?: string;
        expirationDate?: string | null;
      }
    >;
  };
};

function activeCustomerInfo(
  productIdentifier = 'up_pro_monthly',
  expirationDate: string | null = '2099-01-01T00:00:00.000Z'
) : CustomerInfoLike {
  return {
    entitlements: {
      active: {
        pro: {
          productIdentifier,
          expirationDate,
        },
      },
    },
  };
}

function inactiveCustomerInfo(): CustomerInfoLike {
  return { entitlements: { active: {} } };
}

const revenueCat = vi.hoisted(() => ({
  isRevenueCatConfiguredFromEnv: vi.fn(() => true),
  isRevenueCatNativeBillingAvailable: vi.fn(() => true),
  logInRevenueCatUser: vi.fn().mockResolvedValue(undefined),
  purchaseRevenueCatPro: vi.fn(),
  restoreRevenueCatPurchases: vi.fn(),
  fetchRevenueCatCustomerInfo: vi.fn().mockResolvedValue(null),
  fetchRevenueCatEntitlement: vi.fn().mockResolvedValue(null),
  parseEntitlement: vi.fn((info: {
    entitlements?: { active?: Record<string, { productIdentifier?: string; expirationDate?: string | null }> };
  }) => {
    const active = info?.entitlements?.active?.pro;
    if (!active) {
      return { active: false, productIdentifier: null, expiresDate: null };
    }
    return {
      active: true,
      productIdentifier: active.productIdentifier ?? null,
      expiresDate: active.expirationDate ?? null,
    };
  }),
  readLocallySyncedReferrer: vi.fn(() => null),
  setReferrerAttribute: vi.fn().mockResolvedValue(undefined),
}));

const syncProEntitlementToServer = vi.hoisted(() =>
  vi.fn().mockResolvedValue({
    ok: true,
    active: true,
    subscriptionStatus: 'pro',
    proExpiresAt: '2099-01-01T00:00:00.000Z',
    promoExpiresAt: null,
    rcExpiresAt: '2099-01-01T00:00:00.000Z',
    planId: 'up_pro_monthly',
  })
);

vi.mock('../hapticService', () => ({
  hapticService: {
    triggerProPurchaseCelebration,
    triggerProPurchaseIntent: vi.fn().mockResolvedValue(undefined),
  },
}));

vi.mock('../../lib/capacitorPlatform', () => ({
  isCapacitorNativePlatform: () => isCapacitorNativePlatform(),
}));

vi.mock('../revenueCatService', () => ({
  isRevenueCatConfiguredFromEnv: revenueCat.isRevenueCatConfiguredFromEnv,
  isRevenueCatNativeBillingAvailable: revenueCat.isRevenueCatNativeBillingAvailable,
  logInRevenueCatUser: revenueCat.logInRevenueCatUser,
  purchaseRevenueCatPro: revenueCat.purchaseRevenueCatPro,
  restoreRevenueCatPurchases: revenueCat.restoreRevenueCatPurchases,
  fetchRevenueCatCustomerInfo: revenueCat.fetchRevenueCatCustomerInfo,
  fetchRevenueCatEntitlement: revenueCat.fetchRevenueCatEntitlement,
  parseEntitlement: revenueCat.parseEntitlement,
  readLocallySyncedReferrer: revenueCat.readLocallySyncedReferrer,
  setReferrerAttribute: revenueCat.setReferrerAttribute,
}));

vi.mock('../subscriptionSyncService', () => ({
  syncProEntitlementToServer,
}));

vi.mock('../../lib/safeLocalStorage', () => ({
  safeGetItem: (key: string) => memory.get(key) ?? null,
  safeSetItem: (key: string, value: string) => {
    memory.set(key, value);
  },
  safeRemoveItem: (key: string) => {
    memory.delete(key);
  },
}));

const { useAuthStore } = await import('../../stores/authStore');
const { useEntitlementStore } = await import('../../stores/entitlementStore');
const { purchaseProSubscription, restorePurchasesFromDevice, syncCustomerInfo } =
  await import('../subscriptionService');

function seedSignedInBuyer(): void {
  useEntitlementStore.getState().hydrateEntitlement({
    purchaseStatus: 'owned',
    subscriptionStatus: 'free',
    planId: 'core_lifetime_099',
    proExpiresAt: null,
    promoExpiresAt: null,
    proPurchaseCooldownUntil: null,
    isGenesisEarlyBird: false,
    genesisSeatNumber: null,
  });
  useAuthStore.setState({
    status: 'signed-in',
    uid: 'rc-buyer',
    displayName: 'Buyer',
    email: 'buyer@example.com',
    firebaseDisplayName: 'Buyer',
    photoURL: null,
    isAnonymous: false,
  });
  useEntitlementStore.getState().bindEntitlementSession('rc-buyer');
}

describe('subscription service native purchase dual-track', () => {
  beforeEach(() => {
    memory.clear();
    vi.useFakeTimers();
    triggerProPurchaseCelebration.mockClear();
    syncProEntitlementToServer.mockReset();
    syncProEntitlementToServer.mockResolvedValue({
      ok: true,
      active: true,
      subscriptionStatus: 'pro',
      proExpiresAt: '2099-01-01T00:00:00.000Z',
      promoExpiresAt: null,
      rcExpiresAt: '2099-01-01T00:00:00.000Z',
      planId: 'up_pro_monthly',
    });
    revenueCat.purchaseRevenueCatPro.mockReset();
    revenueCat.restoreRevenueCatPurchases.mockReset();
    revenueCat.fetchRevenueCatCustomerInfo.mockReset();
    revenueCat.fetchRevenueCatCustomerInfo.mockResolvedValue(null);
    revenueCat.logInRevenueCatUser.mockClear();
    revenueCat.readLocallySyncedReferrer.mockReturnValue(null);
    revenueCat.setReferrerAttribute.mockReset();
    revenueCat.setReferrerAttribute.mockResolvedValue(undefined);
    revenueCat.isRevenueCatConfiguredFromEnv.mockReturnValue(true);
    revenueCat.isRevenueCatNativeBillingAvailable.mockReturnValue(true);
    isCapacitorNativePlatform.mockReturnValue(true);
  });

  afterEach(() => {
    vi.useRealTimers();
    memory.clear();
    useEntitlementStore.getState().resetEntitlement();
    useAuthStore.getState().setSignedOut();
  });

  it('unlocks local Pro immediately from RC customerInfo and backgrounds hard-sync', async () => {
    seedSignedInBuyer();
    const customerInfo = activeCustomerInfo();
    revenueCat.purchaseRevenueCatPro.mockResolvedValue({
      ok: true,
      snapshot: {
        active: true,
        productIdentifier: 'up_pro_monthly',
        expiresDate: '2099-01-01T00:00:00.000Z',
      },
      customerInfo,
    });
    syncProEntitlementToServer
      .mockResolvedValueOnce({ ok: false, reason: 'verification-failed' })
      .mockResolvedValue({
        ok: true,
        active: true,
        subscriptionStatus: 'pro',
        proExpiresAt: '2099-01-01T00:00:00.000Z',
        promoExpiresAt: null,
        rcExpiresAt: '2099-01-01T00:00:00.000Z',
        planId: 'up_pro_monthly',
      });

    // Dual-track: purchase resolves after RC syncCustomerInfo — does not await hard-sync retries.
    const result = await purchaseProSubscription();
    expect(result.ok).toBe(true);
    expect(useEntitlementStore.getState().isPro).toBe(true);
    expect(useEntitlementStore.getState().subscriptionStatus).toBe('pro');
    expect(useEntitlementStore.getState().proPurchaseCooldownUntil).toBeTruthy();
    expect(triggerProPurchaseCelebration).toHaveBeenCalledTimes(1);
    // First background activate attempt fires immediately (no sleep).
    expect(syncProEntitlementToServer).toHaveBeenCalledTimes(1);
    expect(syncProEntitlementToServer).toHaveBeenCalledWith(
      expect.objectContaining({ intent: 'activate', source: 'revenuecat' })
    );

    // Retry after 1s still runs in background.
    await vi.advanceTimersByTimeAsync(1000);
    await Promise.resolve();
    await Promise.resolve();
    expect(syncProEntitlementToServer).toHaveBeenCalledTimes(2);
  });

  it('keeps local Pro unlocked when background hard-sync never confirms', async () => {
    seedSignedInBuyer();
    revenueCat.purchaseRevenueCatPro.mockResolvedValue({
      ok: true,
      snapshot: {
        active: true,
        productIdentifier: 'up_pro_monthly',
        expiresDate: '2099-01-01T00:00:00.000Z',
      },
      customerInfo: activeCustomerInfo(),
    });
    syncProEntitlementToServer.mockResolvedValue({ ok: false, reason: 'network' });

    const result = await purchaseProSubscription();
    expect(result.ok).toBe(true);
    expect(useEntitlementStore.getState().isPro).toBe(true);
    expect(triggerProPurchaseCelebration).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1000 + 3000 + 8000);
    await Promise.resolve();
    await Promise.resolve();

    expect(useEntitlementStore.getState().isPro).toBe(true);
    expect(syncProEntitlementToServer.mock.calls.length).toBeGreaterThanOrEqual(4);
  });

  it('rejects active snapshot without a valid expiry without dirtying store or arming cooldown', async () => {
    seedSignedInBuyer();
    revenueCat.purchaseRevenueCatPro.mockResolvedValue({
      ok: true,
      snapshot: {
        active: true,
        productIdentifier: 'up_pro_monthly',
        expiresDate: null,
      },
      customerInfo: activeCustomerInfo('up_pro_monthly', null),
    });

    const before = useEntitlementStore.getState();
    const result = await purchaseProSubscription();
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe('invalid-expiry');

    const after = useEntitlementStore.getState();
    // WHY: syncCustomerInfo must skip incomplete active snapshots — no expired/planId/cooldown residue.
    expect(after.isPro).toBe(false);
    expect(after.subscriptionStatus).toBe('free');
    expect(after.planId).toBe(before.planId);
    expect(after.proPurchaseCooldownUntil).toBeNull();
    expect(syncProEntitlementToServer).not.toHaveBeenCalled();
    expect(triggerProPurchaseCelebration).not.toHaveBeenCalled();
  });

  it('listener-style syncCustomerInfo skips incomplete active without wiping existing Pro', async () => {
    seedSignedInBuyer();
    useEntitlementStore.getState().commitServerProEntitlement({
      subscriptionStatus: 'pro',
      proExpiresAt: '2099-01-01T00:00:00.000Z',
      promoExpiresAt: null,
      rcExpiresAt: '2099-01-01T00:00:00.000Z',
      planId: 'up_pro_monthly',
      armPurchaseCooldown: false,
    });
    syncCustomerInfo(activeCustomerInfo('up_pro_monthly', null) as never);

    expect(useEntitlementStore.getState().isPro).toBe(true);
    expect(useEntitlementStore.getState().subscriptionStatus).toBe('pro');
    expect(useEntitlementStore.getState().proExpiresAt).toBe('2099-01-01T00:00:00.000Z');
  });

  it('returns cancelled silently when the user dismisses StoreKit', async () => {
    seedSignedInBuyer();
    revenueCat.purchaseRevenueCatPro.mockRejectedValue({
      code: 'PURCHASE_CANCELLED_ERROR',
      userCancelled: true,
      message: 'Purchase was cancelled.',
    });

    const result = await purchaseProSubscription();
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe('cancelled');
    expect(useEntitlementStore.getState().isPro).toBe(false);
    expect(triggerProPurchaseCelebration).not.toHaveBeenCalled();
  });

  it('blocks inactive restore reconcile while purchase cooldown protects SSOT', async () => {
    seedSignedInBuyer();
    useEntitlementStore.getState().commitServerProEntitlement({
      subscriptionStatus: 'pro',
      proExpiresAt: '2099-01-01T00:00:00.000Z',
      promoExpiresAt: null,
      rcExpiresAt: '2099-01-01T00:00:00.000Z',
      planId: 'up_pro_monthly',
      armPurchaseCooldown: true,
    });
    syncProEntitlementToServer.mockClear();
    revenueCat.restoreRevenueCatPurchases.mockResolvedValue({
      snapshot: {
        active: false,
        productIdentifier: null,
        expiresDate: null,
      },
      customerInfo: inactiveCustomerInfo(),
    });

    const result = await restorePurchasesFromDevice();

    expect(result.outcome).toBe('no_receipt');
    expect(result.proActive).toBe(true);
    expect(useEntitlementStore.getState().isPro).toBe(true);
    expect(syncProEntitlementToServer).not.toHaveBeenCalled();
  });

  it('preserves cross-platform cloud Pro when iOS restore finds no StoreKit receipt', async () => {
    seedSignedInBuyer();
    useEntitlementStore.getState().commitServerProEntitlement({
      subscriptionStatus: 'pro',
      proExpiresAt: '2099-01-01T00:00:00.000Z',
      promoExpiresAt: null,
      rcExpiresAt: '2099-01-01T00:00:00.000Z',
      planId: 'up_pro_monthly',
      armPurchaseCooldown: false,
    });
    syncProEntitlementToServer.mockClear();
    revenueCat.restoreRevenueCatPurchases.mockResolvedValue({
      snapshot: {
        active: false,
        productIdentifier: null,
        expiresDate: null,
      },
      customerInfo: inactiveCustomerInfo(),
    });

    const result = await restorePurchasesFromDevice();

    expect(result.outcome).toBe('no_receipt');
    expect(result.proActive).toBe(true);
    expect(useEntitlementStore.getState().isPro).toBe(true);
    expect(syncProEntitlementToServer).not.toHaveBeenCalled();
  });

  it('routes PRODUCT_ALREADY_PURCHASED into getCustomerInfo / restore dual-track', async () => {
    seedSignedInBuyer();
    revenueCat.purchaseRevenueCatPro.mockRejectedValue({
      code: 'PRODUCT_ALREADY_PURCHASED_ERROR',
      message: 'This product has already been purchased.',
    });
    revenueCat.fetchRevenueCatCustomerInfo.mockResolvedValue(activeCustomerInfo());

    const result = await purchaseProSubscription();

    expect(result.ok).toBe(true);
    expect(revenueCat.fetchRevenueCatCustomerInfo).toHaveBeenCalled();
    expect(useEntitlementStore.getState().isPro).toBe(true);
    expect(triggerProPurchaseCelebration).toHaveBeenCalledTimes(1);
  });

  it('classifies restore without valid expiry', async () => {
    seedSignedInBuyer();
    revenueCat.restoreRevenueCatPurchases.mockResolvedValue({
      snapshot: {
        active: true,
        productIdentifier: 'up_pro_monthly',
        expiresDate: null,
      },
      customerInfo: activeCustomerInfo('up_pro_monthly', null),
    });

    const result = await restorePurchasesFromDevice();
    expect(result.outcome).toBe('invalid_expiry');
    expect(result.proActive).toBe(false);
    expect(syncProEntitlementToServer).not.toHaveBeenCalled();
  });

  it('unlocks restore immediately and backgrounds hard-sync (no sync_failed on UI path)', async () => {
    seedSignedInBuyer();
    revenueCat.restoreRevenueCatPurchases.mockResolvedValue({
      snapshot: {
        active: true,
        productIdentifier: 'up_pro_monthly',
        expiresDate: '2099-01-01T00:00:00.000Z',
      },
      customerInfo: activeCustomerInfo(),
    });
    syncProEntitlementToServer.mockResolvedValue({ ok: false, reason: 'network' });

    const result = await restorePurchasesFromDevice();

    expect(result.outcome).toBe('restored');
    expect(result.proActive).toBe(true);
    expect(useEntitlementStore.getState().isPro).toBe(true);

    await vi.advanceTimersByTimeAsync(1000 + 3000 + 8000);
    await Promise.resolve();
    expect(syncProEntitlementToServer.mock.calls.length).toBeGreaterThanOrEqual(1);
  });

  it('aborts background hard-sync retries after purchaser signs out without locking UI unlock', async () => {
    seedSignedInBuyer();
    revenueCat.purchaseRevenueCatPro.mockResolvedValue({
      ok: true,
      snapshot: {
        active: true,
        productIdentifier: 'up_pro_monthly',
        expiresDate: '2099-01-01T00:00:00.000Z',
      },
      customerInfo: activeCustomerInfo(),
    });
    syncProEntitlementToServer.mockResolvedValue({ ok: false, reason: 'network' });

    const result = await purchaseProSubscription();
    expect(result.ok).toBe(true);
    expect(useEntitlementStore.getState().isPro).toBe(true);

    // Let first background activate attempt finish, then revoke session before retries.
    await Promise.resolve();
    await Promise.resolve();
    expect(syncProEntitlementToServer).toHaveBeenCalledTimes(1);

    useAuthStore.getState().setSignedOut();
    useEntitlementStore.getState().bindEntitlementSession(null);
    await vi.advanceTimersByTimeAsync(1000 + 3000 + 8000);
    await Promise.resolve();

    expect(syncProEntitlementToServer).toHaveBeenCalledTimes(1);
  });

  it('allows promo-only Pro to purchase without already-pro block', async () => {
    seedSignedInBuyer();
    useEntitlementStore.getState().hydrateEntitlement({
      purchaseStatus: 'owned',
      subscriptionStatus: 'pro',
      planId: null,
      proExpiresAt: null,
      promoExpiresAt: '2099-01-01T00:00:00.000Z',
      effectiveUntil: '2099-01-01T00:00:00.000Z',
      promoCreditMs: 60 * 24 * 60 * 60 * 1000,
      promoPaused: false,
    });
    revenueCat.purchaseRevenueCatPro.mockResolvedValue({
      ok: true,
      snapshot: {
        active: true,
        productIdentifier: 'up_pro_annual',
        expiresDate: '2099-06-01T00:00:00.000Z',
      },
      customerInfo: activeCustomerInfo('up_pro_annual', '2099-06-01T00:00:00.000Z'),
    });
    syncProEntitlementToServer.mockResolvedValue({
      ok: true,
      active: true,
      subscriptionStatus: 'pro',
      proExpiresAt: '2099-06-01T00:00:00.000Z',
      promoExpiresAt: '2099-01-01T00:00:00.000Z',
      rcExpiresAt: '2099-06-01T00:00:00.000Z',
      planId: 'up_pro_annual',
    });

    const result = await purchaseProSubscription('annual');
    expect(result.ok).toBe(true);
    expect(revenueCat.purchaseRevenueCatPro).toHaveBeenCalled();
  });

  it('surfaces no-offerings when RevenueCat returns empty current offering', async () => {
    seedSignedInBuyer();
    revenueCat.purchaseRevenueCatPro.mockResolvedValue({
      ok: false,
      reason: 'no-offerings',
    });

    const result = await purchaseProSubscription();
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe('no-offerings');
    expect(syncProEntitlementToServer).not.toHaveBeenCalled();
  });

  it('refuses native simulation when RC API key is missing from the bundle', async () => {
    seedSignedInBuyer();
    revenueCat.isRevenueCatConfiguredFromEnv.mockReturnValue(false);
    revenueCat.isRevenueCatNativeBillingAvailable.mockReturnValue(false);
    isCapacitorNativePlatform.mockReturnValue(true);

    const result = await purchaseProSubscription();
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe('billing-unavailable');
    expect(revenueCat.purchaseRevenueCatPro).not.toHaveBeenCalled();
    expect(syncProEntitlementToServer).not.toHaveBeenCalled();
  });
});
