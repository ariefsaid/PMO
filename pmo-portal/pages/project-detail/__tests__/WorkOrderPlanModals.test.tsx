import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

/** #2519 — the split editor's live sum (FR-WPVA-022) and the plan editor's save path (FR-WPVA-001/002). */
const h = vi.hoisted(() => ({ setSplit: vi.fn(), clearSplit: vi.fn(), saveBatch: vi.fn() }));
const cats = vi.hoisted(() => ({ rows: [] as Array<{ id: string; code: string; name: string; archived_at: string | null }>, state: 'ready' as 'ready' | 'loading' | 'error', refetch: vi.fn() }));
vi.mock('@/src/hooks/useWorkOrderCostCategories', () => ({ useWorkOrderCostCategories: () => ({
  data: cats.state === 'ready' ? cats.rows : undefined, isError: cats.state === 'error', isFetching: false, refetch: cats.refetch,
}) }));
vi.mock('@/src/hooks/useWorkOrderPlanVsActual', () => ({
  useSetSharedSplit: () => ({ mutateAsync: h.setSplit }),
  useClearSharedSplit: () => ({ mutateAsync: h.clearSplit }),
  useSaveWorkOrderPlan: () => ({ mutateAsync: h.saveBatch }),
}));

import { AppError } from '@/src/lib/appError';
import SharedCostSplitModal from '../SharedCostSplitModal';
import WorkOrderPlanModal from '../WorkOrderPlanModal';
import { planValueProblem, splitSum } from '@/src/lib/workOrderPlanVsActual';

const wo = (id: string, n: string) => ({ id, woNumber: n, title: n, status: 'Issued' as const, currency: 'IDR', revenue: null, revenueComplete: false });

beforeEach(() => { for (const f of Object.values(h)) f.mockReset(); cats.rows = []; cats.state = 'ready'; cats.refetch.mockReset(); });

describe('splitSum / planValueProblem', () => {
  it('sums exactly in millionths and refuses an unreadable entry', () => {
    expect(splitSum(['33.3333', '33.3333', '33.3334'])).toBe(1000000n);
    expect(splitSum(['50', 'x'])).toBeNull();
  });
  it('accepts blank or a non-negative number with up to 2 decimals', () => {
    expect(planValueProblem('')).toBeNull();
    expect(planValueProblem('1200.50')).toBeNull();
    expect(planValueProblem('-1')).toBe('format');
    expect(planValueProblem('1.234')).toBe('format');
  });
});

describe('SharedCostSplitModal', () => {
  it('AC-WPVA-006 shows the live total and only saves a split of exactly 100%', async () => {
    render(<SharedCostSplitModal projectId="p1" workOrders={[wo('A', 'WO-1'), wo('B', 'WO-2')]} split={null} onClose={() => {}} />);
    fireEvent.change(screen.getByLabelText('WO-1 (%)'), { target: { value: '60' } });
    fireEvent.change(screen.getByLabelText('WO-2 (%)'), { target: { value: '30' } });
    expect(screen.getByTestId('wo-split-sum').textContent).toMatch(/90.*must be exactly 100%/);
    fireEvent.submit(screen.getByLabelText('WO-1 (%)').closest('form') as HTMLFormElement);
    expect(h.setSplit).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('WO-2 (%)'), { target: { value: '40' } });
    expect(screen.getByTestId('wo-split-sum').textContent).not.toMatch(/must be/);
    fireEvent.submit(screen.getByLabelText('WO-1 (%)').closest('form') as HTMLFormElement);
    await waitFor(() => expect(h.setSplit).toHaveBeenCalledWith({ opened: [], split: [{ workOrderId: 'A', percent: '60' }, { workOrderId: 'B', percent: '40' }] }));
  });
  it('#3798: sends the split it opened, and an older copy keeps the typed values', async () => {
    h.setSplit.mockRejectedValue(new AppError('SAV_CHANGED: this split changed since it was opened', 'SAV02'));
    const orders = [wo('A', 'WO-1'), wo('B', 'WO-2')];
    const opened = [{ workOrderId: 'A', percent: '50' }, { workOrderId: 'B', percent: '50' }];
    const { rerender } = render(<SharedCostSplitModal projectId="p1" workOrders={orders} split={opened} onClose={() => {}} />);
    // a background read brings a colleague's split while the form is open: the form still sends what it opened
    rerender(<SharedCostSplitModal projectId="p1" workOrders={orders} split={[{ workOrderId: 'A', percent: '10' }, { workOrderId: 'B', percent: '90' }]} onClose={() => {}} />);
    fireEvent.change(screen.getByLabelText('WO-1 (%)'), { target: { value: '60' } });
    fireEvent.change(screen.getByLabelText('WO-2 (%)'), { target: { value: '40' } });
    fireEvent.submit(screen.getByLabelText('WO-1 (%)').closest('form') as HTMLFormElement);
    await waitFor(() => expect(h.setSplit).toHaveBeenCalledWith(expect.objectContaining({ opened })));
    expect(await screen.findByRole('button', { name: 'Reload' })).toBeInTheDocument();
    expect(screen.getByLabelText('WO-1 (%)')).toHaveValue('60');
  });
});

