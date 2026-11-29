import type { ButtonHTMLAttributes, FC } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '../../lib/cn';

/**
 * Honor-core Sync Radar CTA shell (size/type scale supplied by caller).
 * WHY: Dual CTA row applies compact `text-xs` via parent descendant chrome; solo pages pass
 * `text-sm`. Keeping type off this base avoids `cn` (no twMerge) fighting competing text sizes.
 */
export const ASSESSMENT_WRITE_TO_RADAR_BTN_CLASS =
  'inline-flex h-12 w-full items-center justify-center whitespace-nowrap rounded-xl bg-amber-500 text-center font-bold tracking-tight text-black shadow-lg shadow-amber-500/25 transition duration-150 hover:bg-amber-400 active:scale-[0.985] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300 disabled:pointer-events-none disabled:opacity-40';

export type AssessmentWriteToRadarButtonProps = Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  'children'
> & {
  /**
   * True when the page already shows a valid preview / honor-card score.
   * WHY: Avoids "write before I know my score" friction on first entry and after edits.
   */
  hasScore: boolean;
};

const AssessmentWriteToRadarButton: FC<AssessmentWriteToRadarButtonProps> = ({
  hasScore,
  className,
  type = 'button',
  ...rest
}) => {
  const { t } = useTranslation('common');
  const label = t(hasScore ? 'assessment.writeToRadarAction' : 'assessment.calculateRadarAction');

  return (
    <button type={type} className={cn(ASSESSMENT_WRITE_TO_RADAR_BTN_CLASS, className)} {...rest}>
      {label}
    </button>
  );
};

export default AssessmentWriteToRadarButton;
