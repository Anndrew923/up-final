import { useReducedMotion, motion, type HTMLMotionProps } from 'framer-motion';
import {
  REVEAL_BODY_DELAY,
  REVEAL_DURATION,
  REVEAL_EASE,
  REVEAL_HIDDEN,
  REVEAL_STAGGER,
  REVEAL_VIEWPORT,
  REVEAL_VISIBLE,
} from './revealTokens';

// Re-export tokens so existing `from './RevealSection'` imports keep working.
export {
  REVEAL_BODY_DELAY,
  REVEAL_DURATION,
  REVEAL_EASE,
  REVEAL_HIDDEN,
  REVEAL_STAGGER,
  REVEAL_VIEWPORT,
  REVEAL_VISIBLE,
};

type RevealSectionProps = Omit<
  HTMLMotionProps<'div'>,
  'initial' | 'whileInView' | 'viewport' | 'transition' | 'animate'
> & {
  /** Extra delay after viewport enter (use REVEAL_BODY_DELAY for body after title). */
  delay?: number;
};

/**
 * Site-wide scroll-reveal wrapper.
 * WHY: Centralize enter rhythm; Omit locked motion props so callers cannot
 * desync brand physics via rest spreads. Honors prefers-reduced-motion
 * (skip initial offset + zero duration — no flash, no motion).
 */
export function RevealSection({
  children,
  className,
  delay = 0,
  ...rest
}: RevealSectionProps) {
  const reduceMotion = useReducedMotion();

  return (
    <motion.div
      className={className}
      {...rest}
      initial={reduceMotion ? false : REVEAL_HIDDEN}
      whileInView={REVEAL_VISIBLE}
      viewport={REVEAL_VIEWPORT}
      transition={
        reduceMotion
          ? { duration: 0 }
          : { duration: REVEAL_DURATION, ease: REVEAL_EASE, delay }
      }
    >
      {children}
    </motion.div>
  );
}
