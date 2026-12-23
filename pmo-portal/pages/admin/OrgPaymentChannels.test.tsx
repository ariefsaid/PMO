import { MemoryRouter } from "react-router";
import { SettingsSaveProvider, SettingsSaveAction } from "@/src/components/admin/SettingsSave";
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  enabled: vi.fn(), list: vi.fn(), setEnabled: vi.fn(), save: vi.fn(), archive: vi.fn(), canManage: true,
}));
vi.mock('@/src/lib/repositories/paymentChannels', () => ({ paymentChannelRepository: h }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => h.canManage }));
vi.mock('@/src/auth/AuthContext', async () => {
  const { createContext } = await import('react');
  return { AuthContext: createContext({ currentUser: { org_id: 'o' } }) };
});

import OrgPaymentChannels from './OrgPaymentChannels';

const CHANNELS = [{ id: 'c1', name: 'Bank transfer', archived: false }, { id: 'c2', name: 'Cash', archived: true }];
const renderIt = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><OrgPaymentChannels /></QueryClientProvider>,
);

describe('OrgPaymentChannels (#2698)', () => {
  beforeEach(() => {
    vi.clearAllMocks(); h.canManage = true;
    h.enabled.mockResolvedValue(true); h.list.mockResolvedValue(CHANNELS);
    h.setEnabled.mockResolvedValue(undefined); h.save.mockResolvedValue(undefined); h.archive.mockResolvedValue(undefined);
  });

  it('AC-PCH-011 no switch is offered: payment channels are on for everyone (#2746)', async () => {
    renderIt();
    expect(await screen.findByText('Bank transfer')).toBeInTheDocument();
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
  });

  it('AC-PCH-011 while the feature reads off (the module is off, or an Admin set it off) no list shows', async () => {
    h.enabled.mockResolvedValue(false);
    renderIt();
    await waitFor(() => expect(h.enabled).toHaveBeenCalled());
    expect(screen.queryByRole('list', { name: 'Channels' })).not.toBeInTheDocument();
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
  });

  it('#3243 the list read starts beside the on/off read, not after it (cold open pays one round trip, not two)', async () => {
    h.enabled.mockReturnValue(new Promise(() => {}));
    renderIt();
    await waitFor(() => expect(h.list).toHaveBeenCalled());
    expect(screen.queryByRole('list', { name: 'Channels' })).not.toBeInTheDocument();
  });

  it('AC-PCH-011 on: lists the channels, adds, renames and archives one, restores another', async () => {
    renderIt();
    expect(await screen.findByText('Bank transfer')).toBeInTheDocument();
    expect(screen.getByText('Archived')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Channel name'), 'Wire');
    await userEvent.click(screen.getByRole('button', { name: 'Add channel' }));
    expect(h.save).toHaveBeenCalledWith(null, 'Wire');
    await userEvent.click(screen.getByRole('button', { name: 'Rename Bank transfer' }));
    const box = screen.getAllByLabelText('Channel name')[0];
    await userEvent.clear(box); await userEvent.type(box, 'Transfer');
    await userEvent.click(screen.getByRole('button', { name: 'Save name' }));
    expect(h.save).toHaveBeenCalledWith('c1', 'Transfer');
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Save name' })).not.toBeInTheDocument());
    await userEvent.click(screen.getByRole('button', { name: 'Restore Cash' }));
    expect(h.archive).toHaveBeenCalledWith('c2', false);
    await userEvent.click(screen.getByRole('button', { name: 'Archive Bank transfer' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Archive channel' }));
    expect(h.archive).toHaveBeenCalledWith('c1', true);
  });

  it('AC-PCH-011 a non-Admin sees the state but no control', async () => {
    h.canManage = false;
    renderIt();
    expect(await screen.findByText('Bank transfer')).toBeInTheDocument();
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add channel' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Archive / })).not.toBeInTheDocument();
    expect(screen.getByText('Only an Admin can change this.')).toBeInTheDocument();
  });
});

it('stages channel changes and retries only the failed restoration', async () => {
  vi.clearAllMocks();
  h.canManage = true;
  h.enabled.mockResolvedValue(true);
  h.list.mockResolvedValue(CHANNELS);
  h.archive.mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined);
  h.save.mockResolvedValue(undefined);
  render(<MemoryRouter><QueryClientProvider client={new QueryClient()}>
    <SettingsSaveProvider administration><OrgPaymentChannels /><SettingsSaveAction /></SettingsSaveProvider>
  </QueryClientProvider></MemoryRouter>);
  await userEvent.type(await screen.findByLabelText('Channel name'), 'Wire{Enter}');
  expect(screen.getByText('Changed')).toBeVisible();
  expect(h.save).not.toHaveBeenCalled();
  expect(screen.getByText('Wire')).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: 'Rename Bank transfer' }));
  const box = screen.getAllByLabelText('Channel name')[0];
  await userEvent.clear(box);
  await userEvent.type(box, 'Bank{Enter}');
  await userEvent.click(screen.getByRole('button', { name: 'Restore Cash' }));
  expect(h.archive).not.toHaveBeenCalled();
  expect(h.save).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(h.archive).toHaveBeenCalledWith('c2', false));
  expect(h.save).toHaveBeenCalledWith(null, 'Wire');
  expect(h.save).toHaveBeenCalledWith('c1', 'Bank');
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled());
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(h.archive).toHaveBeenCalledTimes(2));
  expect(h.save).toHaveBeenCalledTimes(2);
});

