import React from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { resetActiveLocale, setActiveLocale } from '@/src/lib/locale/activeLocale';
import { fireEvent, render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SettingsSaveAction, SettingsSaveProvider } from '@/src/components/admin/SettingsSave';

const h = vi.hoisted(() => ({ update: vi.fn(), add: vi.fn(), rename: vi.fn(), archive: vi.fn(), targets: vi.fn(), workedMinutes: 1200, allow: true, readError: false, label: 'Fitness', org: 'org-a' }));
vi.mock('@/src/hooks/useOrgId', () => ({ useOptionalOrgId: () => h.org }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => h.allow }));
vi.mock('@/src/components/blocks/Toast', async (original) => ({ ...await original<typeof import('@/src/components/blocks/Toast')>(), useToast: () => ({ toast: vi.fn() }) }));
vi.mock('@/src/hooks/useSafetyDays', () => ({
  useSafetyList: (kind: string) => ({ data: h.readError ? undefined : kind === 'check_type' ? [{ id: 'one', label: h.label, archived_at: null }, { id: 'two', label: 'Old', archived_at: '2026-01-01' }] : [], isError: h.readError, refetch: async () => ({ data: h.readError ? undefined : kind === 'check_type' ? [{ id: 'one', label: h.label, archived_at: null }, { id: 'two', label: 'Old', archived_at: '2026-01-01' }] : [], isError: h.readError }) }),
  useSafetyMutations: () => ({ addItem: { mutateAsync: h.add }, updateItem: { mutateAsync: h.update } }),
}));
vi.mock('@/src/hooks/useSafetyTargets', () => ({
  useSafetyTargets: () => ({ data: h.readError ? undefined : { workedMinutes: h.workedMinutes }, isError: h.readError, isPending: false, refetch: vi.fn() }),
  useSetSafetyTargets: () => ({ mutateAsync: h.targets, isPending: false }),
}));
import SafetyLists from './SafetyLists';

beforeEach(() => {
  vi.clearAllMocks(); h.workedMinutes = 1200; h.allow = true; h.readError = false; h.label = 'Fitness'; h.org = 'org-a';
  h.update.mockImplementation(async ({ expected, patch }) => {
    if ('label' in patch) await h.rename({ id: expected.id, label: patch.label });
    else await h.archive({ id: expected.id, archived: Boolean(patch.archived_at) });
    return { ...expected, ...patch };
  });
  h.add.mockResolvedValue(undefined); h.rename.mockResolvedValue(undefined); h.archive.mockResolvedValue(undefined); h.targets.mockResolvedValue(undefined);
});
afterEach(() => resetActiveLocale());
function mount() { return render(<SettingsSaveProvider><SafetyLists /><SettingsSaveAction /></SettingsSaveProvider>); }

it('holds list and target changes until shared save', async () => {
  mount(); const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: 'Archive Fitness' }));
  await user.clear(screen.getByLabelText('Worked hours'));
  await user.type(screen.getByLabelText('Worked hours'), '12.5');
  expect(h.archive).not.toHaveBeenCalled(); expect(h.targets).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(h.targets).toHaveBeenCalledWith({ workedMinutes: 750 }));
  expect(h.archive).toHaveBeenCalledWith({ id: 'one', archived: true });
});

it('retains failed list rows and retries only failed writes', async () => {
  h.archive.mockRejectedValueOnce(new Error('Archive failed'));
  h.rename.mockImplementation(async () => { h.label = 'Medical'; });
  mount(); const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: 'Rename Fitness' }));
  const input = screen.getByLabelText('Name for Fitness');
  await user.clear(input); await user.type(input, 'Medical');
  await user.click(within(input.closest('form')!).getByRole('button', { name: 'Save' }));
  await user.click(screen.getByRole('button', { name: 'Archive Medical' }));
  await user.click(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByText('Archive failed')).toBeInTheDocument();
  expect(screen.getByText(/Medical · Archived/)).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(h.archive).toHaveBeenCalledTimes(2));
  expect(h.rename).toHaveBeenCalledTimes(1);
});

it('holds failed targets for retry while leaving successful lists saved', async () => {
  h.targets.mockRejectedValueOnce(new Error('Targets failed'));
  mount(); const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: 'Restore Old' }));
  await user.clear(screen.getByLabelText('Worked hours')); await user.type(screen.getByLabelText('Worked hours'), '10');
  await user.click(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByText('Targets failed')).toBeInTheDocument();
  expect(screen.getByLabelText('Worked hours')).toHaveValue('10');
  await user.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(h.targets).toHaveBeenCalledTimes(2));
  expect(h.archive).toHaveBeenCalledTimes(1);
});

it('resets staged list operations and target changes without writing', async () => {
  mount(); const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: 'Restore Old' }));
  await user.clear(screen.getByLabelText('Worked hours')); await user.type(screen.getByLabelText('Worked hours'), '10');
  await user.click(screen.getByRole('button', { name: 'Reset' }));
  expect(screen.getByText(/Old · Archived/)).toBeInTheDocument();
  expect(screen.getByLabelText('Worked hours')).toHaveValue('20');
  expect(h.archive).not.toHaveBeenCalled(); expect(h.targets).not.toHaveBeenCalled();
});

