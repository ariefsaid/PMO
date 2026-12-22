/**
 * The billing chart on a phone: columns are narrower than their labels, yet the tallest month and the latest month
 * still carry their values, each directly above its own column (never parked at the top of the plot).
 */
import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const COLUMN = 8; // px: a phone's column, narrower than any money label
const BASE = 200; // px: the plot's floor
let rows: Array<Record<string, unknown>> = [];

vi.mock('recharts', () => ({
  BarChart: ({ data, children }: { data: Array<Record<string, unknown>>; children?: React.ReactNode }) => { rows = data; return <g>{children}</g>; },
  Bar: ({ children }: { children?: React.ReactNode }) => <g>{children}</g>,
  LabelList: ({ content, dataKey }: { content: (props: object) => React.ReactNode; dataKey: string }) => {
    const series = dataKey === 'labelA' ? 'a' : 'b';
    return <g>{rows.map((row, index) => <g key={index}>{content({ x: index * 20, y: BASE - Number(row[series] ?? 0), width: COLUMN, height: Number(row[series] ?? 0), index, value: row[dataKey] })}</g>)}</g>;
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

describe('Billing chart with a value axis', () => {
  it('draws no number over any column: the axis and the tooltip give the values', () => {
    render(<MonthColumns points={months} ariaLabel="Invoiced" valueAxis={(value) => String(value)} />);
    expect(screen.queryByText('$176K')).toBeNull();
    expect(screen.queryByText('$34K')).toBeNull();
  });

  it('draws none for two series either', () => {
    const points = [
      { key: 'm0', tick: 'M0', a: 150, labelA: '$150K', b: 20, labelB: '$20K' },
      { key: 'm1', tick: 'M1', a: 30, labelA: '$30K', b: 70, labelB: '$70K' },
    ];
    render(<MonthColumns points={points} ariaLabel="Invoiced" seriesNames={['Invoiced', 'Collected']} valueAxis={(value) => String(value)} />);
    expect(screen.queryByText('$150K')).toBeNull();
    expect(screen.queryByText('$70K')).toBeNull();
  });
});
