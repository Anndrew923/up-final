import { Capacitor } from '@capacitor/core';
import {
  LOG_LEVEL,
  Purchases,
  type CustomerInfo,
  type PurchasesConfiguration,
  type PurchasesOffering,
  type PurchasesPackage,
} from '@revenuecat/purchases-capacitor';
import {
  DEFAULT_PRO_SUBSCRIPTION_PLAN,
  PRO_SUBSCRIPTION_PLANS,
  type ProSubscriptionPlanId,
} from '../config/proSubscriptionPlans';
import { normalizePromoCode } from '../logic/core/promoCode';
import { safeGetItem, safeSetItem } from '../lib/safeLocalStorage';
import { hapticService } from './hapticService';

export interface RevenueCatEntitlementSnapshot {
  active: boolean;
  productIdentifier: string | null;
  expiresDate: string | null;
}

/** Discriminated purchase outcome — never silent-null on missing offerings. */
export type PurchaseRevenueCatProResult =
  | { ok: true; snapshot: RevenueCatEntitlementSnapshot; customerInfo: CustomerInfo }
  | {
      ok: false;
      reason: 'not-configured' | 'no-offerings' | 'no-package';
    };

export type RestoreRevenueCatResult = {
  snapshot: RevenueCatEntitlementSnapshot;
  customerInfo: CustomerInfo;
};

/** Localized StoreKit / Play price strings for Paywall cards (null when offerings unavailable). */
export type ProOfferingPriceStrings = {
  monthly: string | null;
  annual: string | null;
  /** Annual plan's per-month equivalent from the store (`pricePerMonthString`). */
  annualPerMonth: string | null;
};

let configuredForUser: string | null = null;
let configureInFlight: Promise<boolean> | null = null;

function env(name: keyof ImportMetaEnv): string {
  const raw = import.meta.env[name];
  return typeof raw === 'string' ? raw.trim() : '';
}

function resolveApiKey(): string {
  if (Capacitor.getPlatform() === 'ios') {
    return env('VITE_RC_API_KEY_IOS');
  }
  if (Capacitor.getPlatform() === 'android') {
    return env('VITE_RC_API_KEY_ANDROID');
  }
  return env('VITE_RC_API_KEY_WEB');
}

function entitlementId(): string {
  return env('VITE_RC_ENTITLEMENT_ID') || 'pro';
}

function defaultPackageId(): string {
  return env('VITE_RC_PACKAGE_ID') || PRO_SUBSCRIPTION_PLANS.monthly.packageId;
}

/** Parse RC `CustomerInfo` into the lightweight entitlement snapshot used by the store. */
export function parseEntitlement(info: CustomerInfo): RevenueCatEntitlementSnapshot {
  const id = entitlementId();
  const active = info.entitlements.active?.[id];
  if (!active) {
    return {
      active: false,
      productIdentifier: null,
      expiresDate: null,
    };
  }
  return {
    active: true,
    productIdentifier: active.productIdentifier ?? null,
    expiresDate: active.expirationDate ?? null,
  };
}

export function isRevenueCatConfiguredFromEnv(): boolean {
  return Boolean(resolveApiKey());
}

/** Store billing via `@revenuecat/purchases-capacitor` — iOS/Android only (not browser). */
export function isRevenueCatNativeBillingAvailable(): boolean {
  return isRevenueCatConfiguredFromEnv() && Capacitor.isNativePlatform();
}

export async function ensureRevenueCatConfigured(appUserId: string): Promise<boolean> {
  if (!isRevenueCatConfiguredFromEnv()) return false;
  if (!Capacitor.isNativePlatform()) return false;
  if (configuredForUser === appUserId) return true;
  if (configureInFlight) return configureInFlight;

  configureInFlight = (async () => {
    const apiKey = resolveApiKey();
    const config: PurchasesConfiguration = { apiKey, appUserID: appUserId };
    await Purchases.setLogLevel({
      level: import.meta.env.DEV ? LOG_LEVEL.DEBUG : LOG_LEVEL.INFO,
    });
    await Purchases.configure(config);
    configuredForUser = appUserId;
    return true;
  })();

  try {
    return await configureInFlight;
  } finally {
    configureInFlight = null;
  }
}

export async function logInRevenueCatUser(appUserId: string): Promise<void> {
  const ok = await ensureRevenueCatConfigured(appUserId);
  if (!ok) return;
  const current = await Purchases.getAppUserID();
  if (current.appUserID !== appUserId) {
    await Purchases.logIn({ appUserID: appUserId });
  }
}

export async function fetchRevenueCatCustomerInfo(
  appUserId: string
): Promise<CustomerInfo | null> {
  const ok = await ensureRevenueCatConfigured(appUserId);
  if (!ok) return null;
  const { customerInfo } = await Purchases.getCustomerInfo();
  return customerInfo;
}

