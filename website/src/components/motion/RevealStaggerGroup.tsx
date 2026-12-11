import { forwardRef, type ReactNode } from 'react';
import { useReducedMotion, motion, type HTMLMotionProps } from 'framer-motion';
import {
  REVEAL_DURATION,
  REVEAL_EASE,
  REVEAL_HIDDEN,
  REVEAL_STAGGER,
  REVEAL_VIEWPORT,
  REVEAL_VISIBLE,
} from './revealTokens';

export { REVEAL_STAGGER };

type RevealStaggerGroupProps = Omit<
  HTMLMotionProps<'div'>,
  'initial' | 'whileInView' | 'viewport' | 'variants' | 'animate'
> & {
  children: ReactNode;
  /** Override default 0.1s child stagger when a denser rail needs tighter timing. */
  stagger?: number;
  /** Delay before first child (title → body handoff via REVEAL_BODY_DELAY). */
  delay?: number;
};

/**
 * Parent for staggered card / list reveals.
 * WHY: One container owns `staggerChildren` so list pages stay in lockstep with
 * RevealSection physics — no per-card duration forks.
 * Ref forwards to the motion root (Athletes peek rail needs the scroll node).
 */
export const RevealStaggerGroup = forwardRef<
  HTMLDivElement,
  RevealStaggerGroupProps
>(function RevealStaggerGroup(
  {
    children,
    className,
    stagger = REVEAL_STAGGER,
    delay = 0,
    ...rest
  },
  ref,
) {
  const reduceMotion = useReducedMotion();

  return (
    <motion.div
      ref={ref}
      className={className}
      {...rest}
      initial="hidden"
      whileInView="show"
      viewport={REVEAL_VIEWPORT}
      variants={{
        hidden: {},
        show: {
          transition: reduceMotion
            ? { staggerChildren: 0, delayChildren: 0 }
            : { staggerChildren: stagger, delayChildren: delay },
        },
      }}
    >
      {children}
    </motion.div>
  );
});

RevealStaggerGroup.displayName = 'RevealStaggerGroup';

type RevealStaggerItemProps = Omit<
  HTMLMotionProps<'div'>,
  'variants' | 'initial' | 'animate'
> & {
  children: ReactNode;
};

/**
 * Child of RevealStaggerGroup — inherits stagger; same opacity/y as RevealSection.
 */
export function RevealStaggerItem({
  children,
  className,
  ...rest
}: RevealStaggerItemProps) {
  const reduceMotion = useReducedMotion();

  return (
    <motion.div
      className={className}
      {...rest}
      variants={{
        hidden: reduceMotion ? REVEAL_VISIBLE : REVEAL_HIDDEN,
        show: {
          ...REVEAL_VISIBLE,
          transition: reduceMotion
            ? { duration: 0 }
            : { duration: REVEAL_DURATION, ease: REVEAL_EASE },
        },
      }}
    >
      {children}
    </motion.div>
  );
}
