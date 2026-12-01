import { type FC, FormEvent, useEffect, useId, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { Z_INDEX_CLASS } from '../../constants/uiZIndex';
import type { DynoIntelChatStatus } from '../../hooks/useDynoIntelChat';
import { useShellScrollLock } from '../../hooks/useShellScrollLock';
import {
  DYNO_INTEL_SHEET_PANEL_TRANSITION,
  DYNO_INTEL_SHEET_PANEL_HEIGHT_CLASS,
  DYNO_INTEL_SHEET_SCRIM_TRANSITION,
  DYNO_INTEL_SHEET_SLIDE_MS,
  dynoIntelSheetPanelVisible,
  dynoIntelSheetScrimVisible,
} from '../../lib/dynoIntelTriggerMotion';
import { cn } from '../../lib/cn';
import { splitDynoIntelCommentaryParagraphs } from '../../logic/core/dynoIntelCommentaryFormat';
import { usePrefersReducedMotion } from '../../lib/motionPreference';
import type { RestorePurchasesStatus } from '../../logic/core/restorePurchasesStatus';
import type { DynoIntelPaywallReason } from '../../types/dynoIntelPaywall';
import type { DynoIntelLogEntry } from '../../logic/core/dynoIntelLogTypes';
import type { DynoIntelDisplayMeta } from '../../logic/core/resolveDynoIntelDisplayMeta';
import DynoIntelDisplayCards from './DynoIntelDisplayCards';
import DynoIntelPaywallView from './DynoIntelPaywallView';
import DynoIntelSuggestionChips from './DynoIntelSuggestionChips';
import DynoIntelTelemetryLogAccordion from './DynoIntelTelemetryLogAccordion';
import type { DynoIntelSuggestionItem } from '../../logic/core/buildDynoIntelSuggestions';

export type DynoIntelSheetView = 'chat' | 'paywall';

export interface DynoIntelBottomSheetProps {
  open: boolean;
  onClose: () => void;
  view: DynoIntelSheetView;
  paywallReason: DynoIntelPaywallReason;
  paywallBusy: boolean;
  paywallBillingError: boolean;
  onPaywallSubscribe: () => void;
  onPaywallDismiss: () => void;
  onPaywallBeforePrivacyNavigate?: () => void;
  onPaywallRestorePurchases: () => void;
  paywallRestoreBusy: boolean;
  paywallRestoreDisabled: boolean;
  paywallRestoreStatus: RestorePurchasesStatus;
  paywallPriceMonthly?: string | null;
  paywallPriceAnnual?: string | null;
  paywallPricesLoading?: boolean;
  consoleLabel: string;
  remaining: number;
  limit: number;
  quotaKnown: boolean;
  commentary: string;
  displayMeta?: DynoIntelDisplayMeta | null;
  status: DynoIntelChatStatus;
  errorMessage: string | null;
  onSubmitQuestion: (question: string) => void;
  suggestionItems?: readonly DynoIntelSuggestionItem[];
  showSuggestionChips?: boolean;
  suggestionGroupAriaLabel?: string;
  onSuggestionSelect?: (question: string) => void;
  telemetryLogs: DynoIntelLogEntry[];
  telemetryLogCap: number;
  telemetryStorageError: boolean;
  onClearTelemetryLogs: () => void;
}

const DynoIntelBottomSheet: FC<DynoIntelBottomSheetProps> = ({
  open,
  onClose,
  view,
  paywallReason,
  paywallBusy,
  paywallBillingError,
  onPaywallSubscribe,
  onPaywallDismiss,
  onPaywallBeforePrivacyNavigate,
  onPaywallRestorePurchases,
  paywallRestoreBusy,
  paywallRestoreDisabled,
  paywallRestoreStatus,
  paywallPriceMonthly = null,
  paywallPriceAnnual = null,
  paywallPricesLoading = false,
  consoleLabel,
  remaining,
  limit,
  quotaKnown,
  commentary,
  displayMeta = null,
  status,
  errorMessage,
  onSubmitQuestion,
  suggestionItems = [],
  showSuggestionChips = false,
  suggestionGroupAriaLabel,
  onSuggestionSelect,
  telemetryLogs,
  telemetryLogCap,
  telemetryStorageError,
  onClearTelemetryLogs,
}) => {
  const { t } = useTranslation('common');
  const titleId = useId();
  const [draft, setDraft] = useState('');
  const reducedMotion = usePrefersReducedMotion();
  const [mounted, setMounted] = useState(open);
  const [visible, setVisible] = useState(false);
  const commentaryParagraphs = useMemo(
    () => splitDynoIntelCommentaryParagraphs(commentary),
    [commentary]
  );

  useShellScrollLock(mounted);

  useEffect(() => {
    if (open) {
      setMounted(true);
      if (reducedMotion) {
        setVisible(true);
        return;
      }
      let cancelled = false;
      const raf = window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          if (!cancelled) setVisible(true);
        });
      });
      return () => {
        cancelled = true;
        window.cancelAnimationFrame(raf);
      };
    }

    setVisible(false);
    const timer = window.setTimeout(
      () => setMounted(false),
      reducedMotion ? 0 : DYNO_INTEL_SHEET_SLIDE_MS
    );
    return () => window.clearTimeout(timer);
  }, [open, reducedMotion]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      // WHY: Match header ✕ / Android back — Escape leaves the whole sheet (paywall soft-dismiss stays on its CTA).
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, open]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed || status === 'loading' || status === 'typing') return;
    onSubmitQuestion(trimmed);
    setDraft('');
  };

  if (!mounted || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className={cn('fixed inset-0 flex flex-col justify-end', Z_INDEX_CLASS.dynoIntelSheet)}
      role="presentation"
    >
      <button
        type="button"
        className={cn(
          'absolute inset-0 bg-black/70 backdrop-blur-md',
          DYNO_INTEL_SHEET_SCRIM_TRANSITION,
          dynoIntelSheetScrimVisible(visible),
          !visible && 'pointer-events-none'
        )}
        aria-label={t('dynoIntel.close')}
        onClick={onClose}
      />
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={cn(
          'relative z-10 flex w-full flex-col overflow-hidden rounded-t-2xl border border-cyan-500/25 bg-zinc-950/92 shadow-[0_-12px_40px_rgba(0,0,0,0.55)] backdrop-blur-xl',
          DYNO_INTEL_SHEET_PANEL_HEIGHT_CLASS,
          DYNO_INTEL_SHEET_PANEL_TRANSITION,
          dynoIntelSheetPanelVisible(visible)
        )}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="shrink-0 border-b border-zinc-800/80 px-4 pb-3 pt-4">
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
            <div className="min-w-0">
              <p className="font-mono text-[10px] uppercase tracking-wider text-cyan-300/80">
                {consoleLabel}
              </p>
              <h2 id={titleId} className="text-base font-semibold tracking-tight text-zinc-50">
                {t('dynoIntel.sheetTitle')}
              </h2>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {view === 'chat' && quotaKnown ? (
                <p className="rounded-full border border-zinc-700 bg-zinc-900/80 px-2.5 py-1 font-mono text-[10px] text-zinc-300">
                  {t('dynoIntel.quotaLabel', { remaining, limit })}
                </p>
              ) : null}
              <button
                type="button"
                onClick={onClose}
                aria-label={t('dynoIntel.close')}
                className="flex h-9 w-9 items-center justify-center rounded-full border border-zinc-700/80 bg-zinc-900/80 text-base leading-none text-zinc-300 transition-colors hover:border-zinc-500 hover:text-zinc-50"
              >
                <span aria-hidden>✕</span>
              </button>
            </div>
          </div>
        </header>

        {view === 'paywall' ? (
          <DynoIntelPaywallView
            reason={paywallReason}
            busy={paywallBusy}
            billingError={paywallBillingError}
            onSubscribe={onPaywallSubscribe}
            onDismiss={onPaywallDismiss}
            onBeforePrivacyNavigate={onPaywallBeforePrivacyNavigate}
            onRestorePurchases={onPaywallRestorePurchases}
            restoreBusy={paywallRestoreBusy}
            restoreDisabled={paywallRestoreDisabled}
            restoreStatus={paywallRestoreStatus}
            priceMonthly={paywallPriceMonthly}
            priceAnnual={paywallPriceAnnual}
            pricesLoading={paywallPricesLoading}
          />
        ) : (
          <>
            <div className="min-h-0 flex-1 overflow-y-auto px-4 pt-4 pb-3 [-webkit-overflow-scrolling:touch]">
              {status === 'loading' ? (
                <p className="text-sm text-zinc-400">{t('dynoIntel.loading')}</p>
              ) : null}
              {errorMessage ? <p className="text-sm text-red-300">{errorMessage}</p> : null}
              <DynoIntelDisplayCards displayMeta={displayMeta} />
              {commentaryParagraphs.length > 0 ? (
                <div className="space-y-3 text-sm leading-7 text-zinc-100">
                  {commentaryParagraphs.map((paragraph, index) => (
                    <p key={index} className={index > 0 ? 'mt-3' : undefined}>
                      {paragraph}
                    </p>
                  ))}
                </div>
              ) : (
                !errorMessage &&
                status !== 'loading' && (
                  <div className="text-xs leading-relaxed text-slate-400">
                    <p>
                      {t('dynoIntel.welcomeIntroduction.line1Prefix')}
                      <span className="font-semibold text-[#DFFF00]">
                        {t('dynoIntel.welcomeIntroduction.line1Highlight')}
                      </span>
                      {t('dynoIntel.welcomeIntroduction.line1Suffix')}
                    </p>
                    <p className="mt-1">{t('dynoIntel.welcomeIntroduction.line2')}</p>
                    <p className="mt-1">
                      {t('dynoIntel.welcomeIntroduction.line3Prefix')}
                      <span className="font-semibold text-[#DFFF00]">
                        {t('dynoIntel.welcomeIntroduction.line3Highlight')}
                      </span>
                      {t('dynoIntel.welcomeIntroduction.line3Suffix')}
                    </p>
                    <p className="mt-1 text-zinc-500">{t('dynoIntel.welcomeIntroduction.line4')}</p>
                  </div>
                )
              )}
              <DynoIntelTelemetryLogAccordion
                entries={telemetryLogs}
                logCap={telemetryLogCap}
                storageError={telemetryStorageError}
                onClear={onClearTelemetryLogs}
              />
            </div>

            <footer className="ui-modal-safe-footer shrink-0 border-t border-zinc-800/80 px-4">
              <DynoIntelSuggestionChips
                items={suggestionItems}
                visible={showSuggestionChips}
                disabled={status === 'loading' || status === 'typing'}
                groupAriaLabel={suggestionGroupAriaLabel}
                onSelect={(query) => onSuggestionSelect?.(query)}
              />
              <form onSubmit={handleSubmit} className="flex gap-2">
                <input
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder={t('dynoIntel.inputPlaceholder')}
                  disabled={status === 'loading' || status === 'typing'}
                  className="min-h-11 flex-1 rounded-xl border border-zinc-700 bg-zinc-900/90 px-3 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-cyan-500/50 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={status === 'loading' || status === 'typing' || !draft.trim()}
                  className="min-h-11 shrink-0 rounded-xl border border-cyan-500/50 bg-cyan-950/40 px-4 text-sm font-semibold text-cyan-100 disabled:opacity-40"
                >
                  {t('dynoIntel.send')}
                </button>
              </form>
            </footer>
          </>
        )}
      </section>
    </div>,
    document.body
  );
};

export default DynoIntelBottomSheet;