describe('WorkOrderPlanModal', () => {
  it('creates new figures, updates changed ones and removes a cleared one', async () => {
    const onClose = vi.fn();
    render(<WorkOrderPlanModal projectId="p1" workOrder={wo('A', 'WO-1')} onClose={onClose}
      plans={[{ id: 'pl1', workOrderId: 'A', disciplineId: null, kind: 'crew_hours', value: '40.00', note: null }]} />);
    fireEvent.change(screen.getByLabelText('Direct budget (IDR)'), { target: { value: '1500' } });
    fireEvent.change(screen.getByLabelText('Crew hours'), { target: { value: '' } });
    fireEvent.submit(screen.getByLabelText('Crew hours').closest('form') as HTMLFormElement);
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(h.saveBatch).toHaveBeenCalledWith({ workOrderId: 'A', changes: [
      { kind: 'direct_budget', value: '1500', note: null }, { kind: 'crew_hours', value: null, note: null },
    ] });
  });

  it('#3797 sends only the figures the person changed, so a figure a colleague saved meanwhile is not put back', async () => {
    const onClose = vi.fn();
    render(<WorkOrderPlanModal projectId="p1" workOrder={wo('A', 'WO-1')} onClose={onClose}
      plans={[
        { id: 'pl1', workOrderId: 'A', disciplineId: null, kind: 'direct_budget', value: '100.00', note: null },
        { id: 'pl2', workOrderId: 'A', disciplineId: null, kind: 'indirect_budget', value: '50.00', note: null },
      ]} />);
    fireEvent.change(screen.getByLabelText('Crew hours'), { target: { value: '8' } });
    fireEvent.submit(screen.getByLabelText('Crew hours').closest('form') as HTMLFormElement);
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(h.saveBatch).toHaveBeenCalledWith({ workOrderId: 'A', changes: [{ kind: 'crew_hours', value: '8', note: null }] });
  });

  it('saves multiple changes as one operation', async () => {
    const onClose = vi.fn();
    render(<WorkOrderPlanModal projectId="p1" workOrder={wo('A', 'WO-1')} onClose={onClose} plans={[]} />);
    fireEvent.change(screen.getByLabelText('Direct budget (IDR)'), { target: { value: '100' } });
    fireEvent.change(screen.getByLabelText('Crew hours'), { target: { value: '10' } });
    fireEvent.submit(screen.getByLabelText('Crew hours').closest('form') as HTMLFormElement);
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(h.saveBatch).toHaveBeenCalledOnce();
    expect(h.saveBatch).toHaveBeenCalledWith({ workOrderId: 'A', changes: [
      { kind: 'direct_budget', value: '100', note: null }, { kind: 'crew_hours', value: '10', note: null },
    ] });
  });

  it('shows a large saved plan amount without changing its cents', () => {
    render(<WorkOrderPlanModal projectId="p1" workOrder={wo('A', 'WO-1')} onClose={() => {}}
      plans={[{ id: 'pl1', workOrderId: 'A', disciplineId: null, kind: 'direct_budget', value: '99999999999999.99', note: null }]} />);
    expect((screen.getByLabelText('Direct budget (IDR)') as HTMLInputElement).value).toBe('99999999999999.99');
  });

  it('refuses a negative figure before sending anything', async () => {
    render(<WorkOrderPlanModal projectId="p1" workOrder={wo('A', 'WO-1')} onClose={() => {}} plans={[]} />);
    fireEvent.change(screen.getByLabelText('Equipment hours'), { target: { value: '-3' } });
    fireEvent.submit(screen.getByLabelText('Equipment hours').closest('form') as HTMLFormElement);
    await screen.findAllByText(/zero or more/);
    expect(h.saveBatch).not.toHaveBeenCalled();
  });
});

