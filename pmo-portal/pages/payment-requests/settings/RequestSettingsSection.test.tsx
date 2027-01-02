import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { AdminReadOnlyScope } from '@/src/components/admin/AdminReadOnlyScope';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { orgSwitchKey } from '@/src/lib/routeQueries/useOrgSwitch';
import type { PaymentRequestSettings } from '@/src/lib/paymentRequests/contract';

const session = vi.hoisted(() => ({ admin: true, entry: null as null | { dirty: boolean; invalid?: boolean; save: () => Promise<void> } }));
const api = vi.hoisted(() => ({ readSettings: vi.fn(), saveSettings: vi.fn(), archiveRequiredDocument: vi.fn(), saveRequiredDocument: vi.fn() }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { paymentRequests: api } }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'me', org_id: 'o' } }) }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => session.admin }));
vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrency: () => 'USD' }));
vi.mock('@/src/components/admin/settingsSaveContext', () => ({ useSettingsSaveEntry: (entry: typeof session.entry) => { session.entry = entry; } }));

import { RequestSettingsSection } from './RequestSettingsSection';

const settings = (over: Partial<PaymentRequestSettings> = {}): PaymentRequestSettings => ({
  enabled: false, ready: true, erp_owned: false, erp_ready: true, number_prefix: 'PR-', number_width: 4, next_number: 148, number_used: 147, skip_project_approval: false, documents_check_on: true, tax_check_on: true, fast_track_enabled: false,
  required_documents: [{ id: 'd1', kind: 'goods', name: 'Tax invoice', min_amount: 5000, note: '', tax_document: true, sort: 1 }], ...over,
} as PaymentRequestSettings);
const show = (qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })) => render(<QueryClientProvider client={qc}><MemoryRouter><ToastProvider><AdminReadOnlyScope readOnly={!session.admin} renderNotice={false}><RequestSettingsSection /></AdminReadOnlyScope></ToastProvider></MemoryRouter></QueryClientProvider>);
const refusal = (code: string) => Object.assign(new Error(`${code}: refused`), { code: 'P0001', details: '{}' });

beforeEach(() => { vi.resetAllMocks(); session.admin = true; session.entry = null; api.readSettings.mockResolvedValue(settings()); });

describe('the payment request settings', () => {
  it('reads once and saves only the changed value', async () => {
    api.saveSettings.mockResolvedValue({});
    show();
    fireEvent.click(await screen.findByRole('switch', { name: 'Payment requests' }));
    await waitFor(() => expect(session.entry?.dirty).toBe(true));
    await session.entry!.save();
    expect(api.saveSettings.mock.calls[0][0]).toEqual({ enabled: true });
    expect(screen.getByText('Tax document')).toBeInTheDocument();
  });

  it('a saved switch makes the menu read it again', async () => {
    api.saveSettings.mockResolvedValue({});
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    qc.setQueryData(orgSwitchKey('o', 'paymentRequests'), false);
    show(qc);
    fireEvent.click(await screen.findByRole('switch', { name: 'Payment requests' }));
    await waitFor(() => expect(session.entry?.dirty).toBe(true));
    await session.entry!.save();
    expect(qc.getQueryState(orgSwitchKey('o', 'paymentRequests'))?.isInvalidated).toBe(true);
  });

  it('a first number in use names the lowest allowed number and cannot be saved', async () => {
    show();
    fireEvent.change(await screen.findByLabelText('First number'), { target: { value: '100' } });
    expect(await screen.findByText(/cannot be below 148/)).toHaveAttribute('role', 'alert');
    expect(session.entry?.invalid).toBe(true);
  });

  it('a refused switch gives its reason under the switch', async () => {
    api.saveSettings.mockRejectedValue(refusal('PR_NOT_READY'));
    show();
    fireEvent.click(await screen.findByRole('switch', { name: 'Payment requests' }));
    await waitFor(() => expect(session.entry?.dirty).toBe(true));
    await expect(session.entry!.save()).rejects.toThrow();
    expect(await screen.findByText('Cannot be turned on yet')).toBeInTheDocument();
  });

  it('an ERP that owns the bills makes the switch inactive', async () => {
    api.readSettings.mockResolvedValue(settings({ erp_owned: true, erp_ready: false }));
    show();
    expect(await screen.findByRole('switch', { name: 'Payment requests' })).toBeDisabled();
    expect(screen.getByText('Not available for your ERP')).toBeInTheDocument();
  });

  it('archives a document after a confirmation', async () => {
    api.archiveRequiredDocument.mockResolvedValue({});
    show();
    await userEvent.click(await screen.findByRole('button', { name: /^Row actions/ }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Archive' }));
    expect(api.archiveRequiredDocument).not.toHaveBeenCalled();
    await userEvent.click(await screen.findByRole('button', { name: 'Archive' }));
    await waitFor(() => expect(api.archiveRequiredDocument.mock.calls[0][0]).toBe('d1'));
  });

  it('a refused document keeps the form open with the reason in focus', async () => {
    api.saveRequiredDocument.mockRejectedValue(refusal('PR_BAD_VALUE'));
    show();
    await userEvent.click(await screen.findByRole('button', { name: /^Row actions/ }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Edit' }));
    const form = within(await screen.findByRole('dialog'));
    await userEvent.type(form.getByLabelText(/^Document name/), ' 2');
    await userEvent.click(form.getByRole('button', { name: 'Save' }));
    const reason = await form.findByTestId('entity-modal-save-error');
    await waitFor(() => expect(reason).toHaveFocus());
    expect(form.getByLabelText(/^Document name/)).toHaveValue('Tax invoice 2');
  });

  it('every field is inactive for a person who is not an Admin', async () => {
    session.admin = false;
    show();
    expect(await screen.findByRole('switch', { name: 'Payment requests' })).toBeDisabled();
    for (const label of ['Prefix', 'Digits', 'First number']) expect(screen.getByLabelText(label)).toBeDisabled();
    expect(screen.queryByText('Add a required document')).toBeNull();
  });

  it('a refused read says that the settings belong to the Admin, and a lost read can be tried again', async () => {
    session.admin = false;
    api.readSettings.mockRejectedValue(Object.assign(new Error('not authorized'), { code: '42501' }));
    const first = show();
    expect(await screen.findByText('Only an Admin can change this.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /retry|try again/i })).toBeNull();
    first.unmount();
    api.readSettings.mockRejectedValue(new Error('down'));
    show();
    expect(await screen.findByRole('button', { name: /retry|try again/i })).toBeInTheDocument();
  });
});
