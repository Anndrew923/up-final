import { useEffect } from 'react';
import { attachEntitlementForegroundResumeRefresh } from '../lib/entitlementForegroundResume';
import {
  consumeFirebaseRedirectResult,
  isGoogleRedirectPending,
  onFirebaseAuthStateChanged,
} from '../services/firebaseClient';
import { attachRevenueCatCustomerInfoListener } from '../services/revenueCatService';
import { bindStructuredSyncSession } from '../services/structuredSyncSession';
import {
  bindRevenueCatIdentityForSession,
  syncCustomerInfo,
} from '../services/subscriptionService';
import { syncAcceptedHealthTermsToCloudIfNeeded } from '../services/termsAcceptanceService';
import { useAuthStore } from '../stores/authStore';
import { useEntitlementStore } from '../stores/entitlementStore';
import { useDynoIntelLogStore } from '../stores/dynoIntelLogStore';

/**
 * Initializes Firebase auth observer and mirrors state into auth store.
 */
export function useAuthSessionBootstrap(): void {
  const setLoading = useAuthStore((s) => s.setLoading);
  const setSignedOut = useAuthStore((s) => s.setSignedOut);
  const setFromUser = useAuthStore((s) => s.setFromUser);
  const refreshEntitlement = useEntitlementStore((s) => s.refreshEntitlement);
  const bindEntitlementSession = useEntitlementStore((s) => s.bindEntitlementSession);
  const hydrateServerProFromFirestore = useEntitlementStore(
    (s) => s.hydrateServerProFromFirestore
  );
  const bindDynoIntelLogSession = useDynoIntelLogStore((s) => s.bindSession);

  // WHY: Background timers may stall — resume must re-check local clock + RC/Firestore SSOT
  // so sandbox / cancelled subscriptions drop Pro as soon as the user returns.
  useEffect(() => {
    let disposed = false;
    let detachResume: (() => void) | null = null;

    void (async () => {
      const dispose = await attachEntitlementForegroundResumeRefresh({
        onEveryResume: () => {
          if (disposed) return;
          // WHY: Unthrottled — background JS timers may miss expiry; fold local clock immediately.
          useEntitlementStore.getState().revalidateLocalEntitlementClock();
        },
        onForeground: () => {
          if (disposed) return;
          // WHY: Guests / signed-out have nothing to reconcile; skip RC traffic.
          if (!useAuthStore.getState().uid) return;
          void refreshEntitlement();
        },
      });
      if (disposed) {
        dispose();
        return;
      }
      detachResume = dispose;
    })();

    return () => {
      disposed = true;
      detachResume?.();
      detachResume = null;
    };
  }, [refreshEntitlement]);

  useEffect(() => {
    // WHY: React StrictMode remounts this effect; resetting signed-in → loading flashes AppShell on deep routes (/muscle, etc.).
    const statusBeforeBootstrap = useAuthStore.getState().status;
    if (statusBeforeBootstrap === 'loading') {
      setLoading();
    }

    let isDisposed = false;
    let unsubscribe: (() => void) | null = null;
    let detachCustomerInfoListener: (() => void) | null = null;

    void (async () => {
      await consumeFirebaseRedirectResult();
      if (isDisposed) return;
      unsubscribe = onFirebaseAuthStateChanged((user) => {
        if (!user) {
          if (isGoogleRedirectPending()) {
            // Keep loading while redirect flow is resolving to avoid flashing signed-out state.
            setLoading();
            return;
          }
          detachCustomerInfoListener?.();
          detachCustomerInfoListener = null;
          bindStructuredSyncSession(null);
          setSignedOut();
          bindEntitlementSession(null);
          bindDynoIntelLogSession(null);
          return;
        }
        bindStructuredSyncSession(user.uid);
        setFromUser(user);
        bindEntitlementSession(user.uid);
        bindDynoIntelLogSession(user.uid);
        // WHY: Firestore SSOT hydrate must run before RC refresh so an inactive iOS
        // StoreKit read cannot downgrade a valid Android/cloud Pro grant.
        void (async () => {
          await hydrateServerProFromFirestore(user.uid);
          if (isDisposed) return;
          await bindRevenueCatIdentityForSession(user.uid);
          if (isDisposed) return;
          // WHY: Backup path — StoreKit may push entitlement updates outside purchase awaits.
          // Detach prior listener before re-attach to avoid duplicate registrations on re-login.
          detachCustomerInfoListener?.();
          detachCustomerInfoListener = await attachRevenueCatCustomerInfoListener((info) => {
            if (isDisposed) return;
            if (useAuthStore.getState().uid !== user.uid) return;
            // WHY: syncCustomerInfo gates active-without-expiry so lagging RC pushes cannot
            // fold a valid Pro grant into dirty `expired` state.
            syncCustomerInfo(info);
          });
          if (isDisposed) {
            detachCustomerInfoListener?.();
            detachCustomerInfoListener = null;
            return;
          }
          await refreshEntitlement();
        })();
        // WHY: Guest→Google / Settings sign-in never re-prompts terms — backfill audit if local already accepted.
        if (!user.isAnonymous) {
          syncAcceptedHealthTermsToCloudIfNeeded();
        }
      });
    })();

    return () => {
      isDisposed = true;
      unsubscribe?.();
      detachCustomerInfoListener?.();
      detachCustomerInfoListener = null;
    };
  }, [setFromUser, setLoading, setSignedOut, refreshEntitlement, bindEntitlementSession, hydrateServerProFromFirestore, bindDynoIntelLogSession]);
}
