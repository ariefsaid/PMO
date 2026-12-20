import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { TimesheetGrid } from '../TimesheetGrid';

vi.mock('@/src/hooks/useIsDesktop', () => ({ useIsDesktop: () => false }));
const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((label, i) => ({ label, dateNum: String(i + 1), weekend: i > 4 }));

describe('phone timesheet day view', () => {
  it('shows daily totals and retains raw edits when switching days', () => {
    function Example() {
      const [values, setValues] = React.useState(['2', '', '', '', '', '', '']);
      return <TimesheetGrid days={days} rows={[{ id: 'p:wo:d', project: 'Project', code: null, hours: values.map(Number) }]} editable rawHours={{ 'p:wo:d': values }} onCellChange={(_id, day, value) => setValues((old) => old.map((v, i) => i === day ? value : v))} />;
    }
    render(<Example />);
    expect(screen.getAllByTestId(/^tsgrid-day-/)).toHaveLength(7);
    expect(screen.getByTestId('tsgrid-daily-total-0')).toHaveTextContent('2');
    expect(screen.getAllByRole('textbox')).toHaveLength(1);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '2.' } });
    fireEvent.click(screen.getByTestId('tsgrid-day-1'));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '3' } });
    expect(screen.getByTestId('tsgrid-daily-total-1')).toHaveTextContent('3');
    expect(screen.getByTestId('tsgrid-grand-total')).toHaveTextContent('5');
    expect(screen.getByTestId('tsgrid-row-total-p:wo:d')).toHaveTextContent('5');
    fireEvent.click(screen.getByTestId('tsgrid-day-0'));
    expect(screen.getByRole('textbox')).toHaveValue('2.');
  });
  it('routes edits to the selected day and the correct composite row', () => {
    const onCellChange = vi.fn();
    render(<TimesheetGrid days={days} editable onCellChange={onCellChange} rows={[
      { id: 'p:wo1:d', project: 'Project', code: null, hours: [1, 0, 0, 0, 0, 0, 0] },
      { id: 'p:wo2:d', project: 'Project', code: null, hours: [2, 0, 0, 0, 0, 0, 0] },
    ]} />);
    fireEvent.click(screen.getByTestId('tsgrid-day-1'));
    fireEvent.change(screen.getAllByRole('textbox')[1], { target: { value: '4' } });
    expect(onCellChange).toHaveBeenCalledWith('p:wo2:d', 1, '4');
    expect(screen.getByTestId('tsgrid-daily-total-0')).toHaveTextContent('3');
  });
  it('keeps daily totals visible for an empty week', () => {
    render(<TimesheetGrid days={days} rows={[]} editable />);
    expect(screen.getAllByTestId(/^tsgrid-day-/)).toHaveLength(7);
    expect(screen.getByTestId('tsgrid-grand-total')).toHaveTextContent('0');
  });
});
