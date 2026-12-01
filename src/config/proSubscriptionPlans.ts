/**
 * Display / package identifiers for Pro subscription dual-track.
 * WHY: Store prices live in ASC/Play; these are marketing defaults for Paywall copy.
 */
export const PRO_SUBSCRIPTION_PLANS = {
  monthly: {
    packageId: '$rc_monthly',
    priceUsd: 1.99,
    periodLabelKey: 'planMonthlyPeriod',
  },
  annual: {
    packageId: '$rc_annual',
    priceUsd: 14.99,
    /** 14.99 / 12 ≈ 1.25 */
    monthlyEquivalentUsd: 1.25,
    savingsPercent: 37,
    periodLabelKey: 'planAnnualPeriod',
  },
} as const;

export type ProSubscriptionPlanId = keyof typeof PRO_SUBSCRIPTION_PLANS;

export const DEFAULT_PRO_SUBSCRIPTION_PLAN: ProSubscriptionPlanId = 'annual';

/**
 * Marketing USD fallbacks when store `priceString` is absent (web / offerings miss).
 * WHY: Templates no longer prepend `$` / append `USD` — these strings are complete display tokens.
 */
export function resolveProPaywallPriceVars(): {
  readonly monthly: string;
  readonly annual: string;
} {
  return {
    monthly: `$${PRO_SUBSCRIPTION_PLANS.monthly.priceUsd.toFixed(2)} USD`,
    annual: `$${PRO_SUBSCRIPTION_PLANS.annual.priceUsd.toFixed(2)} USD`,
  };
}

/**
 * Prefer store-localized `priceString`; fall back to marketing USD tokens.
 * Loading surfaces should pass null and show a placeholder instead of calling this.
 */
export function resolvePaywallDisplayPrices(store?: {
  monthly?: string | null;
  annual?: string | null;
}): {
  readonly monthly: string;
  readonly annual: string;
} {
  const fallback = resolveProPaywallPriceVars();
  return {
    monthly: store?.monthly?.trim() || fallback.monthly,
    annual: store?.annual?.trim() || fallback.annual,
  };
}
