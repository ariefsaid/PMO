import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { CostSection } from './CostSection';

const group = (source: string) => ({
  source, totals: [], restricted: false, moneyByRecord: {},
  disciplines: [{ disciplineId: 'none', totals: [], lines: [{ source, recordId: 'r1', reference: 'GR-0001', occurredOn: '2026-12-01', quantity: null, quantityUnit: null }] }],
}) as never;

const renderIt = (source: string) => render(
  <MemoryRouter><CostSection links={{}} labels={{}} groups={[group(source)]} disciplines={[]} isPending={false} isError={false} onRetry={vi.fn()} moneyPending={false} /></MemoryRouter>,
);

describe('JOB-PU22 the work order cost page says what a receipt is still missing', () => {
  it('a goods receipt with no bill says it counts once its supplier bill is recorded, not "amount unavailable"', () => {
    renderIt('goods_receipt');
    expect(screen.getByTestId('cost-commitment-goods_receipt')).toHaveTextContent(/receipt counts once its supplier bill is recorded/);
    expect(screen.queryByText('Amount unavailable')).toBeNull();
  });
  it('a source that is not a purchase commitment keeps its own wording', () => {
    renderIt('vendor_bill');
    expect(screen.getByText('Amount unavailable')).toBeInTheDocument();
  });
});

describe('#3163 equipment usage totals per machine', () => {
  const line = (recordId: string, reference: string, quantity: number, unit = 'days') => ({ source: 'equipment_usage', recordId, reference, occurredOn: '2026-12-01', quantity, quantityUnit: unit });
  it('adds each machine\'s day lines into one total, apart from other machines and units', () => {
    const lines = [line('a', 'EQ-1 · Loader', 1), line('b', 'EQ-1 · Loader', 1), line('c', 'EQ-2 · Crane', 1), line('d', 'EQ-2 · Crane', 4, 'hours')];
    const g = { source: 'equipment_usage', totals: [], restricted: false, moneyByRecord: {}, lines, disciplines: [{ disciplineId: 'none', totals: [], lines }] } as never;
    render(<MemoryRouter><CostSection links={{}} labels={{}} groups={[g]} disciplines={[]} isPending={false} isError={false} onRetry={vi.fn()} moneyPending={false} /></MemoryRouter>);
    expect(screen.getByTestId('cost-machine-total-EQ-1 · Loader-days').closest('tr')).toHaveTextContent('EQ-1 · Loader: total');
    expect(screen.getByTestId('cost-machine-total-EQ-1 · Loader-days').closest('tr')).toHaveTextContent(/2\s*days/);
    expect(screen.getByTestId('cost-machine-total-EQ-2 · Crane-days').closest('tr')).toHaveTextContent(/1\s*day/);
    expect(screen.getByTestId('cost-machine-total-EQ-2 · Crane-hours').closest('tr')).toHaveTextContent(/4\s*hours/);
  });
  it('a source other than equipment usage gets no machine totals', () => {
    renderIt('goods_receipt');
    expect(screen.queryByTestId(/cost-machine-total/)).toBeNull();
  });
});
