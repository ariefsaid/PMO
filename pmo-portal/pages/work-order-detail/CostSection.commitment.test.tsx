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

describe('the cost list opened on one machine', () => {
  const usage = (reference: string | null) => {
    const lines = [{ source: 'equipment_usage', recordId: 'u1', reference, occurredOn: '2026-12-01', quantity: 1, quantityUnit: 'days' }];
    return { source: 'equipment_usage', totals: [], restricted: false, moneyByRecord: {}, lines, disciplines: [{ disciplineId: 'none', totals: [], lines }] } as never;
  };
  const renderOn = (machine: string, reference: string | null) => {
    const clear = vi.fn();
    render(<MemoryRouter><CostSection links={{ 'equipment_usage:u1': '/equipment/assets/a1' }} labels={{}} groups={[usage(reference)]} disciplines={[]} isPending={false} isError={false} onRetry={vi.fn()} moneyPending={false} machineFilter={machine} onClearMachineFilter={clear} /></MemoryRouter>);
    return clear;
  };
  it('a machine with no cost line shows the empty text and the way back, not an address over an empty table', () => {
    const clear = renderOn('/equipment/assets/a2', 'EQ-1 · Loader');
    expect(screen.queryByText(/equipment\/assets/)).toBeNull();
    expect(screen.getByTestId('cost-machine-filter')).toHaveTextContent('No costs are visible to you for this work order.');
    expect(screen.queryByRole('table')).toBeNull();
    screen.getByRole('button', { name: 'Show all costs' }).click();
    expect(clear).toHaveBeenCalledTimes(1);
  });
  it('a machine whose lines carry no name reads "Equipment", not its address', () => {
    renderOn('/equipment/assets/a1', null);
    expect(screen.queryByText(/equipment\/assets/)).toBeNull();
    expect(screen.getByTestId('cost-machine-filter')).toHaveTextContent('Equipment · Show all costs');
    expect(screen.getByTestId('cost-line-u1')).toBeInTheDocument();
  });
});

describe('a claim that adds nothing because its purchase counts', () => {
  const claims = (ids: string[], totals: unknown[] = [], moneyByRecord = {}) => {
    const lines = ids.map((recordId) => ({ source: 'expense_claim', recordId, reference: `EC-${recordId}`, occurredOn: '2026-12-01', quantity: null, quantityUnit: null }));
    return { source: 'expense_claim', totals, restricted: false, moneyByRecord, lines, disciplines: [{ disciplineId: 'none', totals, lines }] } as never;
  };
  const renderClaims = (group: never, reasons: Record<string, string>) => render(
    <MemoryRouter><CostSection links={{}} labels={{}} groups={[group]} reasons={reasons} disciplines={[]} isPending={false} isError={false} onRetry={vi.fn()} moneyPending={false} /></MemoryRouter>,
  );
  it('says "Counted with its purchase" on the record, not "Amount unavailable"', () => {
    renderClaims(claims(['a']), { 'expense_claim:a': 'counted-with-purchase' });
    expect(screen.getByTestId('cost-line-a').closest('tr')).toHaveTextContent('Counted with its purchase');
    expect(screen.queryByText('Amount unavailable')).toBeNull();
  });
  it('a claim of which a part counts shows its amount and no reason', () => {
    const money = { amount: 50, currency: 'USD' };
    renderClaims(claims(['a', 'b'], [money], { b: money }), { 'expense_claim:a': 'counted-with-purchase', 'expense_claim:b': 'counted' });
    expect(screen.getByTestId('cost-line-b').closest('tr')).not.toHaveTextContent('Counted with its purchase');
    expect(screen.getByTestId('cost-line-b').closest('tr')).toHaveTextContent('50');
  });
  it('a claim whose amount is not readable beside it keeps "Amount unavailable"', () => {
    renderClaims(claims(['a', 'b']), { 'expense_claim:a': 'counted-with-purchase' });
    expect(screen.getByText('Amount unavailable')).toBeInTheDocument();
  });
});