it('blocks a rename if the channel changed during editing', async () => {
  vi.clearAllMocks();
  h.canManage = true;
  h.enabled.mockResolvedValue(true);
  h.list.mockResolvedValue(CHANNELS);
  const client = new QueryClient();
  render(<MemoryRouter><QueryClientProvider client={client}>
    <SettingsSaveProvider administration><OrgPaymentChannels /><SettingsSaveAction /></SettingsSaveProvider>
  </QueryClientProvider></MemoryRouter>);
  await userEvent.click(await screen.findByRole('button', { name: 'Rename Bank transfer' }));
  const box = screen.getAllByLabelText('Channel name')[0];
  await userEvent.type(box, ' account');
  client.setQueryData(['payment-channels', 'list', 'o'], [{ ...CHANNELS[0], name: 'Other' }, CHANNELS[1]]);
  await userEvent.click(screen.getByRole('button', { name: 'Apply name' }));
  expect(await screen.findByText(/This row changed/)).toBeVisible();
  expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
  expect(screen.getByText('Other')).toBeVisible();
  expect(h.save).not.toHaveBeenCalled();
});

it('trims staged names before displaying and saving them', async () => {
  h.canManage = true;
  h.enabled.mockResolvedValue(true); h.list.mockResolvedValue(CHANNELS); h.save.mockClear();
  render(<MemoryRouter><QueryClientProvider client={new QueryClient()}><SettingsSaveProvider administration>
    <OrgPaymentChannels /><SettingsSaveAction />
  </SettingsSaveProvider></QueryClientProvider></MemoryRouter>);
  await userEvent.type(await screen.findByLabelText('Channel name'), '  Wire  {Enter}');
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(h.save).toHaveBeenCalledWith(null, 'Wire'));
});

it('stops remaining writes when permission is lost during a save', async () => {
  h.canManage = true; h.enabled.mockResolvedValue(true); h.list.mockResolvedValue(CHANNELS);
  let finish!: () => void;
  h.save.mockReset().mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve; }));
  const client = new QueryClient();
  const tree = () => <MemoryRouter><QueryClientProvider client={client}><SettingsSaveProvider administration>
    <OrgPaymentChannels /><SettingsSaveAction />
  </SettingsSaveProvider></QueryClientProvider></MemoryRouter>;
  const view = render(tree());
  const input = await screen.findByLabelText('Channel name');
  await userEvent.type(input, 'First{Enter}Second{Enter}');
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(h.save).toHaveBeenCalledTimes(1));
  h.canManage = false; view.rerender(tree());
  finish();
  await waitFor(() => expect(screen.getByRole('button', { name: 'Reset' })).toBeEnabled());
  expect(h.save).toHaveBeenCalledTimes(1);
  expect(screen.getByText(/unsaved changes are held/i)).toBeVisible();
});

it('holds a rename when the preceding add refreshes a changed channel', async () => {
  vi.clearAllMocks(); h.canManage = true; h.enabled.mockResolvedValue(true);
  h.list.mockResolvedValueOnce(CHANNELS).mockResolvedValue([{ ...CHANNELS[0], name: 'Remote name' }, CHANNELS[1]]);
  h.save.mockResolvedValue(undefined);
  render(<MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><SettingsSaveProvider administration>
    <OrgPaymentChannels /><SettingsSaveAction />
  </SettingsSaveProvider></QueryClientProvider></MemoryRouter>);
  await userEvent.type(await screen.findByLabelText('Channel name'), 'Wire{Enter}');
  await userEvent.click(screen.getByRole('button', { name: 'Rename Bank transfer' }));
  await userEvent.type(screen.getAllByLabelText('Channel name')[0], ' account');
  await userEvent.click(screen.getByRole('button', { name: 'Apply name' }));
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  expect(await screen.findByText(/This row changed/)).toBeVisible();
  expect(h.save).toHaveBeenCalledTimes(1);
  expect(h.save).toHaveBeenCalledWith(null, 'Wire');
  expect(screen.getByRole('button', { name: 'Undo' })).toBeEnabled();
  expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
});

it('keeps the draft and disables section Save until a background read settles', async () => {
  vi.clearAllMocks(); h.canManage = true; h.enabled.mockResolvedValue(true);
  const rows = CHANNELS;
  h.list.mockResolvedValue(rows);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  h.save.mockResolvedValue(undefined);
  render(<MemoryRouter><QueryClientProvider client={client}><SettingsSaveProvider administration>
    <OrgPaymentChannels /><SettingsSaveAction />
  </SettingsSaveProvider></QueryClientProvider></MemoryRouter>);
  await userEvent.type(await screen.findByLabelText('Channel name'), 'New{Enter}');
  const save = screen.getByRole('button', { name: 'Save changes' });
  expect(save).toBeEnabled();
  let finish!: () => void;
  h.list.mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve(rows); }));
  // Only the list is delayed. Invalidating every query also awaits the unrelated
  // purchasing module switch, including its retries, before this test can finish.
  let refresh!: Promise<void>;
  act(() => {
    refresh = client.invalidateQueries({ queryKey: ['payment-channels', 'list', 'o'], exact: true });
  });
  try {
    await waitFor(() => expect(save).toBeDisabled());
    expect(screen.getByRole('button', { name: 'Undo' })).toBeEnabled();
    expect(h.save).not.toHaveBeenCalled();
  } finally {
    await act(async () => { finish(); await refresh; });
  }
  await waitFor(() => expect(save).toBeEnabled());
  await userEvent.click(save);
  await waitFor(() => expect(h.save).toHaveBeenCalledExactlyOnceWith(null, 'New'));
});