it.each([['id-ID', '12,5'], ['en-US', '12.5']])('%s: worked hours typed "%s" are saved as 750 minutes', async (numberLocale, typed) => {
  setActiveLocale({ locale: numberLocale.slice(0, 2), numberLocale, timezone: 'Asia/Jakarta' });
  mount(); const user = userEvent.setup();
  await user.clear(screen.getByLabelText('Worked hours'));
  await user.type(screen.getByLabelText('Worked hours'), typed);
  await user.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(h.targets).toHaveBeenCalledWith({ workedMinutes: 750 }));
});

it.each([['id-ID', '12.5'], ['en-US', '12,5']])('%s: worked hours typed in the other convention ("%s") are refused at the field', async (numberLocale, typed) => {
  setActiveLocale({ locale: numberLocale.slice(0, 2), numberLocale, timezone: 'Asia/Jakarta' });
  mount(); const user = userEvent.setup();
  await user.clear(screen.getByLabelText('Worked hours'));
  await user.type(screen.getByLabelText('Worked hours'), typed);
  expect(screen.getByLabelText('Worked hours')).toHaveAttribute('aria-invalid', 'true');
  expect(h.targets).not.toHaveBeenCalled();
});

it.each([['id-ID', '12,5'], ['en-US', '12.5']])('%s: a stored 750 minutes is shown as "%s" hours', async (numberLocale, shown) => {
  setActiveLocale({ locale: numberLocale.slice(0, 2), numberLocale, timezone: 'Asia/Jakarta' });
  h.workedMinutes = 750;
  mount();
  expect(screen.getByLabelText('Worked hours')).toHaveValue(shown);
});

it('blocks saving invalid targets and explains the invalid field', async () => {
  mount(); const user = userEvent.setup();
  await user.type(screen.getByLabelText('Near misses'), '1.5');
  expect(screen.getByLabelText('Near misses')).toHaveAttribute('aria-invalid', 'true');
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  expect(h.targets).not.toHaveBeenCalled();
});

it('marks staged safety list input and target fields until Reset without writing', async () => {
  mount(); const user = userEvent.setup();
  const list = screen.getByTestId('safety-list-check_type');
  await user.type(within(list).getByLabelText('New fitness check types entry'), 'Draft');
  expect(within(list).getByText('Changed')).toBeVisible();
  const worked = screen.getByLabelText('Worked hours');
  await user.clear(worked); await user.type(worked, '10');
  expect(screen.getAllByText('Changed')).toHaveLength(2);
  expect(h.add).not.toHaveBeenCalled();
  expect(h.targets).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: 'Reset' }));
  expect(screen.queryByText('Changed')).not.toBeInTheDocument();
  expect(worked).toHaveValue('20');
});

it('holds pending rows and targets when a read fails', async () => {
  const view = mount(); const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: 'Archive Fitness' }));
  await user.clear(screen.getByLabelText('Worked hours')); await user.type(screen.getByLabelText('Worked hours'), '10');
  h.readError = true;
  view.rerender(<SettingsSaveProvider><SafetyLists /><SettingsSaveAction /></SettingsSaveProvider>);
  expect(screen.getByText(/Fitness · Archived/)).toBeInTheDocument();
  expect(screen.getByLabelText('Worked hours')).toHaveValue('10');
  expect(screen.getByText('Safety targets could not be loaded.')).toBeInTheDocument();
});

it('guards navigation with an unsaved list change', async () => {
  const { MemoryRouter, Link } = await import('react-router');
  render(<MemoryRouter initialEntries={['/administration/projects']}><SettingsSaveProvider administration><Link to="/elsewhere">Leave</Link><SafetyLists /><SettingsSaveAction /></SettingsSaveProvider></MemoryRouter>);
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: 'Archive Fitness' }));
  await user.click(screen.getByRole('link', { name: 'Leave' }));
  expect(screen.getByRole('alertdialog')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Stay on this page' }));
  expect(screen.getByText(/Fitness · Archived/)).toBeInTheDocument();
  expect(h.archive).not.toHaveBeenCalled();
});

it('preserves standalone immediate writes and access gating', async () => {
  const view = render(<SafetyLists />); const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: 'Archive Fitness' }));
  expect(h.archive).toHaveBeenCalledWith({ id: 'one', archived: true });
  view.unmount(); h.allow = false;
  render(<SafetyLists />);
  expect(screen.queryByText('Safety records')).not.toBeInTheDocument();
});

it('saves pending input and retains a failed addition for editing', async () => {
  h.add.mockRejectedValueOnce(new Error('Add failed'));
  mount(); const user = userEvent.setup();
  const list = screen.getByTestId('safety-list-check_type');
  await user.type(within(list).getByLabelText('New fitness check types entry'), 'Test');
  await user.click(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByText('Add failed')).toBeInTheDocument();
  await user.click(within(list).getByRole('button', { name: 'Rename Test' }));
  const input = within(list).getByLabelText('Name for Test');
  await user.clear(input); await user.type(input, 'New check');
  await user.click(screen.getAllByRole('button', { name: 'Save' }).at(-1)!);
  await waitFor(() => expect(h.add).toHaveBeenLastCalledWith({ kind: 'check_type', label: 'New check' }));
  expect(h.add).toHaveBeenCalledTimes(2);
});

