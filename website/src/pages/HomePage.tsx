import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { AthletesShowcase } from '../components/AthletesShowcase';
import { ExplainerVideoCard } from '../components/ExplainerVideoCard';
import { HeroBackdrop } from '../components/HeroBackdrop';
import { HeroStoreCta } from '../components/HeroStoreCta';
import { SystemsShowcase } from '../components/SystemsShowcase';
import { RevealOnMount } from '../components/motion/RevealOnMount';
import {
  RevealSection,
  REVEAL_BODY_DELAY,
} from '../components/motion/RevealSection';
import {
  RevealStaggerGroup,
  RevealStaggerItem,
} from '../components/motion/RevealStaggerGroup';
import { SHOW_EXPLAINER_VIDEO } from '../config/marketingMedia';

interface HomePageProps {
  onDownload: () => void;
}

/**
 * Slim conversion home: Hero → (optional explainer) → #systems → #athletes → CTA.
 * Ladder / pricing / FAQ live on /science and /pricing — keep Hero first-viewport untouched.
 * Explainer mount is gated by `SHOW_EXPLAINER_VIDEO` in marketingMedia SSOT.
 * Scroll-reveal uses shared Reveal* SSOT — no local transition forks.
 */
export function HomePage({ onDownload }: HomePageProps) {
  return (
    <div className="max-w-[100vw] overflow-x-hidden">
      {/*
        Ladder flagship hero: -mt under fixed chrome, 100svh stage, bottom-anchored
        copy via flex-1 spacer (not justify-end) so short phones never overlap the fixed nav.
        overflow-hidden + rounded-b-[32px] clips media to the soft arc handoff.
      */}
      <section
        id="hero"
        className="relative flex min-h-[100svh] -mt-[var(--site-nav-offset)] flex-col overflow-hidden rounded-b-[32px] border border-white/10 border-t-0 bg-ink"
      >
        <HeroBackdrop />

        <div className="relative z-10 flex flex-1 flex-col items-center px-4 pb-[max(1.5rem,env(safe-area-inset-bottom,0px))] pt-[var(--site-nav-offset)] text-center sm:px-6 sm:pb-10">
          <div className="min-h-8 w-full flex-1 sm:min-h-10" aria-hidden />
          <div className="mx-auto w-full max-w-2xl shrink-0">
            {/*
              WHY bare stage: Hero is backdrop + claim + store CTAs only —
              pills / free-tier footnotes dilute the first-viewport hit.
              WHY RevealOnMount: already in viewport on first paint.
            */}
            <RevealOnMount as="h1" className="ui-display">
              讓每一分努力，
              <br />
              精準走在進化軌道上。
            </RevealOnMount>

            <RevealOnMount delay={REVEAL_BODY_DELAY}>
              <HeroStoreCta onDownload={onDownload} />
            </RevealOnMount>
          </div>
        </div>
      </section>

      {/*
        WHY outside 100svh Hero: explainer sits after dual-store CTAs so phone
        first-viewport claim + buttons never shift; width matches #systems via ui-container.
        Gate with SHOW_EXPLAINER_VIDEO until marketing mp4 URL is production-ready.
      */}
      {SHOW_EXPLAINER_VIDEO ? (
        <section
          className="border-b border-white/5 bg-ink py-8 sm:py-10"
          aria-label="開發者實測解析"
        >
          <div className="ui-container">
            <RevealSection>
              <ExplainerVideoCard />
            </RevealSection>
          </div>
        </section>
      ) : null}

      <section
        className="ui-section border-y border-violet-500/20 bg-night"
        id="systems"
      >
        <div className="ui-container">
          {/*
            WHY: Override ui-section-head mb on phone so title + 1×4 tabs + phone
            can share one viewport with the sticky download bar.
            Title cluster first; instrument console follows REVEAL_BODY_DELAY.
          */}
          <RevealSection className="ui-section-head mb-4 sm:mb-12">
            <p className="ui-kicker-zh">核心系統</p>
            <h2 className="ui-h2 mt-2 sm:mt-3">四大核心評測系統</h2>
          </RevealSection>
          <RevealSection delay={REVEAL_BODY_DELAY}>
            <SystemsShowcase />
          </RevealSection>
        </div>
      </section>

      {/*
        WHY: Skip `ui-section` (py-20) — mobile needs py-10 so title → card →
        dossier CTA clears one phone viewport under sticky download chrome.
        sm:py-28 matches the Ladder stage token without fighting @apply order.
      */}
      <section
        className="border-t border-white/10 bg-zinc-900/85 py-10 sm:py-28"
        id="athletes"
      >
        <div className="ui-container">
          <RevealSection className="ui-section-head mb-4 sm:mb-12">
            <p className="ui-kicker-zh">實測背書</p>
            <h2 className="ui-h2 mt-2 sm:mt-3">專項運動員實測</h2>
          </RevealSection>
          {/*
            Stagger + body delay live inside AthletesShowcase so peek-rail ref
            and card items share one motion parent.
          */}
          <AthletesShowcase />
        </div>
      </section>

      {/*
        WHY: Compact py (~½ of ui-section) so closing CTA hands off to Footer
        without a tall empty stage; pricing/science detail stay on subpages.
      */}
      <section
        className="relative overflow-x-hidden border-t border-amber-400/25 bg-gradient-to-b from-amber-500/[0.09] via-[#090B10] to-ink py-10 sm:py-14"
        id="download"
        aria-labelledby="home-cta-heading"
      >
        <div
          className="pointer-events-none absolute -top-16 left-1/2 h-40 w-[28rem] -translate-x-1/2 rounded-full bg-amber-500/10 blur-2xl"
          aria-hidden
        />
        {/*
          WHY: Distinct CTA claim (not「永久免費」) + no gray lead — hand off
          straight to download / pricing buttons without repeating /pricing copy.
        */}
        <div className="ui-container relative text-center">
          <RevealSection>
            <p className="ui-kicker-zh">開始行動</p>
            <h2 id="home-cta-heading" className="ui-h2 mt-2 sm:mt-3">
              現在就測出你的真實戰力
            </h2>
          </RevealSection>
          <RevealStaggerGroup
            delay={REVEAL_BODY_DELAY}
            className="mt-6 flex flex-col items-center justify-center gap-2.5 sm:mt-8 sm:flex-row sm:gap-3"
          >
            <RevealStaggerItem className="w-full sm:w-auto">
              <button
                type="button"
                onClick={onDownload}
                className="btn-primary min-h-11 w-full sm:w-auto"
              >
                免費下載開測
              </button>
            </RevealStaggerItem>
            <RevealStaggerItem className="w-full sm:w-auto">
              <Link
                to="/pricing"
                className="btn-secondary min-h-11 w-full sm:w-auto"
              >
                Pro 方案與常見問題
                <ArrowRight className="h-4 w-4" />
              </Link>
            </RevealStaggerItem>
            <RevealStaggerItem className="w-full sm:w-auto">
              <Link
                to="/science"
                className="btn-secondary min-h-11 w-full sm:w-auto"
              >
                科學評測與 14 階基準
                <ArrowRight className="h-4 w-4" />
              </Link>
            </RevealStaggerItem>
          </RevealStaggerGroup>
        </div>
      </section>
    </div>
  );
}
