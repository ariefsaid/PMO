/**
 * The billing chart on a phone: columns are narrower than their labels, yet the tallest month and the latest month
 * still carry their values, each directly above its own column (never parked at the top of the plot).
 */
import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const COLUMN = 8; // px: a phone's column, narrower than any money label
const BASE = 200; // px: the plot's floor
const PLOT_LEFT = 80; // px: left margin plus value axis
let PITCH = 20; // px between month centres; a single column is centred in its month, a pair meets at the centre with 2px between
let rows: Array<Record<string, unknown>> = [];

const columnX = (month: number, series: 'a' | 'b') => {
  const centre = PLOT_LEFT + (month + 0.5) * PITCH;
  if (!rows.some((row) => row.b != null)) return centre - COLUMN / 2;
  return series === 'a' ? centre - COLUMN - 1 : centre + 1;
};

vi.mock('recharts', () => ({
  BarChart: ({ data, children }: { data: Array<Record<string, unknown>>; children?: React.ReactNode }) => { rows = data; return <g>{children}</g>; },
  Bar: ({ children }: { children?: React.ReactNode }) => <g>{children}</g>,
  LabelList: ({ content, dataKey }: { content: (props: object) => React.ReactNode; dataKey: string }) => {
    const series = dataKey === 'labelA' ? 'a' : 'b';
    // Like Recharts: a zero month draws no column, so the label index counts the drawn columns only.
    const drawn = rows.map((row, month) => ({ row, month })).filter(({ row }) => Boolean(row[series]));
    return <g>{drawn.map(({ row, month }, index) => <g key={month}>{content({ x: columnX(month, series), y: BASE - Number(row[series] ?? 0), width: COLUMN, height: Number(row[series] ?? 0), index, value: row[dataKey] })}</g>)}</g>;
  },
  CartesianGrid: () => null,
  Cell: () => null,
  ResponsiveContainer: ({ children }: { children?: React.ReactNode }) => <svg>{children}</svg>,
  Tooltip: () => null,
  XAxis: () => null,
  YAxis: () => null,
}));

import { MonthColumns } from './charts';

const months = [40, 176, 20, 15, 10, 34].map((a, index) => ({ key: `m${index}`, tick: `M${index}`, a, labelA: `$${a}K` }));

describe('Billing chart value labels on a phone', () => {
  it('labels the tallest and the latest month, each above its own column', () => {
    render(<MonthColumns points={months} ariaLabel="Invoiced" valueAxis={(value) => String(value)} />);

    const peak = screen.getByText('$176K');
    const latest = screen.getByText('$34K');
    expect(Number(peak.getAttribute('y'))).toBe(BASE - 176 - 5);
    expect(Number(latest.getAttribute('y'))).toBe(BASE - 34 - 5);
    // Anchored to its own column: the latest ends at its column's right edge, the peak is centred on its column.
    expect(Number(latest.getAttribute('x'))).toBe(PLOT_LEFT + 5 * PITCH + (PITCH - COLUMN) / 2 + COLUMN);
    expect(Number(peak.getAttribute('x'))).toBe(PLOT_LEFT + 1 * PITCH + PITCH / 2);
    expect(screen.queryByText('$20K')).toBeNull();
  });

  it('lifts the latest label clear of a taller neighbouring column it runs over', () => {
    // The latest label is wider than its column and ends at it, so it runs over the month before; that month's
    // collected column is taller, so the label sits above it instead of touching it.
    PITCH = 40;
    const points = [
      { key: 'm0', tick: 'M0', a: 150, labelA: '$150K', b: 20, labelB: '$20K' },
      { key: 'm1', tick: 'M1', a: 30, labelA: '$30K', b: 70, labelB: '$70K' },
      { key: 'm2', tick: 'M2', a: 40, labelA: '$40K', b: 10, labelB: '$10K' },
    ];
    render(<MonthColumns points={points} ariaLabel="Invoiced" seriesNames={['Invoiced', 'Collected']} valueAxis={(value) => String(value)} />);

    const latest = screen.getByText('$40K');
    expect(Number(latest.getAttribute('y'))).toBeLessThanOrEqual(BASE - 70 - 5);
    PITCH = 20;
  });

  it('draws the label of the right month after a month with nothing drawn (Recharts counts drawn columns only)', () => {
    // Month 1 has no collected column, so Recharts' label index for later months runs one behind the month.
    // The tallest column is month 3's; its label must not land on month 2's column.
    PITCH = 60;
    const points = [
      { key: 'm0', tick: 'M0', a: 50, labelA: '$50K', b: 45, labelB: '$45K' },
      { key: 'm1', tick: 'M1', a: 50, labelA: '$50K', b: 0, labelB: '$0' },
      { key: 'm2', tick: 'M2', a: 60, labelA: '$60K', b: 62, labelB: '$62K' },
      { key: 'm3', tick: 'M3', a: 50, labelA: '$50K', b: 170, labelB: '$170K' },
      { key: 'm4', tick: 'M4', a: 40, labelA: '$40K', b: 30, labelB: '$30K' },
      { key: 'm5', tick: 'M5', a: 35, labelA: '$35K', b: 20, labelB: '$20K' },
    ];
    render(<MonthColumns points={points} ariaLabel="Invoiced" seriesNames={['Invoiced', 'Collected']} valueAxis={(value) => String(value)} />);

    const peak = screen.getByText('$170K');
    expect(Number(peak.getAttribute('y'))).toBe(BASE - 170 - 5);
    expect(Number(peak.getAttribute('x'))).toBe(columnX(3, 'b') + COLUMN / 2);
    expect(screen.queryByText('$62K')).toBeNull();
    PITCH = 20;
  });
});
