import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { SUPPORT_EMAIL } from '../../config/supportContact';

/** Shared energy underline for legal mailto / cross-doc links. */
export const LEGAL_INLINE_LINK_CLASS =
  'text-energy underline-offset-2 hover:underline';

export interface LegalTocItem {
  id: string;
  label: string;
}

/**
 * Shared chrome for long-form legal pages (/privacy, /terms).
 * WHY: One shell keeps TOC rhythm + header density aligned without copy-paste drift.
 */
export function LegalDocShell({
  kicker,
  title,
  lead,
  effectiveDate,
  crossLink,
  toc,
  tocAriaLabel,
  children,
}: {
  kicker: string;
  title: string;
  lead: ReactNode;
  effectiveDate: string;
  /** Optional cross-doc pointer under the revision date. */
  crossLink?: ReactNode;
  toc: readonly LegalTocItem[];
  tocAriaLabel: string;
  children: ReactNode;
}) {
  return (
    <div className="max-w-[100vw] overflow-x-hidden">
      <section className="border-b border-white/5 bg-panel/50">
        <div className="ui-container py-8 sm:py-16">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-sm text-fg-muted hover:text-fg"
          >
            <ArrowLeft className="h-4 w-4" />
            返回首頁
          </Link>
          <p className="ui-kicker-zh mt-6">{kicker}</p>
          <h1 className="mt-3 max-w-3xl text-balance text-3xl font-bold tracking-tight text-white sm:text-4xl">
            {title}
          </h1>
          <div className="ui-body mt-4 max-w-2xl">{lead}</div>
          <p className="ui-label mt-3 tabular-nums">
            生效／最後修訂：{effectiveDate}
          </p>
          {crossLink ? (
            <div className="ui-body mt-3 max-w-2xl text-sm">{crossLink}</div>
          ) : null}

          <nav
            className="mt-6 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap"
            aria-label={tocAriaLabel}
          >
            {toc.map((item) => (
              <a
                key={item.id}
                href={`#${item.id}`}
                className="rounded-lg border border-white/15 bg-steel/80 px-3 py-2 text-center text-xs tracking-wide text-fg-secondary transition hover:border-energy/40 hover:text-energy sm:text-left sm:text-xs"
              >
                {item.label}
              </a>
            ))}
          </nav>
        </div>
      </section>

      <section className="ui-section">
        <div className="ui-container max-w-3xl space-y-6">{children}</div>
      </section>
    </div>
  );
}

export function LegalEm({ children }: { children: ReactNode }) {
  return <strong className="font-medium text-fg">{children}</strong>;
}

export function SupportMailLink({ subject }: { subject?: string }) {
  const href = subject
    ? `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}`
    : `mailto:${SUPPORT_EMAIL}`;

  return (
    <a href={href} className={LEGAL_INLINE_LINK_CLASS}>
      {SUPPORT_EMAIL}
    </a>
  );
}

export function LegalPolicyCard({
  id,
  kicker,
  title,
  icon: Icon,
  children,
}: {
  id: string;
  kicker: string;
  title: string;
  icon: LucideIcon;
  children: ReactNode;
}) {
  return (
    <article id={id} className="ui-card min-w-0 p-4 sm:p-8">
      <div className="flex min-w-0 items-start gap-3">
        <Icon
          className="mt-0.5 h-5 w-5 shrink-0 text-fg-secondary"
          aria-hidden
        />
        <div className="min-w-0 flex-1">
          <p className="ui-kicker-zh mb-2">{kicker}</p>
          <h2 className="text-xl text-white sm:text-2xl">{title}</h2>
          <div className="mt-4 space-y-3 text-sm leading-relaxed text-fg-secondary">
            {children}
          </div>
        </div>
      </div>
    </article>
  );
}
