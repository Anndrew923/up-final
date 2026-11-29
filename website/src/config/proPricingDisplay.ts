/**
 * Marketing-site reference Pro prices (USD).
 * WHY: Pricing cards + Privacy/Terms must stay aligned with App Store listing
 * disclosures; actual charge always follows the storefront at purchase time.
 */
export const PRO_MONTHLY_AMOUNT = '1.99' as const;
export const PRO_ANNUAL_AMOUNT = '14.99' as const;

/** Legal-doc style: "$1.99 USD" */
export const PRO_MONTHLY_USD = `$${PRO_MONTHLY_AMOUNT} USD` as const;
export const PRO_ANNUAL_USD = `$${PRO_ANNUAL_AMOUNT} USD` as const;

/** /pricing card primary line */
export const PRO_MONTHLY_CARD_PRICE = `$${PRO_MONTHLY_AMOUNT} / 月` as const;

/** /pricing card secondary line (savings copy is marketing-only). */
export const PRO_ANNUAL_CARD_SUB =
  `年繳 $${PRO_ANNUAL_AMOUNT} USD（現省 37%）` as const;
