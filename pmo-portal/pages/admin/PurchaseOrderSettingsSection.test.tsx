import { MemoryRouter } from "react-router";
import { SettingsSaveProvider, SettingsSaveAction } from "@/src/components/admin/SettingsSave";
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/src/components/blocks/Toast';

const h = vi.hoisted(() => ({
  canManage: true,
  getSettings: vi.fn(),
  setSettings: vi.fn(),
}));

vi.mock('@/src/lib/repositories', () => ({
  repositories: {
    procurement: {
      purchaseOrderSettings: h.getSettings,
      setPurchaseOrderSettings: h.setSettings,
    },
  },
}));

vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'usr-1', org_id: 'org-test' } }),
}));

vi.mock('@/src/auth/usePermission', () => ({
  usePermission: () => (action: string, entity: string) =>
    h.canManage && action === 'manage' && entity === 'orgAccounting',
}));

vi.unmock('@/src/hooks/usePurchaseOrderSettings'); // test/setup.ts stubs it for the procurement page suites

import PurchaseOrderSettingsSection from './PurchaseOrderSettingsSection';

const DEFAULT_SETTINGS = {
  enabled: true,
  signatureBlocks: ['Prepared by', 'Approved by', 'Accepted by'],
  authorisedCollectors: ['Budi Santoso', 'Siti Rahma'],
};

function renderComponent() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <PurchaseOrderSettingsSection />
      </ToastProvider>
    </QueryClientProvider>,
  );
}

describe('PurchaseOrderSettingsSection (#2688)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.canManage = true;
    h.getSettings.mockResolvedValue(DEFAULT_SETTINGS);
    h.setSettings.mockResolvedValue({
      enabled: true,
      signature_blocks: DEFAULT_SETTINGS.signatureBlocks,
      authorised_collectors: DEFAULT_SETTINGS.authorisedCollectors,
    });
  });

  it('renders existing settings, signature blocks and collectors, with no print switch (on for everyone, #2746)', async () => {
    renderComponent();

    expect(await screen.findByText('Prepared by')).toBeInTheDocument();
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    expect(screen.getByText('Prepared by')).toBeInTheDocument();
    expect(screen.getByText('Approved by')).toBeInTheDocument();
    expect(screen.getByText('Accepted by')).toBeInTheDocument();

    expect(screen.getByText('Budi Santoso')).toBeInTheDocument();
    expect(screen.getByText('Siti Rahma')).toBeInTheDocument();
  });

  it('renders read-only state for non-admin users', async () => {
    h.canManage = false;
    renderComponent();

    expect(await screen.findByText('Prepared by')).toBeInTheDocument();
    expect(screen.getByText('Only an Admin can change this.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /save changes/i })).not.toBeInTheDocument();
  });

  it('allows Admin to add and remove authorised collectors', async () => {
    const user = userEvent.setup();
    renderComponent();

    // Add a new collector
    const input = await screen.findByLabelText(/new authorised collector/i);
    await user.type(input, 'Ahmad Fauzi');
    const addButton = screen.getByRole('button', { name: /add collector/i });
    await user.click(addButton);

    expect(screen.getByText('Ahmad Fauzi')).toBeInTheDocument();

    // Remove first collector ('Budi Santoso')
    const removeBtn = screen.getByRole('button', { name: /remove collector.*budi santoso/i });
    await user.click(removeBtn);
    expect(screen.queryByText('Budi Santoso')).not.toBeInTheDocument();

    // Save
    const saveButton = screen.getByRole('button', { name: /save changes/i });
    await user.click(saveButton);

    expect(h.setSettings).toHaveBeenCalledWith(
      true,
      DEFAULT_SETTINGS.signatureBlocks,
      ['Siti Rahma', 'Ahmad Fauzi'],
    );
  });

  it('allows Admin to add and remove signature blocks', async () => {
    const user = userEvent.setup();
    renderComponent();

    // Add a new block
    const input = await screen.findByLabelText(/new signature block/i);
    await user.type(input, 'Received by');
    const addButton = screen.getByRole('button', { name: /add block/i });
    await user.click(addButton);

    expect(screen.getByText('Received by')).toBeInTheDocument();

    // Remove 'Prepared by'
    const removeBtn = screen.getByRole('button', { name: /remove signature block.*prepared by/i });
    await user.click(removeBtn);
    expect(screen.queryByText('Prepared by')).not.toBeInTheDocument();

    // Save
    const saveButton = screen.getByRole('button', { name: /save changes/i });
    await user.click(saveButton);

    expect(h.setSettings).toHaveBeenCalledWith(
      true,
      ['Approved by', 'Accepted by', 'Received by'],
      DEFAULT_SETTINGS.authorisedCollectors,
    );
  });

  it('displays error message when saving fails', async () => {
    h.setSettings.mockRejectedValue(new Error('Admin authority required'));
    const user = userEvent.setup();
    renderComponent();

    await user.type(await screen.findByLabelText(/new authorised collector/i), 'Ahmad Fauzi');
    await user.click(screen.getByRole('button', { name: /add collector/i }));

    const saveButton = screen.getByRole('button', { name: /save changes/i });
    await user.click(saveButton);

    await waitFor(() => {
      expect(screen.getByText(/admin authority required/i)).toBeInTheDocument();
    });
  });
});

