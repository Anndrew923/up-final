import { useEffect } from 'react';

/**
 * Escape + body scroll lock for modals / lightboxes.
 * WHY: DownloadModal, ImageLightbox, VideoLightbox, and TelemetryDossierModal
 * share one a11y contract so Escape / overflow restore never drift.
 *
 * Nested stacks (dossier → lightbox): a module refcount keeps `overflow: hidden`
 * until the outermost layer unmounts — disabling Escape on the parent must not
 * flash-unlock the document. `escapeEnabled` therefore splits from scroll lock.
 */

let lockCount = 0;
let savedOverflow: string | null = null;

function acquireBodyLock(): void {
  if (lockCount === 0) {
    savedOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
  }
  lockCount += 1;
}

function releaseBodyLock(): void {
  lockCount = Math.max(0, lockCount - 1);
  if (lockCount === 0) {
    document.body.style.overflow = savedOverflow ?? '';
    savedOverflow = null;
  }
}

export function usePortalModalLock(
  onClose: () => void,
  enabled = true,
  /**
   * When false, scroll lock still applies (if `enabled`) but Escape is ignored.
   * WHY: Nested lightbox owns Escape; parent dossier must keep body locked.
   */
  escapeEnabled = true,
): void {
  useEffect(() => {
    if (!enabled) return undefined;
    acquireBodyLock();
    return () => {
      releaseBodyLock();
    };
  }, [enabled]);

  useEffect(() => {
    if (!enabled || !escapeEnabled) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, enabled, escapeEnabled]);
}
