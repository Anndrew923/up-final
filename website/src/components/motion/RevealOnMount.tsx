import { useReducedMotion, motion, type HTMLMotionProps } from 'framer-motion';
import {
  REVEAL_DURATION,
  REVEAL_EASE,
  REVEAL_HIDDEN,
  REVEAL_VISIBLE,
} from './revealTokens';

type RevealOnMountProps = Omit<
  HTMLMotionProps<'div'>,
  'initial' | 'animate' | 'whileInView' | 'viewport' | 'transition'
> & {
  /** Stagger after mount (Hero CTA uses REVEAL_BODY_DELAY after the claim). */
  delay?: number;
  /** Semantic element — Hero claim needs `h1` for outline integrity. */
  as?: 'div' | 'h1' | 'h2' | 'p';
};

/**
 * First-viewport enter — animate on mount, never whileInView.
 * WHY: Hero is already intersecting on first paint; IntersectionObserver would
 * flash empty or race. Same physics tokens as RevealSection.
 */
export function RevealOnMount({
  children,
  className,
  delay = 0,
  as = 'div',
  ...rest
}: RevealOnMountProps) {
  const reduceMotion = useReducedMotion();
  const MotionTag = motion[as];

  return (
    <MotionTag
      className={className}
      {...rest}
      initial={reduceMotion ? false : REVEAL_HIDDEN}
      animate={REVEAL_VISIBLE}
      transition={
        reduceMotion
          ? { duration: 0 }
          : { duration: REVEAL_DURATION, ease: REVEAL_EASE, delay }
      }
    >
      {children}
    </MotionTag>
  );
}
