import { useEffect, useState } from 'react';
import {
  fetchProOfferingPackages,
  type ProOfferingPriceStrings,
} from '../services/revenueCatService';
import { useAuthStore } from '../stores/authStore';

export type ProOfferingPricesState = ProOfferingPriceStrings & {
  /** True until the first offerings fetch settles (success or fail). */
  loading: boolean;
};

const EMPTY_PRICES: ProOfferingPriceStrings = {
  monthly: null,
  annual: null,
  annualPerMonth: null,
};

/**
 * Load RevenueCat localized `priceString` values for Paywall cards.
 * WHY: Presentational surfaces must not hardcode USD — store sheet currency is the SSOT.
 */
export function useProOfferingPrices(): ProOfferingPricesState {
  const uid = useAuthStore((s) => s.uid);
  const [state, setState] = useState<ProOfferingPricesState>({
    ...EMPTY_PRICES,
    loading: true,
  });

  useEffect(() => {
    let cancelled = false;

    if (!uid) {
      setState({ ...EMPTY_PRICES, loading: false });
      return () => {
        cancelled = true;
      };
    }

    setState((prev) => ({ ...prev, loading: true }));

    void (async () => {
      const prices = await fetchProOfferingPackages(uid);
      if (cancelled) return;
      setState({ ...prices, loading: false });
    })();

    return () => {
      cancelled = true;
    };
  }, [uid]);

  return state;
}
