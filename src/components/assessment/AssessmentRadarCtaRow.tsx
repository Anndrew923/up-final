import type { FC, ReactNode } from 'react';
import { cn } from '../../lib/cn';
import AssessmentWriteToRadarButton, {
  type AssessmentWriteToRadarButtonProps,
} from './AssessmentWriteToRadarButton';

export type AssessmentRadarCtaRowProps = Omit<AssessmentWriteToRadarButtonProps, 'className'> & {
  /**
   * Secondary report CTA (single-leaf / axis-summary). When null, Sync Radar spans full width.
   * WHY: Dual row keeps generate-report out of the honor card so title copy is never waist-cut.
   */
  secondary?: ReactNode;
  /** Optional status line under the button row (e.g. submitDone). */
  status?: ReactNode;
  /** Outer row wrapper classes (not forwarded to Sync Radar). */
  className?: string;
};

/**
 * Shared dual-column button chrome (applied via parent `[&_button]:*` so both cells stay SSOT).
 * WHY: `cn` has no twMerge — never put competing `text-sm`/`text-xs` on the same node.
 * Descendant selectors beat single utilities and keep Event Report + Sync Radar identical at 360px.
 */
export const ASSESSMENT_RADAR_CTA_DUAL_GRID_CLASS =
  'grid grid-cols-2 gap-2 [&_button]:inline-flex [&_button]:h-12 [&_button]:w-full [&_button]:min-w-0 [&_button]:items-center [&_button]:justify-center [&_button]:gap-1.5 [&_button]:whitespace-nowrap [&_button]:px-2.5 [&_button]:text-xs sm:[&_button]:px-3.5 sm:[&_button]:text-sm';

/**
 * Assessment footer CTAs — secondary dark-gold report + primary solid Sync Radar.
 * WHY: One mount point across seven pages prevents afterHero / full-width drift.
 */
const AssessmentRadarCtaRow: FC<AssessmentRadarCtaRowProps> = ({
  secondary = null,
  status = null,
  className,
  ...writeProps
}) => {
  const hasSecondary = secondary != null;

  return (
    <div className={cn('space-y-3', className)}>
      {hasSecondary ? (
        <div className={ASSESSMENT_RADAR_CTA_DUAL_GRID_CLASS}>
          <div className="min-w-0">{secondary}</div>
          <div className="min-w-0">
            {/* WHY no text-* here: dual grid descendant chrome owns sizing for both columns. */}
            <AssessmentWriteToRadarButton {...writeProps} className="w-full" />
          </div>
        </div>
      ) : (
        <AssessmentWriteToRadarButton {...writeProps} className="w-full text-sm" />
      )}
      {status}
    </div>
  );
};

export default AssessmentRadarCtaRow;