it('preserves disabled printing when an Admin saves a signature block', async () => {
  h.getSettings.mockResolvedValue({ ...DEFAULT_SETTINGS, enabled: false });
  renderComponent();
  await userEvent.type(await screen.findByLabelText(/new signature block/i), 'Checked by');
  await userEvent.click(screen.getByRole('button', { name: /add block/i }));
  await userEvent.click(screen.getByRole('button', { name: /save changes/i }));
  expect(h.setSettings).toHaveBeenCalledWith(false, expect.any(Array), expect.any(Array));
});

it('protects unfinished and stale print edits and retries the shared save with printing off', async () => {
  h.canManage = true;
  h.getSettings.mockResolvedValue({ ...DEFAULT_SETTINGS, enabled: false });
  h.setSettings.mockReset().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined);
  const client = new QueryClient();
  render(<MemoryRouter><QueryClientProvider client={client}><ToastProvider><SettingsSaveProvider administration>
    <PurchaseOrderSettingsSection /><SettingsSaveAction />
  </SettingsSaveProvider></ToastProvider></QueryClientProvider></MemoryRouter>);
  const input = await screen.findByLabelText(/new signature block/i);
  expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull();
  await userEvent.type(input, 'Checked');
  expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  await userEvent.type(input, '{Enter}');
  expect(h.setSettings).not.toHaveBeenCalled();
  client.setQueryData(['purchase-order-settings', 'org-test'], { ...DEFAULT_SETTINGS, enabled: false, authorisedCollectors: ['New'] });
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled());
  await userEvent.click(screen.getByRole('button', { name: 'Reset' }));
  expect(await screen.findByText('New')).toBeVisible();
  await userEvent.type(input, 'Checked{Enter}');
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(h.setSettings).toHaveBeenCalledWith(false, [...DEFAULT_SETTINGS.signatureBlocks, 'Checked'], ['New']));
  expect(screen.getByText('Checked')).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(h.setSettings).toHaveBeenCalledTimes(2));
});

it('blocks standalone printing changes after a conflicting refresh and offers reset', async () => {
  h.canManage = true;
  h.getSettings.mockResolvedValue(DEFAULT_SETTINGS);
  h.setSettings.mockClear();
  const client = new QueryClient();
  render(<QueryClientProvider client={client}><ToastProvider><PurchaseOrderSettingsSection /></ToastProvider></QueryClientProvider>);
  await userEvent.type(await screen.findByLabelText(/new signature block/i), 'Checked{Enter}');
  client.setQueryData(['purchase-order-settings', 'org-test'], { ...DEFAULT_SETTINGS, authorisedCollectors: ['Latest'] });
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled());
  expect(screen.getByText('Checked')).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: 'Reset' }));
  expect(await screen.findByText('Latest')).toBeVisible();
  expect(screen.queryByText('Checked')).toBeNull();
  expect(h.setSettings).not.toHaveBeenCalled();
});

it('shows saved print lists and holds drafts when permission is lost', async () => {
  h.canManage = true; h.getSettings.mockResolvedValue(DEFAULT_SETTINGS);
  const client = new QueryClient();
  const tree = () => <MemoryRouter><QueryClientProvider client={client}><ToastProvider><SettingsSaveProvider administration>
    <PurchaseOrderSettingsSection /><SettingsSaveAction />
  </SettingsSaveProvider></ToastProvider></QueryClientProvider></MemoryRouter>;
  const view = render(tree());
  await userEvent.type(await screen.findByLabelText(/new signature block/i), 'Draft block{Enter}');
  h.canManage = false; view.rerender(tree());
  expect(screen.getByText(/unsaved changes are held/i)).toBeVisible();
  expect(screen.queryByText('Draft block')).not.toBeInTheDocument();
  expect(screen.getByText('Prepared by')).toBeVisible();
});

it('marks a typed collector and staged list changes until Reset without writing', async () => {
  h.canManage = true; h.getSettings.mockResolvedValue(DEFAULT_SETTINGS); h.setSettings.mockReset();
  const client = new QueryClient();
  render(<MemoryRouter><QueryClientProvider client={client}><ToastProvider><SettingsSaveProvider administration>
    <PurchaseOrderSettingsSection /><SettingsSaveAction />
  </SettingsSaveProvider></ToastProvider></QueryClientProvider></MemoryRouter>);
  const input = await screen.findByLabelText(/new authorised collector/i);
  await userEvent.type(input, 'Dewi');
  expect(screen.getByText('Changed')).toBeVisible();
  await userEvent.type(input, '{Enter}');
  await userEvent.click(within(screen.getAllByRole('list')[0]).getByRole('button', { name: /remove collector: Budi Santoso/i }));
  expect(screen.getAllByText('Changed').length).toBeGreaterThan(0);
  expect(h.setSettings).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('button', { name: 'Reset' }));
  expect(screen.queryByText('Changed')).not.toBeInTheDocument();
  expect(h.setSettings).not.toHaveBeenCalled();
});