it('does not submit targets directly from their form in shared mode', async () => {
  mount(); const user = userEvent.setup();
  const input = screen.getByLabelText('Worked hours');
  await user.clear(input); await user.type(input, '10');
  fireEvent.submit(input.closest('form')!);
  expect(h.targets).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(h.targets).toHaveBeenCalledWith({ workedMinutes: 600 }));
});

it('does not carry cached lists or target drafts across an organisation change', async () => {
  const view = mount(); const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: 'Archive Fitness' }));
  await user.clear(screen.getByLabelText('Worked hours')); await user.type(screen.getByLabelText('Worked hours'), '10');
  h.org = 'org-b'; h.readError = true;
  view.rerender(<SettingsSaveProvider><SafetyLists /><SettingsSaveAction /></SettingsSaveProvider>);
  expect(screen.queryByText(/Fitness · Archived/)).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Worked hours')).not.toBeInTheDocument();
  expect(h.archive).not.toHaveBeenCalled(); expect(h.targets).not.toHaveBeenCalled();
});

it('blocks stale target writes and merges edits with refreshed untouched targets', async () => {
  const view = mount();
  const user = userEvent.setup();
  await user.type(screen.getByLabelText('Near misses'), '3');
  h.readError = true;
  view.rerender(<SettingsSaveProvider><SafetyLists /><SettingsSaveAction /></SettingsSaveProvider>);
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  expect(screen.getByLabelText('Near misses')).toHaveValue('3');
  expect(h.targets).not.toHaveBeenCalled();

  h.workedMinutes = 1800;
  h.readError = false;
  view.rerender(<SettingsSaveProvider><SafetyLists /><SettingsSaveAction /></SettingsSaveProvider>);
  expect(screen.getByLabelText('Worked hours')).toHaveValue('30');
  await user.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(h.targets).toHaveBeenCalledWith({ workedMinutes: 1800, nearMisses: 3 }));
});

it('blocks a draft when the underlying list changes or a read fails', async () => {
  const view = mount(); const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: 'Archive Fitness' }));
  h.label = 'Updated';
  view.rerender(<SettingsSaveProvider><SafetyLists /><SettingsSaveAction /></SettingsSaveProvider>);
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  expect(h.archive).not.toHaveBeenCalled();
  h.label = 'Fitness'; h.readError = true;
  view.rerender(<SettingsSaveProvider><SafetyLists /><SettingsSaveAction /></SettingsSaveProvider>);
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
});

it('keeps a safety list draft blocked on permission loss until reset', async () => {
  const view = mount(); const user = userEvent.setup();
  await user.type(screen.getByLabelText('New fitness check types entry'), 'Draft');
  h.allow = false;
  view.rerender(<SettingsSaveProvider><SafetyLists /><SettingsSaveAction /></SettingsSaveProvider>);
  expect(screen.getByLabelText('New fitness check types entry')).toHaveValue('Draft');
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  await user.click(screen.getByRole('button', { name: 'Reset' }));
  expect(screen.queryByText('Safety records')).not.toBeInTheDocument();
  expect(h.add).not.toHaveBeenCalled();
});

it('blocks a retry after a successful rename is remotely reversed', async () => {
  h.rename.mockImplementation(async () => { h.label = 'Medical'; });
  h.archive.mockRejectedValueOnce(new Error('Archive failed'));
  const view = mount(); const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: 'Rename Fitness' }));
  const input = screen.getByLabelText('Name for Fitness');
  await user.clear(input); await user.type(input, 'Medical{Enter}');
  await user.click(screen.getByRole('button', { name: 'Archive Medical' }));
  await user.click(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByText('Archive failed')).toBeInTheDocument();
  h.label = 'Fitness';
  view.rerender(<SettingsSaveProvider><SafetyLists /><SettingsSaveAction /></SettingsSaveProvider>);
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  expect(h.archive).toHaveBeenCalledTimes(1);
  expect(screen.getByText(/Fitness · Archived/)).toBeInTheDocument();
});

it('retires a padded safety name saved directly from the open field', async () => {
  h.rename.mockImplementation(async () => { h.label = 'Medical'; });
  const view = mount();
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: 'Rename Fitness' }));
  const input = screen.getByLabelText('Name for Fitness');
  await user.clear(input);
  await user.type(input, '  Medical  ');
  const sectionSave = screen.getAllByRole('button', { name: 'Save' }).find(button => !button.closest('form'));
  await user.click(sectionSave!);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Reset' })).toBeDisabled());
  h.label = 'Latest medical';
  view.rerender(<SettingsSaveProvider><SafetyLists /><SettingsSaveAction /></SettingsSaveProvider>);
  expect(screen.getByText('Latest medical')).toBeVisible();
});
