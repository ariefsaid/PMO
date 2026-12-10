import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ProcurementActivity } from './ProcurementActivity';

vi.unmock('@/pages/procurement/ProcurementActivity'); // test/setup.ts stubs it for the purchase page suites
vi.mock('@/src/components/history/RecordHistory', () => ({
  RecordHistory: (p: { entityType: string; entityId: string; includeChildren?: boolean }) => (
    <div data-testid="history" data-type={p.entityType} data-id={p.entityId} data-children={String(p.includeChildren)} />
  ),
}));

describe('ProcurementActivity', () => {
  it('shows the history of this purchase and its documents under an Activity heading', () => {
    render(<ProcurementActivity procurementId="po-1" />);
    expect(screen.getByRole('region', { name: 'Activity' })).toBeInTheDocument();
    const h = screen.getByTestId('history');
    expect(h).toHaveAttribute('data-type', 'procurement');
    expect(h).toHaveAttribute('data-id', 'po-1');
    expect(h).toHaveAttribute('data-children', 'true');
  });
});
