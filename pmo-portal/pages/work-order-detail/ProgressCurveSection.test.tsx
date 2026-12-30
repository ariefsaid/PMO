import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ProgressCurveSection } from './ProgressCurveSection';

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

// The shared tooltip passes the line's name, not the date, to labelFormatter when the axis is numeric. Formatting that
// name as a date threw "Invalid time value" and replaced the whole page when the pointer crossed the chart on scroll.
it.each([
  ['today, with both lines', '2025-03-31', "30 Dec '26Planned100%Actual0%"],
  ['a future end date, with only the planned line', '2099-03-31', "31 Mar '99Planned100%"],
])('shows the date when the pointer crosses the chart: %s', async (_, endDate, text) => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-30T05:00:00Z') });
  // jsdom has no layout: give the chart its size, and leave the legend at zero so it takes no plot height.
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    return this.className.includes('recharts-legend') ? new DOMRect() : new DOMRect(0, 0, 640, 240);
  });
  const { container } = render(
    <ProgressCurveSection startDate="2025-03-01" endDate={endDate} allocations={[{ boq_item_id: 'i1', quantity: 10 }] as never}
      items={[{ id: 'i1', rate: 100 }] as never} acceptances={[]} isPending={false} isError={false} onRetry={() => {}} />,
  );
  const chart = container.querySelector('.recharts-wrapper');
  expect(chart).not.toBeNull();
  fireEvent.mouseMove(chart!, { clientX: 630, clientY: 100 });
  await waitFor(() => expect(container.querySelector('.recharts-tooltip-wrapper')).toHaveTextContent(text));
});

it('describes the progress of today to a screen reader in percent', () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-30T05:00:00Z') });
  render(
    <ProgressCurveSection startDate="2025-03-01" endDate="2025-03-31" allocations={[{ boq_item_id: 'i1', quantity: 10 }] as never}
      items={[{ id: 'i1', rate: 100 }] as never} isPending={false} isError={false} onRetry={() => {}}
      acceptances={[{ status: 'Confirmed', acceptance_date: '2025-03-15', lines: [{ boq_item_id: 'i1', quantity: 5 }] }] as never} />,
  );
  expect(screen.getByRole('img', { name: /progress curve/i })).toHaveAccessibleName('Work-order progress curve: actual 50%, planned 100% on 30 Dec 2026.');
});
