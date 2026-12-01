import type { CustomerInfo } from '@revenuecat/purchases-capacitor';
import { hasCoreAccess, hasProAccess, isValidActiveProExpiry } from '../logic/core/entitlement';
import {
  isProductAlreadyPurchasedError,
  isPurchaseCancelledError,
} from '../logic/core/revenueCatPurchaseErrors';
import type { PurchaseProFailureReason } from '../logic/core/purchaseProUiFailure';
import {
  DEFAULT_PRO_SUBSCRIPTION_PLAN,
  type ProSubscriptionPlanId,
} from '../config/proSubscriptionPlans';
import { isCapacitorNativePlatform } from '../lib/capacitorPlatform';
import { useAuthStore } from '../stores/authStore';
import { useEntitlementStore } from '../stores/entitlementStore';
import { loadPersistedEntitlement } from './entitlementPersistenceService';
import { hapticService } from './hapticService';
import {
  fetchRevenueCatCustomerInfo,
  isRevenueCatConfiguredFromEnv,
  isRevenueCatNativeBillingAvailable,
  logInRevenueCatUser,
  parseEntitlement,
  purchaseRevenueCatPro,
  readLocallySyncedReferrer,
  restoreRevenueCatPurchases,
  setReferrerAttribute,
  type RevenueCatEntitlementSnapshot,
} from './revenueCatService';
import {
  syncProEntitlementToServer,
  type SyncProEntitlementResult,
} from './subscriptionSyncService';
import {
  fetchRedeemedReferrerCode,
  logEntitlementSync,
  shouldPreserveLocalProAgainstInactiveStore,
} from './userEntitlementService';

export type PurchaseProResult =
  | { ok: true }
  | {
      ok: false;
      reason: PurchaseProFailureReason;
    };

/**
 * Discrete restore outcomes for precise Settings / purchase UI copy.
 * NOTE: `sync_failed` is retained for mapper/i18n compatibility. Dual-track restore unlocks
 * from RC immediately and backgrounds hard-sync, so the UI path no longer returns it.
 */
export type RestorePurchasesOutcome =
  | 'restored'
  | 'no_receipt'
  | 'invalid_expiry'
  | 'sync_failed'
  | 'failed';

export interface RestorePurchasesResult {
  outcome: RestorePurchasesOutcome;
  proActive: boolean;
}

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
const YEAR_DAYS_MS = 365 * 24 * 60 * 60 * 1000;

/** Retry cadence while awaiting Firestore hard-sync — RC REST often lags Play purchase. */
const SERVER_SYNC_RETRY_DELAYS_MS = [1000, 3000, 8000] as const;

function buildSimulatedProSnapshot(
  planId: ProSubscriptionPlanId = DEFAULT_PRO_SUBSCRIPTION_PLAN
): RevenueCatEntitlementSnapshot {
  const isAnnual = planId === 'annual';
  return {
    active: true,
    productIdentifier: isAnnual ? 'pro_annual_1499' : 'pro_monthly_099',
    expiresDate: new Date(Date.now() + (isAnnual ? YEAR_DAYS_MS : THIRTY_DAYS_MS)).toISOString(),
  };
}

/**
 * WHY: Require active + future expiry before celebrating a durable Pro grant so we never
 * unlock from a charge that cannot produce a valid `proExpiresAt`.
 */
