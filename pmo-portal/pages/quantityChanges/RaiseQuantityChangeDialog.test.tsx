import { describe, it, expect, vi, beforeEach, onTestFinished } from 'vitest';
import { resetActiveLocale, setActiveLocale } from '@/src/lib/locale/activeLocale';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import { MemoryRouter } from 'react-router';
import { pickOption } from '@/src/test/pickCombobox';
import { ToastProvider } from '@/src/components/blocks/Toast';

/** #2578 raise dialog: only over-contract, allocated, unit-rate lines are offered; R is checked before the server is asked (AC-QCR-004/005/006). */
const h = vi.hoisted(() => ({
  over: [] as unknown[], overError: false, allocationError: false, retry: vi.fn(), budget: { request_count: 0, request_limit: null as number | null },
  raise: { mutateAsync: vi.fn(), isPending: false },
}));
// The allocated-lines read stays real (it reads the mocked repositories below, #3136); the rest is stubbed.
vi.mock('@/src/hooks/useQuantityChanges', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/src/hooks/useQuantityChanges')>()),
  useOverContract: () => ({ data: h.over, isPending: false, isError: h.overError, refetch: h.retry }),
  useWorkOrderRequestBudget: () => ({ data: h.budget }),
  useQuantityChangeMutations: () => ({ raise: h.raise }),
}));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'o1' } }) }));
vi.mock('@/src/lib/repositories', () => ({
  repositories: {
    project: { searchPickerOptions: async () => ({ rows: [{ id: 'pa', name: 'Tower', short_name: null, code: 'TA-1' }, { id: 'pb', name: 'Tower', short_name: null, code: 'TB-2' }], hasMore: false }), identitiesByIds: async () => [] },
    workOrder: { list: async (projectId: string) => projectId === 'pa' ? [{ id: 'wa', wo_number: 'SPK-1', title: 'Slab', status: 'Issued' }] : projectId === 'pb' ? [{ id: 'wb', wo_number: 'SPK-1', title: 'Slab', status: 'Issued' }] : [] },
    dailySiteReport: { listContractItems: async () => { if (h.allocationError) throw new Error("offline"); return [{ id: 'l1', boq_item_id: 'b1', item_code: 'EXC', description: 'Excavation', unit: 'm3' }]; } },
  },
}));

import { RaiseQuantityChangeDialog } from './RaiseQuantityChangeDialog';

const row = (over: Record<string, unknown> = {}) => ({
  boq_item_id: 'b1', item_code: 'EXC', description: 'Excavation', unit: 'm3', rate: 50000, earning_basis: 'unit_rate', contract_quantity: 1000,
  progress_quantity: 1040, progress_source: 'assessment', forecast_quantity: null, over_progress: true, over_forecast: false, open_request_id: null, ...over,
});
const renderDialog = (onCreated = vi.fn()) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter><ToastProvider><RaiseQuantityChangeDialog presetProjectId="p1" presetWorkOrderId="w1" onClose={vi.fn()} onCreated={onCreated} /></ToastProvider></MemoryRouter>
  </QueryClientProvider>,
);

beforeEach(() => {
  h.overError = false; h.allocationError = false; h.over = [row(), row({ boq_item_id: 'b2', item_code: 'PIPE', over_progress: false }), row({ boq_item_id: 'b3', item_code: 'OPEN', open_request_id: 'q9' })];
  h.budget = { request_count: 0, request_limit: null };
  h.raise.mutateAsync.mockReset();
});