describe('WorkOrderPlanModal: MP3.12 direct budget by cost category', () => {
  const portion = (categoryId: string, value: string) => ({ id: `pp-${categoryId}`, workOrderId: 'A', disciplineId: null, categoryId, kind: 'direct_budget' as const, value, note: null });
  beforeEach(() => {
    cats.rows = [
      { id: 'mat', code: 'MAT', name: 'Materials', archived_at: null },
      { id: 'lab', code: 'LAB', name: 'Labour', archived_at: null },
      { id: 'old', code: 'OLD', name: 'Old works', archived_at: '2026-12-01T00:00:00Z' },
      { id: 'gone', code: 'GON', name: 'Never used', archived_at: '2026-12-01T00:00:00Z' },
    ];
  });

  it('offers the live categories and an archived one only when a saved portion names it, with the Unallocated rest', () => {
    render(<WorkOrderPlanModal projectId="p1" workOrder={wo('A', 'WO-1')} onClose={() => {}}
      plans={[{ id: 't', workOrderId: 'A', disciplineId: null, kind: 'direct_budget', value: '500.00', note: null }]}
      portions={[portion('old', '50.00')]} />);
    expect(screen.getByLabelText('Materials')).toBeTruthy();
    expect(screen.getByLabelText('Old works (archived)')).toBeTruthy();
    expect(screen.queryByLabelText(/Never used/)).toBeNull();
    fireEvent.change(screen.getByLabelText('Materials'), { target: { value: '200' } });
    expect(screen.getByTestId('wo-plan-unallocated').textContent).toMatch(/Unallocated/);
  });

  it('saves the total and the changed portions in one form, each portion naming its category', async () => {
    const onClose = vi.fn();
    render(<WorkOrderPlanModal projectId="p1" workOrder={wo('A', 'WO-1')} onClose={onClose} plans={[]} portions={[]} />);
    fireEvent.change(screen.getByLabelText('Direct budget (IDR)'), { target: { value: '500' } });
    fireEvent.change(screen.getByLabelText('Materials'), { target: { value: '200' } });
    fireEvent.submit(screen.getByLabelText('Materials').closest('form') as HTMLFormElement);
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(h.saveBatch).toHaveBeenCalledWith({ workOrderId: 'A', changes: [
      { kind: 'direct_budget', value: '500', note: null },
      { kind: 'direct_budget', value: '200', note: null, categoryId: 'mat' },
    ] });
  });

  it('refuses a direct budget reduced below its category portions (ruling 8) and saves nothing', async () => {
    render(<WorkOrderPlanModal projectId="p1" workOrder={wo('A', 'WO-1')} onClose={() => {}}
      plans={[{ id: 't', workOrderId: 'A', disciplineId: null, kind: 'direct_budget', value: '500.00', note: null }]}
      portions={[portion('mat', '300.00')]} />);
    fireEvent.change(screen.getByLabelText('Direct budget (IDR)'), { target: { value: '200' } });
    expect(screen.getByTestId('wo-plan-unallocated').textContent).toMatch(/exceed the direct budget/);
    fireEvent.submit(screen.getByLabelText('Materials').closest('form') as HTMLFormElement);
    await new Promise((r) => setTimeout(r, 0));
    expect(h.saveBatch).not.toHaveBeenCalled();
  });

  it('refuses a split with no direct budget', async () => {
    render(<WorkOrderPlanModal projectId="p1" workOrder={wo('A', 'WO-1')} onClose={() => {}} plans={[]} portions={[]} />);
    fireEvent.change(screen.getByLabelText('Labour'), { target: { value: '10' } });
    expect(screen.getByTestId('wo-plan-unallocated').textContent).toMatch(/Enter a direct budget/);
    fireEvent.submit(screen.getByLabelText('Labour').closest('form') as HTMLFormElement);
    await new Promise((r) => setTimeout(r, 0));
    expect(h.saveBatch).not.toHaveBeenCalled();
  });

  it('clears a portion by removing it', async () => {
    const onClose = vi.fn();
    render(<WorkOrderPlanModal projectId="p1" workOrder={wo('A', 'WO-1')} onClose={onClose}
      plans={[{ id: 't', workOrderId: 'A', disciplineId: null, kind: 'direct_budget', value: '500.00', note: null }]}
      portions={[portion('mat', '300.00')]} />);
    fireEvent.change(screen.getByLabelText('Materials'), { target: { value: '' } });
    fireEvent.submit(screen.getByLabelText('Materials').closest('form') as HTMLFormElement);
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(h.saveBatch).toHaveBeenCalledWith({ workOrderId: 'A', changes: [{ kind: 'direct_budget', value: null, note: null, categoryId: 'mat' }] });
  });
});

describe('WorkOrderPlanModal: the category list read', () => {
  it('shows the failed-section state with Retry when the category list cannot be read, never a silent gap', () => {
    cats.state = 'error';
    render(<WorkOrderPlanModal projectId="p1" workOrder={wo('A', 'WO-1')} onClose={() => {}} plans={[]} portions={[]} />);
    const failed = screen.getByTestId('wo-plan-category-split-failed');
    expect(failed.textContent).toContain('Direct budget by cost category could not be loaded.');
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(cats.refetch).toHaveBeenCalled();
    // The rest of the plan stays editable.
    expect(screen.getByLabelText('Direct budget (IDR)')).toBeTruthy();
  });

  it('shows a loading state while the category list loads', () => {
    cats.state = 'loading';
    render(<WorkOrderPlanModal projectId="p1" workOrder={wo('A', 'WO-1')} onClose={() => {}} plans={[]} portions={[]} />);
    expect(screen.getByTestId('wo-plan-category-split-loading')).toBeTruthy();
    expect(screen.queryByTestId('wo-plan-category-split')).toBeNull();
  });
});
