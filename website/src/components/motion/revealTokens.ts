/**
 * Site-wide scroll-reveal physics SSOT.
 * WHY: One token file so RevealSection / Stagger / OnMount stay byte-equal —
 * pages must import tokens, never invent local opacity/y/duration forks.
 */
export const REVEAL_EASE = [0.22, 1, 0.36, 1] as const;
export const REVEAL_DURATION = 0.6;
/** Title → body handoff (copy blocks + CTA rows after section heads). */
export const REVEAL_BODY_DELAY = 0.15;
/** Default card / CTA child stagger. */
export const REVEAL_STAGGER = 0.1;
export const REVEAL_VIEWPORT = { once: true, amount: 0.2 } as const;
export const REVEAL_HIDDEN = { opacity: 0, y: 24 };
export const REVEAL_VISIBLE = { opacity: 1, y: 0 };