function isHardSyncEligibleSnapshot(snapshot: RevenueCatEntitlementSnapshot): boolean {
  return snapshot.active === true && isValidActiveProExpiry(snapshot.expiresDate);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

type ConfirmedServerPro = {
  ok: true;
  active: true;
  subscriptionStatus: 'pro' | 'grace';
  proExpiresAt: string;
  promoExpiresAt: string | null;
  rcExpiresAt: string | null;
  effectiveUntil?: string | null;
  promoCreditMs?: number | null;
  promoPaused?: boolean;
  planId: string | null;
};

function isConfirmedServerPro(sync: SyncProEntitlementResult): sync is ConfirmedServerPro {
  return (
    sync.ok === true &&
    sync.active === true &&
    (sync.subscriptionStatus === 'pro' || sync.subscriptionStatus === 'grace') &&
    typeof sync.proExpiresAt === 'string' &&
    isValidActiveProExpiry(sync.proExpiresAt)
  );
}

function restoreOk(proActive: boolean): RestorePurchasesResult {
  return { outcome: 'restored', proActive };
}

function restoreFail(
  outcome: Exclude<RestorePurchasesOutcome, 'restored'>
): RestorePurchasesResult {
  return { outcome, proActive: false };
}

/**
 * Single source of truth for applying a RevenueCat `CustomerInfo` into React state + local cache.
 *
 * Design Intent (WHY):
 * 不依賴非同步 Listener 推播；交易回傳當下同步更新 React 狀態樹與本地快取，
 * 避免使用者返回主控台時顯示過期未解鎖狀態。Firestore hard-sync 可背景進行，但不得阻塞此路徑。
 *
 * Gate: active-without-valid-expiry is **never** written. Writing it would normalize to
 * `expired`, optionally arm a false cooldown, and let listener races wipe a valid Pro grant.
 */
export function syncCustomerInfo(
  customerInfo: CustomerInfo,
  options: { armPurchaseCooldown?: boolean } = {}
): RevenueCatEntitlementSnapshot {
  const snapshot = parseEntitlement(customerInfo);
  if (snapshot.active && !isValidActiveProExpiry(snapshot.expiresDate)) {
    logEntitlementSync('rc-sync-skipped-invalid-expiry', {
      productIdentifier: snapshot.productIdentifier,
    });
    return snapshot;
  }

  useEntitlementStore.getState().applyRevenueCatEntitlement(snapshot);
  // WHY: Dual-track unlocks UI before Firestore confirms — arm cooldown so lagging inactive
  // RC reconcile cannot wipe the badge during the cloud hard-sync window.
  if (options.armPurchaseCooldown && isHardSyncEligibleSnapshot(snapshot)) {
    useEntitlementStore.getState().armProPurchaseCooldown();
  }
  return snapshot;
}

/**
 * Blocking hard-sync with bounded retries (used by simulation + background dual-track).
 * WHY: Firestore remains cloud SSOT for ladder/Dyno; UI no longer awaits this on native RC.
 */
async function awaitHardSyncProEntitlement(
  source: 'revenuecat' | 'client-simulation',
  snapshot: RevenueCatEntitlementSnapshot,
  purchaserUid: string
): Promise<ConfirmedServerPro | null> {
  const sessionMatches = () => useAuthStore.getState().uid === purchaserUid;

  if (!sessionMatches()) return null;

  const first = await syncProEntitlementToServer({ source, snapshot, intent: 'activate' });
  if (isConfirmedServerPro(first)) return first;

  for (const delayMs of SERVER_SYNC_RETRY_DELAYS_MS) {
    await sleep(delayMs);
    if (!sessionMatches()) return null;
    const next = await syncProEntitlementToServer({ source, snapshot, intent: 'activate' });
    if (isConfirmedServerPro(next)) return next;
  }

  return null;
}

function commitConfirmedProLocally(
  sync: ConfirmedServerPro,
  options: { armPurchaseCooldown: boolean }
): void {
  useEntitlementStore.getState().commitServerProEntitlement({
    subscriptionStatus: sync.subscriptionStatus,
    proExpiresAt: sync.proExpiresAt,
    rcExpiresAt: sync.rcExpiresAt,
    promoExpiresAt: sync.promoExpiresAt,
    effectiveUntil: sync.effectiveUntil ?? sync.proExpiresAt,
    promoCreditMs: sync.promoCreditMs,
    promoPaused: sync.promoPaused,
    planId: sync.planId,
    armPurchaseCooldown: options.armPurchaseCooldown,
  });
}

/**
 * Coalesce concurrent background hard-syncs per uid.
 * WHY: purchase + already-purchased + restore can overlap; duplicate activate calls burn Firestore.
 */
let backgroundHardSyncUid: string | null = null;

/** Fire-and-forget cloud mirror after local RC unlock — never blocks Paywall dismiss. */
function scheduleBackgroundHardSync(
  snapshot: RevenueCatEntitlementSnapshot,
  purchaserUid: string,
  options: { armPurchaseCooldown: boolean }
): void {
  if (backgroundHardSyncUid === purchaserUid) {
    logEntitlementSync('background-hard-sync-coalesced', { uid: purchaserUid });
    return;
  }
  backgroundHardSyncUid = purchaserUid;
  void (async () => {
    try {
      const synced = await awaitHardSyncProEntitlement('revenuecat', snapshot, purchaserUid);
      if (!synced) {
        logEntitlementSync('background-hard-sync-unconfirmed', {
          uid: purchaserUid,
          productIdentifier: snapshot.productIdentifier,
        });
        return;
      }
      if (useAuthStore.getState().uid !== purchaserUid) return;
      commitConfirmedProLocally(synced, options);
    } finally {
      if (backgroundHardSyncUid === purchaserUid) {
        backgroundHardSyncUid = null;
      }
    }
  })();
}

function mapRestoreFailureToPurchaseReason(outcome: RestorePurchasesOutcome): PurchaseProResult {
  if (outcome === 'no_receipt') {
    return { ok: false, reason: 'no-receipt' };
  }
  if (outcome === 'invalid_expiry') {
    return { ok: false, reason: 'invalid-expiry' };
  }
  if (outcome === 'sync_failed') {
    return { ok: false, reason: 'sync-failed' };
  }
  return { ok: false, reason: 'failed' };
}

/**
 * WHY: Automatically route ALREADY_PURCHASED store error to restorePurchases to prevent
 * deadlocks when app re-installs match store purchase state but lack local/Firestore snapshot.
 */
async function restoreAfterAlreadyPurchased(): Promise<PurchaseProResult> {
  const userId = useAuthStore.getState().uid;
  // WHY: "目前已訂閱" often means CustomerInfo is already active — refresh before full restore.
  if (userId && isRevenueCatNativeBillingAvailable()) {
    try {
      const fresh = await fetchRevenueCatCustomerInfo(userId);
      if (fresh) {
        const snapshot = syncCustomerInfo(fresh, { armPurchaseCooldown: true });
        if (isHardSyncEligibleSnapshot(snapshot) && hasProAccess(useEntitlementStore.getState())) {
          scheduleBackgroundHardSync(snapshot, userId, { armPurchaseCooldown: true });
          void hapticService.triggerProPurchaseCelebration();
          return { ok: true };
        }
      }
    } catch {
      // Fall through to restorePurchasesFromDevice.
    }
  }

  const restored = await restorePurchasesFromDevice();
  if (restored.outcome === 'restored' && restored.proActive) {
    void hapticService.triggerProPurchaseCelebration();
    return { ok: true };
  }
  return mapRestoreFailureToPurchaseReason(restored.outcome);
}

/**
 * After purchasePackage, force-align Apple/Play receipt when entitlements were empty/stale.
 */
async function syncCustomerInfoWithFallback(
  customerInfo: CustomerInfo,
  userId: string,
  options: { armPurchaseCooldown: boolean }
): Promise<RevenueCatEntitlementSnapshot> {
  let snapshot = syncCustomerInfo(customerInfo, options);
  if (isHardSyncEligibleSnapshot(snapshot) && hasProAccess(useEntitlementStore.getState())) {
    return snapshot;
  }
  const fresh = await fetchRevenueCatCustomerInfo(userId);
  if (fresh) {
    snapshot = syncCustomerInfo(fresh, options);
  }
  return snapshot;
}

/**
 * Purchases Pro subscription using RevenueCat when configured on a native build.
 * Falls back to local simulation when RC keys are unset or on web (Phase 1 flow testing).
 *
 * Dual-track (native RC): syncCustomerInfo unlocks UI immediately; Firestore hard-sync runs
 * in the background and later commits server mirrors + cooldown.
 */
export async function purchaseProSubscription(
  planId: ProSubscriptionPlanId = DEFAULT_PRO_SUBSCRIPTION_PLAN
): Promise<PurchaseProResult> {
  const ent = useEntitlementStore.getState();
  const configuredFromEnv = isRevenueCatConfiguredFromEnv();
  const nativeBillingAvailable = isRevenueCatNativeBillingAvailable();
  console.info('[purchase]', {
    phase: 'enter',
    planId,
    configuredFromEnv,
    nativeBillingAvailable,
    hasProAccess: hasProAccess(ent),
    storeExpiresAt: ent.proExpiresAt,
    promoExpiresAt: ent.promoExpiresAt,
    effectiveUntil: ent.effectiveUntil ?? null,
    subscriptionStatus: ent.subscriptionStatus,
  });

  if (!hasCoreAccess(ent)) {
    return { ok: false, reason: 'core-required' };
  }
  if (hasProAccess(ent) && isValidActiveProExpiry(ent.proExpiresAt)) {
    // WHY: Promo-only users must still convert to paid; only block active store billing.
    console.warn('[purchase]', {
      phase: 'blocked-already-pro',
      storeExpiresAt: ent.proExpiresAt,
    });
    return { ok: false, reason: 'already-pro' };
  }

  const userId = useAuthStore.getState().uid;
  if (!userId) {
    return { ok: false, reason: 'auth-required' };
  }

  if (!configuredFromEnv || !nativeBillingAvailable) {
    // WHY: Native shells must never fake a StoreKit charge when the RC API key is missing
    // from the Vite bundle (e.g. VITE_RC_API_KEY_IOS unset). Simulation stays web/DEV-only.
    if (isCapacitorNativePlatform()) {
      console.warn('[purchase]', {
        phase: 'native-rc-unconfigured',
        configuredFromEnv,
        nativeBillingAvailable,
        hasIosKey: Boolean(import.meta.env.VITE_RC_API_KEY_IOS),
        hasAndroidKey: Boolean(import.meta.env.VITE_RC_API_KEY_ANDROID),
      });
      return { ok: false, reason: 'billing-unavailable' };
    }

    console.warn('[purchase]', {
      phase: 'simulation-fallback',
      configuredFromEnv,
      nativeBillingAvailable,
      hasIosKey: Boolean(import.meta.env.VITE_RC_API_KEY_IOS),
      hasAndroidKey: Boolean(import.meta.env.VITE_RC_API_KEY_ANDROID),
    });
    const snapshot = buildSimulatedProSnapshot(planId);
    // WHY: Simulation is not a store receipt — only unlock after Firestore accepts the grant.
    const synced = await awaitHardSyncProEntitlement('client-simulation', snapshot, userId);
    if (!synced) {
      return { ok: false, reason: 'failed' };
    }
    commitConfirmedProLocally(synced, { armPurchaseCooldown: true });
    void hapticService.triggerProPurchaseCelebration();
    return { ok: true };
  }

  try {
    await logInRevenueCatUser(userId);
    const purchase = await purchaseRevenueCatPro(userId, planId);
    if (!purchase.ok) {
      console.warn('[purchase]', { phase: 'rc-purchase-failed', reason: purchase.reason });
      if (purchase.reason === 'no-offerings' || purchase.reason === 'no-package') {
        return { ok: false, reason: 'no-offerings' };
      }
      return { ok: false, reason: 'billing-unavailable' };
    }

    // Track A — UI unlock from RC receipt (non-blocking for Paywall dismiss).
    const snapshot = await syncCustomerInfoWithFallback(purchase.customerInfo, userId, {
      armPurchaseCooldown: true,
    });
    if (!isHardSyncEligibleSnapshot(snapshot)) {
      return { ok: false, reason: 'invalid-expiry' };
    }

    void hapticService.triggerProPurchaseCelebration();
    // Track B — Firestore hard-sync in background (ladder / Dyno cloud SSOT).
    scheduleBackgroundHardSync(snapshot, userId, { armPurchaseCooldown: true });
    return { ok: true };
  } catch (error) {
    if (isPurchaseCancelledError(error)) {
      console.info('[purchase]', { phase: 'user-cancelled' });
      return { ok: false, reason: 'cancelled' };
    }
    if (isProductAlreadyPurchasedError(error)) {
      return restoreAfterAlreadyPurchased();
    }
    const message = error instanceof Error ? error.message : String(error);
    console.warn('[purchase]', { phase: 'rc-purchase-exception', message });
    return { ok: false, reason: 'failed' };
  }
}

/**
 * Restores purchases from RevenueCat on native when configured; otherwise uses local snapshot.
 * Dual-track: syncCustomerInfo unlocks immediately; Firestore hard-sync runs in background.
 */
export async function restorePurchasesFromDevice(): Promise<RestorePurchasesResult> {
  const userId = useAuthStore.getState().uid;
  if (userId && isRevenueCatNativeBillingAvailable()) {
    try {
      // WHY: Re-bind RC app user to the current Firebase uid before restore so Play
      // receipts transfer onto the signed-in identity after reinstall / account switch.
      await logInRevenueCatUser(userId);
      const restored = await restoreRevenueCatPurchases(userId);
      if (!restored) {
        return restoreFail('no_receipt');
      }

      const snapshot = syncCustomerInfo(restored.customerInfo, { armPurchaseCooldown: false });

      if (snapshot.active) {
        if (!isHardSyncEligibleSnapshot(snapshot)) {
          // WHY: Entitlements may lag restore — one forced getCustomerInfo before failing.
          const fresh = await fetchRevenueCatCustomerInfo(userId);
          if (fresh) {
            const retry = syncCustomerInfo(fresh, { armPurchaseCooldown: false });
            if (isHardSyncEligibleSnapshot(retry)) {
              scheduleBackgroundHardSync(retry, userId, { armPurchaseCooldown: false });
              return restoreOk(true);
            }
          }
          return restoreFail('invalid_expiry');
        }
        // WHY: Restore is not a fresh purchase — do not arm the post-charge cooldown shield
        // on the local path; background commit keeps armPurchaseCooldown: false.
        scheduleBackgroundHardSync(snapshot, userId, { armPurchaseCooldown: false });
        return restoreOk(true);
      }

      const current = useEntitlementStore.getState();
      // WHY: Cross-platform Pro (e.g. Android Play) must survive iOS restore with no StoreKit receipt.
      if (await shouldPreserveLocalProAgainstInactiveStore(userId, current, snapshot.active)) {
        const proActive = hasProAccess(current);
        logEntitlementSync('restore-blocked-reconcile', {
          snapshotActive: snapshot.active,
          proActive,
        });
        if (proActive) {
          // WHY: User already has cloud Pro — no Apple receipt to restore, but entitlement stays active.
          return { outcome: 'no_receipt', proActive: true };
        }
        return restoreFail('no_receipt');
      }

      logEntitlementSync('restore-no-store-receipt', { uid: userId });
      return restoreFail('no_receipt');
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      logEntitlementSync('restore-error', { message });
      return restoreFail('failed');
    }
  }

  const snapshot = loadPersistedEntitlement(userId);
  if (!snapshot) {
    return restoreFail('no_receipt');
  }

  useEntitlementStore.getState().hydrateEntitlement(snapshot);

  const next = useEntitlementStore.getState();
  const proActive = hasProAccess(next);
  return proActive ? restoreOk(true) : restoreFail('no_receipt');
}

/**
 * Bind RevenueCat to the signed-in Firebase uid (idempotent).
 * WHY: Auth bootstrap must always align RC identity — purchase/restore alone is too late
 * after reinstall when Play already owns the SKU under the Google account.
 */
export async function bindRevenueCatIdentityForSession(uid: string | null): Promise<void> {
  if (!uid || !isRevenueCatNativeBillingAvailable()) return;
  try {
    await logInRevenueCatUser(uid);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logEntitlementSync('rc-login-error', { uid, message });
    // Non-fatal — purchase/restore/refresh will retry logIn.
  }
  // WHY: Dashboard tag must not delay entitlement refresh after identity bind.
  void backfillReferrerAttribute(uid);
}

async function backfillReferrerAttribute(uid: string): Promise<void> {
  try {
    // WHY: RC attributes are write-only. Local match means this Native session already tagged — skip Firestore + SDK.
    if (readLocallySyncedReferrer(uid)) return;
    const code = await fetchRedeemedReferrerCode(uid);
    if (!code) return;
    await setReferrerAttribute(code, uid);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logEntitlementSync('rc-referrer-sync-error', { uid, message });
  }
}
