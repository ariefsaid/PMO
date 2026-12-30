/** #3591: work orders and material requests in the palette: which types the host offers, and how their rows join the others. */
import React from 'react';
import { MemoryRouter } from 'react-router';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UserRole } from '@/types';

const h = vi.hoisted(() => ({
  delivery: vi.fn(),
  refetch: vi.fn(),
  denied: new Set<string>(),
}));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => (_action: string, entity: string) => !h.denied.has(entity) }));
vi.mock('@/src/hooks/useRecordSearch', async (orig) => ({
  ...await orig<typeof import('@/src/hooks/useRecordSearch')>(),
  useRecordSearch: () => ({
    records: [{ id: 'projects:p1', group: 'Records', title: 'Slab-7 warehouse', sub: 'Project', icon: 'projects', run: vi.fn() }],
    isPending: false, nothingAnswered: false, isError: false, refetch: vi.fn(),
  }),
}));
vi.mock('@/src/hooks/useReferenceRecordSearch', () => ({ useReferenceRecordSearch: () => ({ data: undefined, isFetching: false, isError: false, refetch: vi.fn() }) }));
vi.mock('@/src/hooks/useDeliveryRecordSearch', () => ({ useDeliveryRecordSearch: h.delivery }));

import { CommandPaletteHost } from '../CommandPaletteHost';

const row = { id: 'workOrders:w1', group: 'Records', title: 'East foundation', sub: 'Work order', code: 'SLAB-7', codeTokens: ['SLAB-7'], searchCodes: ['SLAB-7'], icon: 'doc' as const, run: vi.fn() };
const idle = { items: [], isFetching: false, isError: false, hasMore: false, refetch: h.refetch };
const renderHost = (realRole: UserRole | null = UserRole.ProjectManager) => render(
  <MemoryRouter>
    <CommandPaletteHost open onClose={() => {}} returnFocusTo={null} realRole={realRole} isOperator={false}
      needsOperatorRecovery={false} orgFeatures={{}} userViewsEntitled={false} userViewsList={[]} />
  </MemoryRouter>,
);
const lastOptions = () => h.delivery.mock.calls.at(-1)?.[2];

beforeEach(() => {
  h.denied.clear();
  h.refetch.mockReset();
  h.delivery.mockReset().mockReturnValue(idle);
});

describe('palette search for work orders and material requests (#3591)', () => {
  it.each(Object.values(UserRole))('a %s who may open both lists searches both types', (role) => {
    renderHost(role);
    expect(lastOptions()).toEqual({ enabled: true, workOrders: true, materialRequests: true });
  });

  it('a type the person may not view is not searched', () => {
    h.denied.add('workOrder');
    renderHost();
    expect(lastOptions()).toEqual({ enabled: true, workOrders: false, materialRequests: true });
  });

  it('nothing is searched before the role is known', () => {
    renderHost(null);
    expect(lastOptions()).toEqual({ enabled: true, workOrders: false, materialRequests: false });
  });

  it('the exact number comes first, before another record that only contains the text', async () => {
    h.delivery.mockReturnValue({ ...idle, items: [row] });
    renderHost();
    await userEvent.type(screen.getByRole('combobox'), 'slab-7');
    await waitFor(() => expect(screen.getAllByRole('option')[0]).toHaveTextContent('East foundation'));
    expect(screen.getAllByRole('option')[1]).toHaveTextContent('Slab-7 warehouse');
  });

  it('other records stay on screen while the new searches are still running', async () => {
    h.delivery.mockReturnValue({ ...idle, isFetching: true });
    renderHost();
    await userEvent.type(screen.getByRole('combobox'), 'slab-7');
    expect(await screen.findByRole('option', { name: /Slab-7 warehouse/ })).toBeInTheDocument();
    expect(screen.queryByText(/No results/)).toBeNull();
  });

  it('a failed search says so and Retry runs it again', async () => {
    h.delivery.mockReturnValue({ ...idle, isError: true });
    renderHost();
    await userEvent.type(screen.getByRole('combobox'), 'slab-7');
    await userEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    expect(h.refetch).toHaveBeenCalledTimes(1);
  });
});
