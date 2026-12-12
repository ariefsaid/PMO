import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AfterFirstDataContext } from '@/src/components/shell/afterFirstDataContext';

const history = vi.hoisted(() => ({ reads: vi.fn() }));
vi.mock('@/src/components/history/RecordHistory', () => ({
  RecordHistory: ({ entityType, entityId }: { entityType: string; entityId: string }) => {
    history.reads(entityType, entityId);
    return <div>History feed</div>;
  },
}));

import { RecordActivity } from './RecordActivity';

describe('RecordActivity', () => {
  it('does not mount the history read before first data', () => {
    history.reads.mockClear();
    const view = render(<AfterFirstDataContext.Provider value={false}><RecordActivity title="Activity" entityType="sales_invoice" entityId="i1" /></AfterFirstDataContext.Provider>);
    expect(history.reads).not.toHaveBeenCalled();
    view.rerender(<AfterFirstDataContext.Provider value><RecordActivity title="Activity" entityType="sales_invoice" entityId="i1" /></AfterFirstDataContext.Provider>);
    expect(history.reads).toHaveBeenCalledWith('sales_invoice', 'i1');
    expect(screen.getByRole('region', { name: 'Activity' })).toHaveTextContent('History feed');
  });
});
