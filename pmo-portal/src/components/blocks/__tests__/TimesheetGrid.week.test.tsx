import React from 'react';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { TimesheetGrid } from '../TimesheetGrid';

vi.mock('@/src/hooks/useIsDesktop', () => ({ useIsDesktop: () => true }));
const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((label, i) => ({ label, dateNum: String(i + 1), weekend: i > 4 }));

describe('desktop timesheet week', () => {
  it('keeps the seven day columns and zero daily totals for an empty week', () => {
    render(<TimesheetGrid days={days} rows={[]} editable />);
    for (const [i, day] of days.entries()) {
      expect(screen.getByText(day.label)).toBeInTheDocument();
      expect(screen.getByTestId(`tsgrid-daily-total-${i}`)).toHaveTextContent('0');
    }
    expect(screen.getByTestId('tsgrid-grand-total')).toHaveTextContent('0');
  });
  it('places the discipline in its own column for each work order row', () => {
    render(<TimesheetGrid days={days} rows={[{ id: 'one', project: 'Project', code: 'P1', workOrderLabel: 'WO 1', disciplineLabel: 'Civil', hours: [2, 0, 0, 0, 0, 0, 0] }]} />);
    const row = screen.getByText('WO 1').closest('tr');
    expect(row).not.toBeNull();
    expect(within(row!).getByText('Civil').closest('td')).not.toBe(within(row!).getByText('WO 1').closest('td'));
  });
});
