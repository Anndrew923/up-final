/**
 * Dual-store download SSOT for the marketing site.
 * WHY: Keep platform URLs + availability flags in one place so Navbar / modal / sticky CTA stay synced.
 */

export type StorePlatform = 'ios' | 'android';

export interface StoreLinkConfig {
  /** App Store product URL; empty string gates the platform off with iosAvailable. */
  iosUrl: string;
  /** Google Play listing URL; empty string gates the platform off with androidAvailable. */
  androidUrl: string;
  /** Bundle / package for display & Play manage links. */
  packageId: string;
  /** Master switch — false forces unavailable even if URL is set. */
  iosAvailable: boolean;
  androidAvailable: boolean;
  /** Marketing version badge. */
  appVersion: string;
}

export const storeLinks: StoreLinkConfig = {
  packageId: 'com.ultimatephysique.fitness2025',
  appVersion: '1.0.60',
  /** Live App Store listing — flip iosAvailable off only if listing is pulled. */
  iosUrl: 'https://apps.apple.com/app/id6807805734',
  androidUrl:
    'https://play.google.com/store/apps/details?id=com.ultimatephysique.fitness2025',
  iosAvailable: true,
  androidAvailable: true,
};

export function getStoreUrl(platform: StorePlatform): string | null {
  if (platform === 'ios') {
    if (!storeLinks.iosAvailable || !storeLinks.iosUrl) return null;
    return storeLinks.iosUrl;
  }
  if (!storeLinks.androidAvailable || !storeLinks.androidUrl) return null;
  return storeLinks.androidUrl;
}

export type StoreAction =
  | { kind: 'open'; url: string }
  | { kind: 'unavailable' };

/**
 * Resolve click intent for Hero / modal store actions.
 * WHY: Shared gate — never invent URLs when unavailable; flip `*Available` to go live.
 */
export function resolveStoreAction(platform: StorePlatform): StoreAction {
  const url = getStoreUrl(platform);
  return url ? { kind: 'open', url } : { kind: 'unavailable' };
}

export function detectMobilePlatform(): StorePlatform | 'desktop' {
  if (typeof navigator === 'undefined') return 'desktop';
  const ua = navigator.userAgent || navigator.vendor || '';
  if (/iPad|iPhone|iPod/i.test(ua)) return 'ios';
  if (/android/i.test(ua)) return 'android';
  return 'desktop';
}
