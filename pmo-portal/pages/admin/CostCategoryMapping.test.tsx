import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';

/**
 * MP 3.12: an Admin maps each kind of cost to a cost category. The first mapping applies to every cost; a later
 * change starts today or later (owner ruling 6). Migration 3043 enforces both; this screen is UX only.
 */
const h = vi.hoisted(() => ({
  role: 'Admin' as string,
  failed: false,
  refetch: vi.fn(),
  maps: [] as Array<Record<string, string | null>>,
  set: vi.fn(),
}));
vi.mock('@/src/hooks/useOrgToday', () => ({ useOrgToday: () => '2026-12-22' }));
vi.mock('@/src/hooks/useLabourCost', () => ({ useLabourClasses: () => ({ data: [{ id: 'cls-1', code: 'skilled', name: 'Skilled', archivedAt: null }] }) }));
vi.mock('@/src/hooks/useWorkOrderCostCategories', () => ({
  useWorkOrderCostCategories: () => ({ data: [
    { id: 'mat', code: 'MAT', name: 'Materials', archived_at: null },
    { id: 'lab', code: 'LAB', name: 'Labour', archived_at: null },
    { id: 'old', code: 'OLD', name: 'Old', archived_at: '2026-12-01T00:00:00Z' },
  ], isError: h.failed, refetch: h.refetch }),
  useCanManageWorkOrderCostCategories: () => h.role === 'Admin',
}));
vi.mock('@/src/hooks/useWorkOrderCostCategoryMaps', () => ({
  useWorkOrderCostCategoryMaps: () => ({ data: h.maps, isError: false, refetch: vi.fn() }),
  useSetWorkOrderCostCategoryMap: () => ({ mutateAsync: h.set, isPending: false }),
}));
import CostCategoryMapping from './CostCategoryMapping';

const map = (over: Record<string, string | null>) => ({
  id: 'm', org_id: 'o', budget_category: 'Materials', labour_class_id: null, category_id: 'mat', effective_from: '-infinity',
  created_by: null, created_at: '', updated_at: '', ...over,
});
const setup = () => {
  render(<MemoryRouter><ToastProvider><CostCategoryMapping /></ToastProvider></MemoryRouter>);
  return userEvent.setup();
};

beforeEach(() => { h.role = 'Admin'; h.failed = false; h.refetch.mockReset(); h.maps = []; h.set.mockReset(); h.set.mockResolvedValue(map({})); });

describe('CostCategoryMapping', () => {
  it('lists every budget category and live labour class with the category in force and the next change', () => {
    h.maps = [map({}), map({ id: 'n', effective_from: '2027-01-05', category_id: 'old' })];
    setup();
    const materials = screen.getByTestId('cost-category-mapping-budget:Materials');
    expect(within(materials).getAllByText('Materials')).toHaveLength(2);
    expect(materials.textContent).toMatch(/From .*: Old \(archived\)/);
    expect(screen.getByTestId('cost-category-mapping-budget:Equipment').textContent).toContain('Not mapped: Uncategorised');
    expect(screen.getByTestId('cost-category-mapping-class:cls-1').textContent).toContain('Labour: Skilled');
  });

  it('maps a cost type for the first time from the start, with no date to choose', async () => {
    const user = setup();
    await user.click(screen.getByRole('button', { name: 'Change Labour: Skilled' }));
    expect(screen.getByText(/applies to every cost of this kind/)).toBeTruthy();
    expect(screen.queryByLabelText('Applies from')).toBeNull();
    await user.selectOptions(screen.getByLabelText('Cost category'), 'lab');
    await user.click(screen.getByRole('button', { name: 'Save mapping' }));
    await waitFor(() => expect(h.set).toHaveBeenCalledWith({ type: { labourClassId: 'cls-1' }, categoryId: 'lab', effectiveFrom: null }));
  });

  it('dates a later change tomorrow by default and offers only live categories', async () => {
    h.maps = [map({})];
    const user = setup();
    await user.click(screen.getByRole('button', { name: 'Change Materials' }));
    expect(screen.getByText(/Costs dated before this day keep the category/)).toBeTruthy();
    const select = screen.getByLabelText('Cost category') as HTMLSelectElement;
    expect([...select.options].map((o) => o.textContent)).toEqual(['No category', 'Materials', 'Labour']);
    await user.selectOptions(select, 'lab');
    await user.click(screen.getByRole('button', { name: 'Save mapping' }));
    await waitFor(() => expect(h.set).toHaveBeenCalledWith({ type: { budgetCategory: 'Materials' }, categoryId: 'lab', effectiveFrom: '2026-12-23' }));
  });

  it('shows a database refusal in the form', async () => {
    h.maps = [map({})];
    h.set.mockRejectedValue(Object.assign(new Error('WOCC_MAP_PAST'), { code: '22023' }));
    const user = setup();
    await user.click(screen.getByRole('button', { name: 'Change Materials' }));
    await user.selectOptions(screen.getByLabelText('Cost category'), 'lab');
    await user.click(screen.getByRole('button', { name: 'Save mapping' }));
    expect(await screen.findByText(/Costs dated today or earlier keep their category/)).toBeTruthy();
  });

  it('is read-only for everyone but an Admin', () => {
    h.role = 'Finance';
    setup();
    expect(screen.queryByRole('button', { name: /^Change / })).toBeNull();
    expect(screen.getByText('Only an Admin can change the cost category mapping.')).toBeTruthy();
  });

  it('a failed read names the section with the approved wording and offers Retry', async () => {
    h.failed = true;
    const user = setup();
    expect(screen.getByText('Cost category mapping could not be loaded.')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(h.refetch).toHaveBeenCalled();
  });

  it('refuses a change dated today for a mapped cost type and saves nothing', async () => {
    h.maps = [map({})];
    const user = setup();
    await user.click(screen.getByRole('button', { name: 'Change Materials' }));
    const date = screen.getByLabelText('Applies from') as HTMLInputElement;
    expect(date.value).not.toBe('');
    await user.clear(date);
    await user.type(date, '2026-12-22');
    expect(screen.getAllByText(/Costs dated today or earlier keep their category/).length).toBeGreaterThan(0);
    // A date that is too early is a wrong value, not a missing one: Save stays on, a press shows the message, focuses the field and saves nothing.
    const save = screen.getByRole('button', { name: 'Save mapping' });
    expect(save).toBeEnabled();
    await user.click(save);
    expect(h.set).not.toHaveBeenCalled();
    await waitFor(() => expect(date).toHaveFocus());
  });
});
