import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';

/**
 * MP 3.12: a cost category added on the page waits for the page Save. Until it is saved it does not exist in the
 * database, so the mapping form on the same page must not list it: the database would refuse it (migration 3043).
 */
const h = vi.hoisted(() => ({
  rows: [{ id: 'c1', org_id: 'org-1', code: 'LAB', name: 'Labour', archived_at: null, created_at: '2026-11-01T00:00:00Z', updated_at: '2026-11-01T00:00:00Z' }],
  create: vi.fn(),
}));
vi.mock('@/src/hooks/useOrgToday', () => ({ useOrgToday: () => '2026-12-22' }));
vi.mock('@/src/hooks/useLabourCost', () => ({ useLabourClasses: () => ({ data: [] }) }));
vi.mock('@/src/hooks/useWorkOrderCostCategories', () => ({
  WORK_ORDER_COST_CATEGORIES_KEY: ['work-order-cost-categories'],
  // One persisted read serves both settings, as on the page.
  useWorkOrderCostCategories: () => ({ data: h.rows, isPending: false, isError: false, isFetching: false, refetch: vi.fn() }),
  useCanManageWorkOrderCostCategories: () => true,
}));
vi.mock('@/src/hooks/useWorkOrderCostCategoryMaps', () => ({
  useWorkOrderCostCategoryMaps: () => ({ data: [], isError: false, refetch: vi.fn() }),
  useSetWorkOrderCostCategoryMap: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock('@/src/lib/repositories/workOrderCostCategories', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/src/lib/repositories/workOrderCostCategories')>()),
  workOrderCostCategoryRepository: { create: h.create, rename: vi.fn(), archive: vi.fn(), restore: vi.fn() },
}));
import CostCategories from './CostCategories';
import CostCategoryMapping from './CostCategoryMapping';

describe('CostCategoryMapping with an unsaved category on the page', () => {
  it('does not offer a category that is staged but not saved', async () => {
    const { SettingsSaveProvider, SettingsSaveAction } = await import('@/src/components/admin/SettingsSave');
    render(<MemoryRouter><QueryClientProvider client={new QueryClient()}><ToastProvider>
      <SettingsSaveProvider administration><CostCategories /><CostCategoryMapping /><SettingsSaveAction /></SettingsSaveProvider>
    </ToastProvider></QueryClientProvider></MemoryRouter>);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Add cost category' }));
    const add = within(screen.getByRole('dialog'));
    await user.type(add.getByLabelText(/Code/), 'MOB');
    await user.type(add.getByLabelText(/Name/), 'Mobilisation');
    await user.click(add.getByRole('button', { name: 'Add cost category' }));
    // Staged on the list, not written.
    expect(screen.getByText('Mobilisation')).toBeVisible();
    expect(h.create).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Change Materials' }));
    const form = screen.getByRole('dialog', { name: 'Map Materials' });
    const options = [...(within(form).getByLabelText('Cost category') as HTMLSelectElement).options].map((o) => o.textContent);
    expect(options).toEqual(['No category', 'Labour']);
    expect(within(form).queryByText(/Mobilisation/)).toBeNull();
    // Two settings and two forms on one page: give the typing room on a loaded machine.
  }, 45_000);
});
