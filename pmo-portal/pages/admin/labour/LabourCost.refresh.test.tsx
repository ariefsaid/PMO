import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import { SettingsSaveAction, SettingsSaveProvider } from '@/src/components/admin/SettingsSave';
import { ToastProvider } from '@/src/components/blocks/Toast';
import LabourCost from './LabourCost';

const repo = vi.hoisted(() => ({
  enabled: async () => true, classes: vi.fn(), assignments: async () => [],
  rates: async () => [{ id: 'r', subjectKind: 'role', roleKey: 'Engineer', classId: 'direct',
    amount: '100', basis: 'hourly', effectiveFrom: '2026-01-01', effectiveTo: null }],
  people: async () => ({ asOf: '2026-12-01', unpricedPeople: 0, unpricedHours: '0.00', people: [] }),
  archiveRate: vi.fn(), archiveClass: vi.fn(), applyIfCurrent: vi.fn(), applyInterval: vi.fn(),
}));
vi.mock('@/src/lib/repositories/labourCost', () => ({ labourCostRepository: repo }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { org_id: 'org' } }) }));
vi.mock('@/src/hooks/useOrgId', () => ({ useOrgId: () => 'org' }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => true, CanWrite: ({ children }: { children: React.ReactNode }) => <>{children}</> }));

vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrencyState: () => ({ currency: 'IDR', isResolved: true, isError: false }) }));

const classRow = async (name: string) => (await within(await screen.findByTestId('labour-classes')).findByText(name)).closest('li') as HTMLElement;
const choose = async (user: ReturnType<typeof userEvent.setup>, row: HTMLElement, item: string) => {
  await user.click(within(row).getByRole('button', { name: /^(Row actions|Actions for)/ }));
  await user.click(await screen.findByRole('menuitem', { name: item }));
};

const guard = { id: 'guard', name: 'Guard', code: 'guard', archivedAt: null };
beforeEach(() => {
  vi.clearAllMocks();
  repo.classes.mockResolvedValue([guard]);
  repo.applyIfCurrent.mockImplementation(({ before, archived }: { before: { id: string }; archived: boolean }) => repo.archiveClass({ id: before.id, archived }));
  repo.applyInterval.mockImplementation(({ row }: { row: { id: string } }) => repo.archiveRate(row.id));
});

async function stageBoth() {
  const user = userEvent.setup();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/?tab=classes']}><ToastProvider><SettingsSaveProvider administration>
    <LabourCost /><SettingsSaveAction />
  </SettingsSaveProvider></ToastProvider></MemoryRouter></QueryClientProvider>);
  await choose(user, await classRow('Guard'), 'Archive');
  await user.click(screen.getByRole('tab', { name: 'Class and role rates' }));
  await choose(user, (await within(screen.getByTestId('labour-rates')).findByText('Engineer')).closest('tr') as HTMLElement, 'Archive');
  await user.click(screen.getByRole('button', { name: 'Archive rate' }));
  return () => user.click(screen.getByRole('button', { name: 'Save changes' }));
}

it('checks the server before writing any draft when another editor renamed a class', async () => {
  const save = await stageBoth();
  repo.classes.mockResolvedValue([{ ...guard, name: 'Changed' }]);
  await save();
  await screen.findByText(/This row changed/);
  expect(repo.archiveClass).not.toHaveBeenCalled();
  expect(repo.archiveRate).not.toHaveBeenCalled();
});

it('keeps only the refused rate after a successful class refresh', async () => {
  const save = await stageBoth();
  repo.archiveClass.mockImplementationOnce(async () => {
    repo.classes.mockResolvedValue([{ ...guard, archivedAt: '2026-12-21' }]);
  });
  repo.archiveRate.mockRejectedValueOnce({ code: '23514' });
  await save();
  await screen.findByText(/would change hours already priced/i);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled());
  await save();
  await waitFor(() => expect(repo.archiveRate).toHaveBeenCalledTimes(2));
  expect(repo.archiveClass).toHaveBeenCalledTimes(1);
});

it('identifies the unsaved changes when preflight fails and permits a fresh retry', async () => {
  const save = await stageBoth();
  repo.classes.mockRejectedValueOnce(new Error('Offline'));
  await save();
  expect(await screen.findAllByText('Could not verify this change. Retry loading the settings before saving.')).toHaveLength(2);
  expect(repo.archiveClass).not.toHaveBeenCalled();
  expect(repo.archiveRate).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled());
  await save();
  await waitFor(() => expect(repo.archiveRate).toHaveBeenCalledTimes(1));
  expect(repo.archiveClass).toHaveBeenCalledTimes(1);
});

it('refreshes a conflicting class before undo and reopening', async () => {
  const user = userEvent.setup();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/?tab=classes']}><ToastProvider><SettingsSaveProvider administration>
    <LabourCost /><SettingsSaveAction />
  </SettingsSaveProvider></ToastProvider></MemoryRouter></QueryClientProvider>);
  await choose(user, await classRow('Guard'), 'Archive');
  repo.applyIfCurrent.mockImplementationOnce(async () => {
    repo.classes.mockResolvedValue([{ ...guard, name: 'Updated Guard' }]);
    throw Object.assign(new Error('changed'), { code: '40001' });
  });
  await user.click(screen.getByRole('button', { name: 'Save changes' }));
  await screen.findByText(/This row changed/);
  await user.click(screen.getByRole('button', { name: 'Undo' }));
  await choose(user, await classRow('Updated Guard'), 'Rename');
  expect(await screen.findByRole('dialog')).toBeInTheDocument();
});

it('keeps the conflicting proposal through a failed refresh and allows retry before reopening', async () => {
  const user = userEvent.setup();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/?tab=classes']}><ToastProvider><SettingsSaveProvider administration>
    <LabourCost /><SettingsSaveAction />
  </SettingsSaveProvider></ToastProvider></MemoryRouter></QueryClientProvider>);
  await choose(user, await classRow('Guard'), 'Archive');
  repo.applyIfCurrent.mockImplementationOnce(async () => {
    repo.classes.mockRejectedValue(new Error('Offline'));
    throw Object.assign(new Error('changed'), { code: '40001' });
  });
  await user.click(screen.getByRole('button', { name: 'Save changes' }));
  await screen.findByText(/This row changed/);
  expect(screen.getByText('Archive Guard')).toBeVisible();
  repo.classes.mockResolvedValue([{ ...guard, name: 'Updated Guard' }]);
  await user.click(await screen.findByRole('button', { name: 'Retry' }));
  await classRow('Updated Guard');
  expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  await user.click(screen.getByRole('button', { name: 'Undo' }));
  await choose(user, await classRow('Updated Guard'), 'Rename');
  expect(within(screen.getByRole('dialog')).getByLabelText(/Name/)).toHaveValue('Updated Guard');
});