export async function fetchRevenueCatEntitlement(
  appUserId: string
): Promise<RevenueCatEntitlementSnapshot | null> {
  const info = await fetchRevenueCatCustomerInfo(appUserId);
  return info ? parseEntitlement(info) : null;
}

/**
 * Fetch current offering packages for Paywall localized `priceString` binding.
 * WHY: ASC/Play sheet currency must match on-screen copy — never hardcode USD/$1.99.
 */
export async function fetchProOfferingPackages(
  appUserId: string
): Promise<ProOfferingPriceStrings> {
  const empty: ProOfferingPriceStrings = {
    monthly: null,
    annual: null,
    annualPerMonth: null,
  };
  const ok = await ensureRevenueCatConfigured(appUserId);
  if (!ok) return empty;

  try {
    const offerings = await Purchases.getOfferings();
    const current = offerings.current;
    if (!current) return empty;

    const monthlyPkg = resolvePurchasePackage(
      current,
      PRO_SUBSCRIPTION_PLANS.monthly.packageId
    );
    const annualPkg = resolvePurchasePackage(
      current,
      PRO_SUBSCRIPTION_PLANS.annual.packageId
    );

    return {
      monthly: monthlyPkg?.product?.priceString?.trim() || null,
      annual: annualPkg?.product?.priceString?.trim() || null,
      annualPerMonth: annualPkg?.product?.pricePerMonthString?.trim() || null,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn('[revenuecat] fetchProOfferingPackages failed', { message });
    return empty;
  }
}

/**
 * Attach a CustomerInfo update listener; returns an idempotent disposer.
 * WHY: Backup sync path when StoreKit pushes entitlement changes outside purchase/restore awaits.
 */
export async function attachRevenueCatCustomerInfoListener(
  onUpdate: (customerInfo: CustomerInfo) => void
): Promise<() => void> {
  if (!isRevenueCatNativeBillingAvailable()) return () => {};
  try {
    const listenerId = await Purchases.addCustomerInfoUpdateListener((customerInfo) => {
      onUpdate(customerInfo);
    });
    return () => {
      void Purchases.removeCustomerInfoUpdateListener({ listenerToRemove: listenerId }).catch(
        () => undefined
      );
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn('[revenuecat] addCustomerInfoUpdateListener failed', { message });
    return () => {};
  }
}

function resolvePackageId(planId?: ProSubscriptionPlanId | string | null): string {
  if (planId === 'monthly' || planId === PRO_SUBSCRIPTION_PLANS.monthly.packageId) {
    return PRO_SUBSCRIPTION_PLANS.monthly.packageId;
  }
  if (planId === 'annual' || planId === PRO_SUBSCRIPTION_PLANS.annual.packageId) {
    return PRO_SUBSCRIPTION_PLANS.annual.packageId;
  }
  if (typeof planId === 'string' && planId.trim()) return planId.trim();
  return defaultPackageId();
}

function resolvePurchasePackage(
  offering: PurchasesOffering,
  preferredPackageId: string
): PurchasesPackage | null {
  if (offering.availablePackages.length === 0) return null;
  const byId = offering.availablePackages.find((item) => item.identifier === preferredPackageId);
  if (byId) return byId;
  if (preferredPackageId === PRO_SUBSCRIPTION_PLANS.annual.packageId && offering.annual) {
    return offering.annual;
  }
  if (preferredPackageId === PRO_SUBSCRIPTION_PLANS.monthly.packageId && offering.monthly) {
    return offering.monthly;
  }
  return offering.monthly ?? offering.availablePackages[0];
}

/**
 * Purchases the selected Pro package from the current offering.
 * @param planOrPackageId `monthly` | `annual` | `$rc_monthly` | `$rc_annual` (default annual for new paywall).
 *
 * WHY: Never silently return null on missing offerings — callers must surface `no-offerings`
 * so TestFlight debugging can distinguish "no StoreKit sheet" from a charged-but-unsynced fail.
 */
export async function purchaseRevenueCatPro(
  appUserId: string,
  planOrPackageId: ProSubscriptionPlanId | string = DEFAULT_PRO_SUBSCRIPTION_PLAN
): Promise<PurchaseRevenueCatProResult> {
  const preferredPackageId = resolvePackageId(planOrPackageId);
  console.info('[purchase:rc]', {
    phase: 'enter',
    platform: Capacitor.getPlatform(),
    isNative: Capacitor.isNativePlatform(),
    configuredFromEnv: isRevenueCatConfiguredFromEnv(),
    nativeBillingAvailable: isRevenueCatNativeBillingAvailable(),
    preferredPackageId,
    appUserIdPrefix: appUserId.slice(0, 6),
  });

  const ok = await ensureRevenueCatConfigured(appUserId);
  if (!ok) {
    console.warn('[purchase:rc]', {
      phase: 'configure-failed',
      configuredFromEnv: isRevenueCatConfiguredFromEnv(),
      isNative: Capacitor.isNativePlatform(),
      hasIosKey: Boolean(env('VITE_RC_API_KEY_IOS')),
      hasAndroidKey: Boolean(env('VITE_RC_API_KEY_ANDROID')),
    });
    return { ok: false, reason: 'not-configured' };
  }

  const offerings = await Purchases.getOfferings();
  const current = offerings.current;
  const packageIds = current?.availablePackages.map((item) => item.identifier) ?? [];
  console.info('[purchase:rc]', {
    phase: 'offerings',
    hasCurrent: Boolean(current),
    currentIdentifier: current?.identifier ?? null,
    packageCount: packageIds.length,
    packageIds,
    offeringKeys: Object.keys(offerings.all ?? {}),
  });

  if (!current) {
    console.warn('[purchase:rc]', { phase: 'no-offerings', reason: 'current-null' });
    return { ok: false, reason: 'no-offerings' };
  }

  const targetPackage = resolvePurchasePackage(current, preferredPackageId);
  if (!targetPackage) {
    console.warn('[purchase:rc]', {
      phase: 'no-package',
      preferredPackageId,
      packageIds,
    });
    return { ok: false, reason: 'no-package' };
  }

  console.info('[purchase:rc]', {
    phase: 'purchasePackage',
    targetIdentifier: targetPackage.identifier,
    productIdentifier: targetPackage.product?.identifier ?? null,
  });
  // WHY: Intent haptic only when StoreKit sheet is about to open — empty offerings must not vibrate.
  void hapticService.triggerProPurchaseIntent();

  const result = await Purchases.purchasePackage({ aPackage: targetPackage });
  return {
    ok: true,
    customerInfo: result.customerInfo,
    snapshot: parseEntitlement(result.customerInfo),
  };
}

export async function restoreRevenueCatPurchases(
  appUserId: string
): Promise<RestoreRevenueCatResult | null> {
  const ok = await ensureRevenueCatConfigured(appUserId);
  if (!ok) return null;
  const result = await Purchases.restorePurchases();
  return {
    customerInfo: result.customerInfo,
    snapshot: parseEntitlement(result.customerInfo),
  };
}

/** Dashboard / analytics tag only — not the commission ledger SSOT. */
export const RC_REFERRER_ATTRIBUTE_KEY = 'referrer';
const RC_REFERRER_SYNC_PREFIX = 'up.final.rcReferrer.v1';

function referrerSyncStorageKey(uid: string): string {
  return `${RC_REFERRER_SYNC_PREFIX}:${uid}`;
}

export function readLocallySyncedReferrer(uid: string): string | null {
  if (!uid) return null;
  const stored = normalizePromoCode(safeGetItem(referrerSyncStorageKey(uid)) ?? '');
  return stored || null;
}

function hasLocallySyncedReferrer(uid: string, code: string): boolean {
  const clean = normalizePromoCode(code);
  if (!uid || !clean) return false;
  return readLocallySyncedReferrer(uid) === clean;
}

function markLocallySyncedReferrer(uid: string, code: string): void {
  const clean = normalizePromoCode(code);
  if (!uid || !clean) return;
  safeSetItem(referrerSyncStorageKey(uid), clean);
}

/**
 * Writes RevenueCat subscriber attribute `referrer`.
 * Native-only, never throws — dashboard tag must not block redeem / session bind.
 * Capacitor 13 has no `setSubscriberAttribute`; `setAttributes({ referrer })` is the SDK equivalent.
 *
 * @param appUserId Firebase uid. Prefer passing it so tagging does not depend on a prior `logIn`.
 */
export async function setReferrerAttribute(code: string, appUserId?: string): Promise<void> {
  const clean = normalizePromoCode(code);
  if (!clean) return;
  try {
    if (!isRevenueCatNativeBillingAvailable()) return;
    const uid = (typeof appUserId === 'string' && appUserId.trim()) || configuredForUser;
    if (!uid) return;
    if (hasLocallySyncedReferrer(uid, clean)) return;
    const ok = await ensureRevenueCatConfigured(uid);
    if (!ok) return;
    await Purchases.setAttributes({ [RC_REFERRER_ATTRIBUTE_KEY]: clean });
    markLocallySyncedReferrer(uid, clean);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn('[revenuecat] setReferrerAttribute failed', { message });
  }
}
