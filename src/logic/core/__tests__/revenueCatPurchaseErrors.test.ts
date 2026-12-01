import { describe, expect, it } from 'vitest';
import {
  isProductAlreadyPurchasedError,
  isPurchaseCancelledError,
} from '../revenueCatPurchaseErrors';

describe('isProductAlreadyPurchasedError', () => {
  it('detects RC product-already-purchased code strings', () => {
    expect(
      isProductAlreadyPurchasedError({ code: 'PRODUCT_ALREADY_PURCHASED_ERROR' })
    ).toBe(true);
    expect(isProductAlreadyPurchasedError({ code: 6 })).toBe(true);
  });

  it('detects Play-style already owned messages', () => {
    expect(
      isProductAlreadyPurchasedError({ message: 'Item already owned by user.' })
    ).toBe(true);
  });

  it('normalizes hyphenated / compacted already-owned codes', () => {
    expect(isProductAlreadyPurchasedError({ code: 'ITEM_ALREADY_OWNED' })).toBe(true);
    expect(isProductAlreadyPurchasedError({ code: 'item-already-owned' })).toBe(true);
    expect(isProductAlreadyPurchasedError({ code: 'ITEMAREADYOWNED' })).toBe(true);
  });

  it('rejects unrelated billing errors', () => {
    expect(isProductAlreadyPurchasedError({ code: 'PURCHASE_CANCELLED' })).toBe(false);
    expect(isProductAlreadyPurchasedError(null)).toBe(false);
  });
});

describe('isPurchaseCancelledError', () => {
  it('detects RC cancel codes and userCancelled flag', () => {
    expect(isPurchaseCancelledError({ code: 'PURCHASE_CANCELLED_ERROR' })).toBe(true);
    expect(isPurchaseCancelledError({ code: 1, userCancelled: true })).toBe(true);
    expect(isPurchaseCancelledError({ userCancelled: true })).toBe(true);
  });

  it('rejects already-purchased and null', () => {
    expect(
      isPurchaseCancelledError({ code: 'PRODUCT_ALREADY_PURCHASED_ERROR' })
    ).toBe(false);
    expect(isPurchaseCancelledError(null)).toBe(false);
  });
});
