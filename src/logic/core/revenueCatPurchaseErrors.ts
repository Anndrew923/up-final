/**
 * Detect store "already owned" errors from RevenueCat / Play Billing shapes.
 * WHY: Capacitor RC surfaces codes as strings, numbers, or nested info — match liberally.
 */
export function isProductAlreadyPurchasedError(error: unknown): boolean {
  if (error == null) return false;
  if (typeof error !== 'object') {
    return matchesAlreadyPurchasedText(String(error));
  }

  const record = error as Record<string, unknown>;
  const codeCandidates = [record.code, record.errorCode, record.error_code];
  for (const code of codeCandidates) {
    if (code == null) continue;
    const normalized = String(code).toUpperCase().replace(/[\s-]/g, '_');
    if (
      normalized.includes('PRODUCT_ALREADY_PURCHASED') ||
      normalized.includes('ALREADY_PURCHASED') ||
      normalized.includes('ITEM_ALREADY_OWNED') ||
      normalized.includes('ITEMAREADYOWNED') || // compacted Play / BillingClient codes
      normalized === '6' // legacy PurchasesErrorCode.PRODUCT_ALREADY_PURCHASED
    ) {
      return true;
    }
  }

  const messageCandidates = [
    record.message,
    record.underlyingErrorMessage,
    record.readableErrorCode,
  ];
  for (const message of messageCandidates) {
    if (typeof message === 'string' && matchesAlreadyPurchasedText(message)) {
      return true;
    }
  }

  if (record.info && typeof record.info === 'object') {
    return isProductAlreadyPurchasedError(record.info);
  }
  if (record.userInfo && typeof record.userInfo === 'object') {
    return isProductAlreadyPurchasedError(record.userInfo);
  }
  if (record.cause && typeof record.cause === 'object') {
    return isProductAlreadyPurchasedError(record.cause);
  }

  return false;
}

/**
 * Detect user-dismissed StoreKit / Play purchase sheets.
 * WHY: Cancel must never surface as a billing-failure modal — silent return + clear busy.
 */
export function isPurchaseCancelledError(error: unknown): boolean {
  if (error == null) return false;

  if (typeof error === 'object') {
    const record = error as Record<string, unknown>;
    if (record.userCancelled === true) return true;

    const codeCandidates = [record.code, record.errorCode, record.error_code, record.readableErrorCode];
    for (const code of codeCandidates) {
      if (code == null) continue;
      const normalized = String(code).toUpperCase().replace(/[\s-]/g, '_');
      if (
        normalized.includes('PURCHASE_CANCELLED') ||
        normalized.includes('PURCHASE_CANCELED') ||
        normalized.includes('USER_CANCELLED') ||
        normalized.includes('USER_CANCELED') ||
        normalized === '1' // PURCHASES_ERROR_CODE.PURCHASE_CANCELLED_ERROR
      ) {
        return true;
      }
    }

    const messageCandidates = [record.message, record.underlyingErrorMessage];
    for (const message of messageCandidates) {
      if (typeof message === 'string' && matchesPurchaseCancelledText(message)) {
        return true;
      }
    }

    if (record.info && typeof record.info === 'object') {
      return isPurchaseCancelledError(record.info);
    }
    if (record.userInfo && typeof record.userInfo === 'object') {
      return isPurchaseCancelledError(record.userInfo);
    }
    if (record.cause && typeof record.cause === 'object') {
      return isPurchaseCancelledError(record.cause);
    }
  }

  return matchesPurchaseCancelledText(String(error));
}

function matchesAlreadyPurchasedText(text: string): boolean {
  const lower = text.toLowerCase();
  return (
    lower.includes('already been purchased') ||
    lower.includes('already purchased') ||
    lower.includes('already owned') ||
    lower.includes('item already owned') ||
    lower.includes('productalreadypurchased') ||
    lower.includes('product_already_purchased')
  );
}

function matchesPurchaseCancelledText(text: string): boolean {
  const lower = text.toLowerCase();
  return (
    lower.includes('purchase_cancelled') ||
    lower.includes('purchase_canceled') ||
    lower.includes('purchase cancelled') ||
    lower.includes('purchase canceled') ||
    lower.includes('user cancelled') ||
    lower.includes('user canceled') ||
    lower.includes('usercancelled')
  );
}
