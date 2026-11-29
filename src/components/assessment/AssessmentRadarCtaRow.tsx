import type { FC, ReactNode } from 'react';
import { cn } from '../../lib/cn';
import AssessmentWriteToRadarButton, {
  type AssessmentWriteToRadarButtonProps,
} from './AssessmentWriteToRadarButton';

export type AssessmentRadarCtaRowProps = Omit<AssessmentWriteToRadarButtonProps, 'className'> & {
  /**
   * Secondary report CTA (single-leaf / axis-summary). When null, Write-to-Radar spans full width.
   * WHY: Dual row keeps generate-report out of the honor card so title copy is never waist-cut.
   */
  secondary?: ReactNode;
  /** Optional status line under the button row (e.g. submitDone). */
  status?: ReactNode;
  /** Outer row wrapper classes (not forwarded to Write-to-Radar). */
  className?: string;
};

/**
 * Dual-CTA chrome shared by report + Sync Radar when both are present.
 * WHY: 1:1 grid + compact padding keeps "Event Report" / "Sync Radar ➔" on one line at 360px —
 * never truncate with ellipsis.
 */
export const ASSESSMENT_RADAR_CTA_DUAL_BTN_CLASS =
  'h-12 w-full min-w-0 justify-center gap-1.5 px-2.5 text-xs sm:px-3.5 sm:text-sm';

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
        <div className="grid grid-cols-2 gap-2">
          <div
            className={cn(
              'min-w-0 [&_button]:h-12 [&_button]:w-full',
              '[&_button]:px-2.5 [&_button]:text-xs sm:[&_button]:px-3.5 sm:[&_button]:text-sm',
              '[&_button]:gap-1.5'
            )}
          >
            {secondary}
          </div>
          <div className="min-w-0">
            <AssessmentWriteToRadarButton
              {...writeProps}
              className={ASSESSMENT_RADAR_CTA_DUAL_BTN_CLASS}
            />
          </div>
        </div>
      ) : (
        <AssessmentWriteToRadarButton {...writeProps} className="w-full" />
      )}
      {status}
    </div>
  );
};

export default AssessmentRadarCtaRow;
