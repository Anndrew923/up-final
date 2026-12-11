import { useState } from 'react';
import {
  HERO_VIDEO_SRC,
  MARKETING_POSTER_SRC,
} from '../config/marketingMedia';
import { OptionalLoopVideo } from './OptionalLoopVideo';

const HERO_MEDIA =
  'absolute inset-0 h-full w-full object-cover object-[center_38%]';

/**
 * Ladder-style full-bleed hero media — clear upper half, ink wash only in lower 50%.
 * WHY: Thick full-frame darken hid the training still; bottom-only gradient keeps
 * type/CTAs readable while the photo/video subject stays visible. No media chrome —
 * first viewport stays a pure stage.
 *
 * Clip radius lives on the Hero `<section>` (`overflow-hidden rounded-b-[32px]`) —
 * this layer fills inset-0 and must not fork a second radius that can drift.
 *
 * Video swap path (one-line flip):
 * 1. Drop mp4 under `website/public/` (e.g. `/hero-loop.mp4`)
 * 2. Set `HERO_VIDEO_SRC` in `config/marketingMedia.ts`
 * 3. This component mounts `<video autoPlay muted loop playsInline>` via OptionalLoopVideo
 * While `HERO_VIDEO_SRC` is null: battle still + tech-grid/glow overlays (above media).
 */
export function HeroBackdrop() {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      <div className="absolute inset-0 bg-ink" aria-hidden />

      {/* Core battle still — always present as poster / still-only stage. */}
      <img
        src={MARKETING_POSTER_SRC}
        alt=""
        className={HERO_MEDIA}
        decoding="async"
        fetchPriority="high"
        loading="eager"
      />

      {/*
        VIDEO SLOT — reserved standard loop attributes live in OptionalLoopVideo:
        autoPlay · muted · loop · playsInline.
        Activate by setting HERO_VIDEO_SRC (marketingMedia SSOT); leave null until
        the campaign film is ready so the still + atmosphere fallback stays primary.
      */}
      {HERO_VIDEO_SRC ? <HeroLoopOverlay src={HERO_VIDEO_SRC} /> : null}

      {/*
        Atmosphere ABOVE media — opaque JPG/video would otherwise bury the grid.
        Mask fades the grid toward the lower CTA band so type stays readable.
      */}
      <div
        className="absolute inset-0 bg-grid-faint bg-grid opacity-[0.4] [mask-image:linear-gradient(to_bottom,black_10%,transparent_75%)]"
        aria-hidden
      />
      <div
        className="absolute -left-16 top-1/4 h-64 w-64 animate-pulse rounded-full bg-energy/20 blur-3xl motion-reduce:animate-none"
        aria-hidden
      />
      <div
        className="absolute -right-10 top-1/3 h-72 w-72 animate-pulse rounded-full bg-violet-500/15 blur-3xl [animation-delay:1.2s] motion-reduce:animate-none"
        aria-hidden
      />
      <div
        className="absolute bottom-1/4 left-1/2 h-48 w-[28rem] -translate-x-1/2 animate-pulse rounded-full bg-amber-500/12 blur-3xl [animation-delay:0.6s] motion-reduce:animate-none"
        aria-hidden
      />

      {/* Soft top veil — keeps fixed nav readable without muting the hero subject. */}
      <div
        className="absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-ink/50 to-transparent"
        aria-hidden
      />

      {/* Lower 50% only: transparent → ink, matching Ladder bottom-anchor treatment. */}
      <div
        className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-ink via-ink/85 to-transparent"
        aria-hidden
      />
      <div
        className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-ink to-transparent"
        aria-hidden
      />
    </div>
  );
}

/**
 * Silent autoplay overlay — only mounts when `HERO_VIDEO_SRC` is set.
 * WHY separate node: ready-fade needs state, but still-only Hero must stay
 * hook-free (no dead useState while video SSOT is null).
 */
function HeroLoopOverlay({ src }: { src: string }) {
  const [ready, setReady] = useState(false);

  return (
    <OptionalLoopVideo
      src={src}
      poster={MARKETING_POSTER_SRC}
      onReadyChange={setReady}
      className={`${HERO_MEDIA} transition-opacity duration-500 ${
        ready ? 'opacity-100' : 'opacity-0'
      }`}
    />
  );
}
