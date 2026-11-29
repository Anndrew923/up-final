/* @vitest-environment jsdom */
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AssessmentRadarCtaRow, {
  ASSESSMENT_RADAR_CTA_DUAL_GRID_CLASS,
} from '../AssessmentRadarCtaRow';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) =>
      key === 'assessment.writeToRadarAction'
        ? 'Sync Radar ➔'
        : key === 'assessment.calculateRadarAction'
          ? 'Calculate ➔'
          : key,
  }),
}));

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

describe('AssessmentRadarCtaRow', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it('renders Sync Radar full width when secondary is absent', () => {
    act(() => {
      root.render(<AssessmentRadarCtaRow hasScore={false} onClick={vi.fn()} />);
    });

    const button = container.querySelector('button');
    expect(button?.textContent).toContain('Calculate ➔');
    expect(button?.className).toContain('text-sm');
    expect(container.querySelectorAll('button')).toHaveLength(1);
    expect(container.querySelector('.grid')).toBeNull();
  });

  it('places secondary report beside primary Sync Radar in equal columns', () => {
    act(() => {
      root.render(
        <AssessmentRadarCtaRow
          hasScore
          onClick={vi.fn()}
          secondary={<button type="button">Event Report</button>}
        />
      );
    });

    const buttons = container.querySelectorAll('button');
    expect(buttons).toHaveLength(2);
    expect(container.textContent).toContain('Event Report');
    expect(container.textContent).toContain('Sync Radar');

    const grid = container.querySelector('div.grid');
    expect(grid).not.toBeNull();
    expect(grid?.className).toContain('grid-cols-2');
    expect(grid?.className).toContain('[&_button]:text-xs');
    expect(grid?.className).toContain('[&_button]:whitespace-nowrap');
    expect(grid?.className).not.toContain('truncate');

    for (const btn of Array.from(buttons)) {
      expect(btn.className).not.toContain('truncate');
    }
  });

  it('exports dual grid chrome without competing text utilities on the Sync button', () => {
    expect(ASSESSMENT_RADAR_CTA_DUAL_GRID_CLASS).toContain('grid-cols-2');
    expect(ASSESSMENT_RADAR_CTA_DUAL_GRID_CLASS).toContain('[&_button]:text-xs');
    expect(ASSESSMENT_RADAR_CTA_DUAL_GRID_CLASS).toContain('sm:[&_button]:text-sm');
    expect(ASSESSMENT_RADAR_CTA_DUAL_GRID_CLASS).not.toContain('truncate');

    act(() => {
      root.render(
        <AssessmentRadarCtaRow
          hasScore
          onClick={vi.fn()}
          secondary={<button type="button">Event Report</button>}
        />
      );
    });

    const sync = Array.from(container.querySelectorAll('button')).find((el) =>
      el.textContent?.includes('Sync Radar')
    );
    // WHY: Type scale lives on the grid descendant selector — button must not carry text-sm.
    expect(sync?.className).not.toContain('text-sm');
    expect(sync?.className).not.toContain('text-xs');
  });
});
