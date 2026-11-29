/* @vitest-environment jsdom */
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AssessmentRadarCtaRow from '../AssessmentRadarCtaRow';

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

  it('renders Write-to-Radar full width when secondary is absent', () => {
    act(() => {
      root.render(<AssessmentRadarCtaRow hasScore={false} onClick={vi.fn()} />);
    });

    expect(container.textContent).toContain('Calculate ➔');
    expect(container.querySelectorAll('button')).toHaveLength(1);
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
    const grid = container.querySelector('.grid.grid-cols-2');
    expect(grid).not.toBeNull();
  });
});
