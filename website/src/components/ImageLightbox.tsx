import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type UIEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { usePortalModalLock } from '../hooks/usePortalModalLock';
import { HIDE_SCROLLBAR } from './scrollChrome';

export type LightboxItem = {
  src: string;
  title: string;
  alt?: string;
};

const CHEVRON_BTN =
  'absolute top-1/2 z-[2] hidden h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-amber-500/35 bg-black/55 text-fg opacity-90 shadow-lg backdrop-blur-sm transition hover:border-amber-400/55 hover:bg-black/75 disabled:pointer-events-none disabled:opacity-30 sm:flex';

/**
 * Full-screen image lightbox — shared by Systems preview and community thumbs.
 * WHY: Escape / backdrop / body-scroll lock stay one implementation so surfaces
 * never drift on a11y or close UX. Multi-item mode uses the same snap track as
 * PhoneSystemCarousel so swipe literacy transfers; single-item callers pass a
 * one-element `items` array and hide chrome automatically.
 */
export function ImageLightbox({
  items,
  initialIndex = 0,
  onClose,
}: {
  items: readonly LightboxItem[];
  initialIndex?: number;
  onClose: (finalIndex: number) => void;
}) {
  const titleId = useId();
  const scrollerRef = useRef<HTMLDivElement>(null);
  const indexRef = useRef(0);
  const multi = items.length > 1;
  const clampedInitial = Math.max(
    0,
    Math.min(initialIndex, Math.max(0, items.length - 1)),
  );
  const [index, setIndex] = useState(clampedInitial);
  indexRef.current = index;

  const active = items[index] ?? items[0];
  const close = useCallback(() => onClose(indexRef.current), [onClose]);
  usePortalModalLock(close);

  const scrollToIndex = useCallback((next: number) => {
    const el = scrollerRef.current;
    if (!el || items.length === 0) return;
    const clamped = Math.max(0, Math.min(next, items.length - 1));
    el.scrollTo({ left: clamped * el.clientWidth, behavior: 'smooth' });
    setIndex(clamped);
  }, [items.length]);

  // WHY: Mount at the caller's slide so the first paint matches the phone frame.
  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    el.scrollTo({ left: clampedInitial * el.clientWidth, behavior: 'auto' });
  }, [clampedInitial]);

  // WHY: Preload ±1 so snap advances never flash an empty decode.
  useEffect(() => {
    for (const offset of [-1, 1] as const) {
      const neighbor = items[index + offset];
      if (!neighbor?.src) continue;
      const img = new Image();
      img.src = neighbor.src;
    }
  }, [index, items]);

  useEffect(() => {
    if (!multi) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        scrollToIndex(indexRef.current - 1);
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        scrollToIndex(indexRef.current + 1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [multi, scrollToIndex]);

  const onScroll = (event: UIEvent<HTMLDivElement>) => {
    const el = event.currentTarget;
    if (el.clientWidth <= 0) return;
    const next = Math.round(el.scrollLeft / el.clientWidth);
    if (next !== index) setIndex(next);
  };

  if (!active) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-black/85 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onClick={close}
    >
      <div
        className="relative max-h-[90dvh] w-full max-w-lg pb-[max(0px,env(safe-area-inset-bottom,0px))]"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="mb-2 flex items-start justify-between gap-3">
          <p
            id={titleId}
            className="min-w-0 pt-0.5 text-xs leading-snug tracking-wide text-fg-secondary"
          >
            {active.title}
          </p>
          <button
            type="button"
            onClick={close}
            className="shrink-0 rounded-full border border-zinc-600 bg-zinc-900/90 px-3 py-1 text-xs text-fg-secondary transition hover:border-zinc-400"
          >
            關閉
          </button>
        </div>

        <div className="relative">
          <div
            ref={scrollerRef}
            className={`flex max-h-[80dvh] w-full overflow-x-auto snap-x snap-mandatory rounded-xl border border-zinc-700 shadow-2xl ${HIDE_SCROLLBAR}`}
            onScroll={onScroll}
            aria-roledescription={multi ? 'carousel' : undefined}
            aria-label={multi ? '圖片瀏覽' : undefined}
          >
            {items.map((item, i) => (
              <div
                key={`${item.src}-${i}`}
                className="flex h-full w-full shrink-0 snap-center items-center justify-center bg-void"
              >
                <img
                  src={item.src}
                  alt={item.alt ?? item.title}
                  className="max-h-[80dvh] w-full object-contain"
                  decoding="async"
                  draggable={false}
                />
              </div>
            ))}
          </div>

          {multi ? (
            <>
              <button
                type="button"
                aria-label="上一張"
                onClick={() => scrollToIndex(index - 1)}
                disabled={index <= 0}
                className={`${CHEVRON_BTN} left-2`}
              >
                <ChevronLeft className="h-4 w-4" aria-hidden />
              </button>
              <button
                type="button"
                aria-label="下一張"
                onClick={() => scrollToIndex(index + 1)}
                disabled={index >= items.length - 1}
                className={`${CHEVRON_BTN} right-2`}
              >
                <ChevronRight className="h-4 w-4" aria-hidden />
              </button>

              <div
                className="absolute inset-x-0 bottom-3 z-[2] flex justify-center gap-1.5"
                role="group"
                aria-label="圖片分頁"
              >
                {items.map((_, i) => {
                  const selected = i === index;
                  return (
                    <button
                      key={`dot-${i}`}
                      type="button"
                      aria-label={`畫面 ${i + 1}`}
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
      </div>
    </div>,
    document.body,
  );
}
