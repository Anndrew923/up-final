import {
  useCallback,
  useEffect,
  useRef,
  type UIEvent,
} from 'react';
import { ChevronLeft, ChevronRight, ZoomIn } from 'lucide-react';
import type { AthleteBattleCard } from '../data/athletes';
import { HIDE_SCROLLBAR } from './scrollChrome';

/**
 * Dossier left-rail battle stills — single frame or snap carousel.
 * WHY: Lives outside TelemetryDossierModal so the sheet stays metrics-focused;
 * multi chrome (chevrons / dots) never mounts for length === 1. Controlled
 * `slideIndex` lets ImageLightbox close sync the rail (Systems parity).
 */

const CHEVRON_BTN =
  'absolute top-1/2 z-[2] hidden h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full border border-amber-500/35 bg-black/55 text-fg opacity-90 shadow-lg backdrop-blur-sm transition hover:border-amber-400/55 hover:bg-black/75 disabled:pointer-events-none disabled:opacity-30 sm:flex';

function clampIndex(index: number, length: number): number {
  if (length <= 0) return 0;
  return Math.max(0, Math.min(index, length - 1));
}

export function BattleStillCarousel({
  athleteName,
  cards,
  coverScoreHint,
  stillObjectClassName,
  slideIndex,
  onSlideChange,
  onOpenLightbox,
}: {
  athleteName: string;
  cards: readonly AthleteBattleCard[];
  coverScoreHint?: string;
  stillObjectClassName: string;
  slideIndex: number;
  onSlideChange: (index: number) => void;
  onOpenLightbox: (index: number) => void;
}) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  /*
    WHY value (not boolean): Survives Strict Mode double-invoke — a one-shot
    flag would clear on the first pass and let the second kill smooth scroll.
  */
  const localTargetRef = useRef<number | null>(null);
  const multi = cards.length > 1;
  const index = clampIndex(slideIndex, cards.length);
  const active = cards[index] ?? cards[0];
  const scoreHint =
    active?.scoreHint ?? (index === 0 ? coverScoreHint : undefined);

  const scrollToIndex = useCallback(
    (next: number) => {
      const el = scrollerRef.current;
      if (!el || cards.length === 0) return;
      const clamped = clampIndex(next, cards.length);
      localTargetRef.current = clamped;
      el.scrollTo({ left: clamped * el.clientWidth, behavior: 'smooth' });
      onSlideChange(clamped);
    },
    [cards.length, onSlideChange],
  );

  // WHY: Lightbox may close on slide N while the track still sits on open-time
  // frame — snap without smooth so dots + media land together.
  useEffect(() => {
    if (!multi) return;
    if (localTargetRef.current === index) {
      localTargetRef.current = null;
      return;
    }
    const el = scrollerRef.current;
    if (!el || el.clientWidth <= 0) return;
    el.scrollLeft = index * el.clientWidth;
  }, [index, multi]);

  // WHY: Neighbor preload — sticky dossier column should not hitch on swipe 2.
  const prevSrc = cards[index - 1]?.src;
  const nextSrc = cards[index + 1]?.src;
  useEffect(() => {
    for (const src of [prevSrc, nextSrc]) {
      if (!src) continue;
      const img = new Image();
      img.src = src;
    }
  }, [prevSrc, nextSrc]);

  const onScroll = (event: UIEvent<HTMLDivElement>) => {
    const el = event.currentTarget;
    if (el.clientWidth <= 0) return;
    const next = clampIndex(
      Math.round(el.scrollLeft / el.clientWidth),
      cards.length,
    );
    if (next === index) return;
    if (localTargetRef.current === next) {
      localTargetRef.current = null;
    }
    onSlideChange(next);
  };

  if (!active) return null;

  return (
    <div className="relative mx-auto max-w-xs overflow-hidden rounded-xl border border-zinc-700 bg-zinc-950 md:max-w-none">
      {multi ? (
        <div
          ref={scrollerRef}
          className={`flex w-full overflow-x-auto snap-x snap-mandatory ${HIDE_SCROLLBAR}`}
          onScroll={onScroll}
          aria-roledescription="carousel"
          aria-label={`${athleteName} 實機遙測戰報`}
        >
          {cards.map((card, i) => (
            <button
              key={`${card.src}-${i}`}
              type="button"
              onClick={() => onOpenLightbox(i)}
              className="group relative w-full shrink-0 snap-center text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-energy"
              aria-label={`${card.title} — 點擊放大`}
            >
              <img
                src={card.src}
                alt={`${athleteName} · ${card.title}`}
                className={`aspect-[3/4] w-full ${stillObjectClassName}`}
                decoding="async"
                draggable={false}
              />
              <span
                className="pointer-events-none absolute right-2 top-2 inline-flex items-center gap-1 rounded-full border border-white/20 bg-black/55 px-2 py-1 text-[11px] tracking-wide text-fg-secondary shadow-lg backdrop-blur-sm"
                aria-hidden
              >
                <ZoomIn className="h-3 w-3" />
                放大
              </span>
            </button>
          ))}
        </div>
      ) : (
        <button
          type="button"
          onClick={() => onOpenLightbox(0)}
          className="group relative block w-full text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-energy"
          aria-label={`${active.title} — 點擊放大`}
        >
          <img
            src={active.src}
            alt={`${athleteName} · ${active.title}`}
            className={`aspect-[3/4] w-full ${stillObjectClassName}`}
            decoding="async"
            draggable={false}
          />
          <span
            className="pointer-events-none absolute right-2 top-2 inline-flex items-center gap-1 rounded-full border border-white/20 bg-black/55 px-2 py-1 text-[11px] tracking-wide text-fg-secondary shadow-lg backdrop-blur-sm"
            aria-hidden
          >
            <ZoomIn className="h-3 w-3" />
            放大
          </span>
        </button>
      )}

      {scoreHint ? (
        <span className="pointer-events-none absolute left-2 top-2 z-[2] rounded-md border border-orange-400/50 bg-black/75 px-2 py-1 text-sm font-semibold tabular-nums text-fg shadow-lg backdrop-blur-sm">
          {scoreHint}
        </span>
      ) : null}

      {multi ? (
        <>
          <button
            type="button"
            aria-label="上一張戰報"
            onClick={() => scrollToIndex(index - 1)}
            disabled={index <= 0}
            className={`${CHEVRON_BTN} left-2`}
          >
            <ChevronLeft className="h-4 w-4" aria-hidden />
          </button>
          <button
            type="button"
            aria-label="下一張戰報"
            onClick={() => scrollToIndex(index + 1)}
            disabled={index >= cards.length - 1}
            className={`${CHEVRON_BTN} right-2`}
          >
            <ChevronRight className="h-4 w-4" aria-hidden />
          </button>
          <div
            className="absolute inset-x-0 bottom-3 z-[2] flex justify-center gap-1.5"
            role="group"
            aria-label="戰報分頁"
          >
            {cards.map((card, i) => {
              const selected = i === index;
              return (
                <button
                  key={`dot-${card.src}-${i}`}
                  type="button"
                  aria-label={card.title}
                  aria-current={selected ? 'true' : undefined}
                  onClick={() => scrollToIndex(i)}
                  className={`h-1.5 rounded-full transition ${
                    selected
                      ? 'w-3.5 bg-amber-400/90'
                      : 'w-1.5 bg-white/35 hover:bg-white/55'
                  }`}
                />
              );
            })}
          </div>
        </>
      ) : null}
    </div>
  );
}