describe('RaiseQuantityChangeDialog', () => {
  it('AC-QCR-004 offers only the over-contract line that is allocated to the work order and has no open request', async () => {
    renderDialog();
    expect(await screen.findAllByTestId('qcr-raise-line')).toHaveLength(1);
    expect(screen.getByText(/EXC · Excavation/)).toBeInTheDocument();
  });

  it('AC-QCR-005 a quantity below the trigger figure is explained and nothing is sent', async () => {
    renderDialog();
    await userEvent.type(await screen.findByLabelText(/Requested total quantity/), '1030');
    await userEvent.type(screen.getByLabelText('Reason'), 'Rock');
    await userEvent.click(screen.getByRole('button', { name: 'Create draft' }));
    expect(await screen.findByText(/Cannot be below 1,040/)).toBeInTheDocument();
    expect(h.raise.mutateAsync).not.toHaveBeenCalled();
  });

  it('AC-QCR-004 sends the line with a client request id and goes to the new draft', async () => {
    h.raise.mutateAsync.mockResolvedValue('q1');
    const onCreated = vi.fn();
    renderDialog(onCreated);
    await userEvent.type(await screen.findByLabelText(/Requested total quantity/), '1100');
    await userEvent.type(screen.getByLabelText('Reason'), 'Rock found');
    await userEvent.click(screen.getByRole('button', { name: 'Create draft' }));
    expect(h.raise.mutateAsync).toHaveBeenCalledTimes(1);
    expect(h.raise.mutateAsync.mock.calls[0][0]).toMatchObject({
      workOrderId: 'w1', lines: [{ boqItemId: 'b1', requestedQuantity: '1100', reason: 'Rock found' }],
    });
    expect(typeof h.raise.mutateAsync.mock.calls[0][0].clientRequestId).toBe('string');
    expect(onCreated).toHaveBeenCalledWith('q1');
  });

  it.each([['id-ID', '1.100', '1100'], ['id-ID', '1.100,5', '1100.5'], ['en-US', '1,100.5', '1100.5']])('%s: a requested quantity typed "%s" is sent as %s', async (numberLocale, typed, sent) => {
    setActiveLocale({ locale: numberLocale === 'id-ID' ? 'id' : 'en', numberLocale, timezone: 'Asia/Jakarta' });
    onTestFinished(() => resetActiveLocale());
    h.raise.mutateAsync.mockResolvedValue('q1');
    renderDialog(vi.fn());
    await userEvent.type(await screen.findByLabelText(/Requested total quantity/), typed);
    await userEvent.type(screen.getByLabelText('Reason'), 'Rock found');
    await userEvent.click(screen.getByRole('button', { name: 'Create draft' }));
    expect(h.raise.mutateAsync.mock.calls[0][0].lines[0].requestedQuantity).toBe(sent);
  });

  it.each([['id-ID', '1100.5'], ['en-US', '1.100,5']])('%s: a requested quantity typed in the other convention ("%s") is refused and nothing is sent', async (numberLocale, typed) => {
    setActiveLocale({ locale: numberLocale === 'id-ID' ? 'id' : 'en', numberLocale, timezone: 'Asia/Jakarta' });
    onTestFinished(() => resetActiveLocale());
    renderDialog(vi.fn());
    await userEvent.type(await screen.findByLabelText(/Requested total quantity/), typed);
    await userEvent.type(screen.getByLabelText('Reason'), 'Rock found');
    await userEvent.click(screen.getByRole('button', { name: 'Create draft' }));
    expect(h.raise.mutateAsync).not.toHaveBeenCalled();
  });

  it('AC-QCR-006 at the limit the dialog says so and cannot create', async () => {
    h.budget = { request_count: 2, request_limit: 2 };
    renderDialog();
    expect(await screen.findByTestId('qcr-limit-note')).toHaveTextContent(/2 of 2 requests used/);
    expect(screen.getByRole('button', { name: 'Create draft' })).toBeDisabled();
  });

  it('#3555 without a preset the project is searched, equal titles read apart by code, and a project change drops the earlier work order and lines', async () => {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter><ToastProvider><RaiseQuantityChangeDialog onClose={vi.fn()} onCreated={vi.fn()} /></ToastProvider></MemoryRouter>
      </QueryClientProvider>,
    );
    expect(screen.getByRole('combobox', { name: /Work order/ })).toBeDisabled();
    await userEvent.click(screen.getByRole('combobox', { name: /^Project/ }));
    expect((await screen.findAllByRole('option')).map((o) => o.textContent)).toEqual(['TowerTA-1', 'TowerTB-2']);
    await userEvent.click(screen.getByRole('option', { name: /TA-1/ }));
    await pickOption(screen.getByRole('combobox', { name: /Work order/ }), /SPK-1/);
    expect(screen.getByRole('combobox', { name: /Work order/ })).toHaveTextContent('SPK-1');
    await pickOption(screen.getByRole('combobox', { name: /^Project/ }), /TB-2/);
    expect(screen.getByRole('combobox', { name: /Work order/ })).not.toHaveTextContent('SPK-1');
  });
});

it.each(["allocation", "over"])("offers retry for failed %s read", async (kind) => { h.allocationError = kind === "allocation"; h.overError = kind === "over"; renderDialog(); expect(await screen.findByRole("button", {name: /retry/i})).toBeInTheDocument(); expect(screen.queryByText("No allocated contract line on this work order is over its contract quantity")).toBeNull();});
