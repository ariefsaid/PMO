import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, MemoryRouter } from 'react-router';
import { SettingsSaveAction, SettingsSaveProvider } from '@/src/components/admin/SettingsSave';
import { ToastProvider } from '@/src/components/blocks/Toast';

const h = vi.hoisted(() => ({ role: 'Engineer', enabled: true, empty: false, remote: null as null | object[], read: null as null | Record<string, unknown>, upsert: vi.fn(), setActive: vi.fn(), setEnabled: vi.fn() }));
const ok = { isPending: false, isError: false, refetch: vi.fn() };
vi.mock('@/src/hooks/usePurchaseTypes', () => ({
  usePurchaseTypesEnabled: () => h.read ?? { ...ok, data: h.enabled },
  usePurchaseTypes: () => ({ ...ok, data: h.remote ?? (h.empty ? [] : [
    { id: 't1', name: 'Goods', nameId: 'Barang', isRental: false, position: 1, active: true },
    { id: 't2', name: 'Hire', nameId: null, isRental: true, position: 2, active: false },
  ]) }),
  usePurchaseTypeMutations: () => ({
    setEnabled: { mutateAsync: h.setEnabled, isPending: false }, upsert: { mutateAsync: h.upsert, isPending: false }, setActive: { mutateAsync: h.setActive, isPending: false },
  }),
}));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'o1', role: h.role } }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: h.role, effectiveRole: h.role }) }));
vi.mock('@/src/components/shell', () => ({ BackBar: () => null }));

import PurchaseTypeSettingsPage, { PurchaseTypeSettingsContent } from './PurchaseTypeSettings';

const renderPage = () => render(<MemoryRouter><ToastProvider><PurchaseTypeSettingsPage /></ToastProvider></MemoryRouter>);

describe('purchase type settings (#2697)', () => {
  beforeEach(() => { h.role = 'Admin'; h.enabled = true; h.empty = false; h.remote = null; h.read = null; h.upsert.mockReset(); h.setActive.mockReset(); h.setEnabled.mockReset(); });

  it('AC-PTR-016 a non-Admin sees no save, add or retire control', () => {
    h.role = 'Engineer';
    renderPage();
    expect(screen.getByText('Only an Admin can change purchase types.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add type' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retire' })).not.toBeInTheDocument();
  });

  it('#3546 the Types section shows loading while its setting is read', () => {
    h.read = { data: undefined, isPending: true, isError: false, isFetching: true, refetch: vi.fn() };
    renderPage();
    expect(screen.getByRole('heading', { name: 'Types' })).toBeInTheDocument();
    expect(screen.getByTestId('liststate-loading')).toBeInTheDocument();
    expect(screen.queryByTestId('purchase-type-row')).not.toBeInTheDocument();
    expect(screen.queryByText('No purchase types yet.')).not.toBeInTheDocument();
  });

  it('#3546 the Types section stays and offers Retry of the setting alone when its read fails', async () => {
    const refetch = vi.fn();
    ok.refetch.mockClear();
    h.read = { data: undefined, isPending: false, isError: true, isFetching: false, refetch };
    renderPage();
    expect(screen.getByRole('heading', { name: 'Types' })).toBeInTheDocument();
    expect(screen.getByText('Purchase types could not be loaded.')).toBeInTheDocument();
    expect(screen.queryByTestId('purchase-type-new')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(refetch).toHaveBeenCalledOnce();
    expect(ok.refetch).not.toHaveBeenCalled();
  });

  it('shows no Types section while purchase types are off', () => {
    h.enabled = false;
    renderPage();
    expect(screen.queryByRole('heading', { name: 'Types' })).not.toBeInTheDocument();
  });

  it('an empty list says there are no purchase types yet and offers one add button, not an open form', async () => {
    h.empty = true;
    renderPage();
    expect(screen.getByText('No purchase types yet.')).toBeInTheDocument();
    expect(screen.queryByTestId('purchase-type-new')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Name (English)')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Add purchase type' }));
    expect(screen.getByLabelText('Name (English)')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add purchase type' })).not.toBeInTheDocument();
  });

  it('an empty list offers a non-Admin no add button', () => {
    h.empty = true; h.role = 'Engineer';
    renderPage();
    expect(screen.getByText('No purchase types yet.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add purchase type' })).not.toBeInTheDocument();
  });

  it('no sentence under the title explains the list', () => {
    renderPage();
    expect(screen.queryByText(/These are your own types/)).not.toBeInTheDocument();
  });

  it('AC-PTR-016 an Admin lists the types as data, with a retired one marked and restorable', () => {
    renderPage();
    expect(screen.getAllByTestId('purchase-type-row')).toHaveLength(2);
    expect(screen.getByDisplayValue('Hire')).toBeInTheDocument();
    expect(screen.getByText('Retired')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Restore' })).toBeInTheDocument();
  });

  it('AC-PTR-016 an Admin adds a rental-flagged type with any name', async () => {
    h.upsert.mockResolvedValue(undefined);
    renderPage();
    const fresh = screen.getByTestId('purchase-type-new');
    await userEvent.type(fresh.querySelector('input[type="text"], input:not([type])') as HTMLElement, 'Plant hire');
    await userEvent.click(within(fresh).getByText('This type has a rental period'));
    expect(h.upsert).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(h.upsert).toHaveBeenCalledWith({ id: null, name: 'Plant hire', nameId: null, isRental: true, position: 3 });
  });

  it('holds activation until save and retains a failed change for retry', async () => {
    h.setActive.mockRejectedValueOnce(new Error('failure')).mockResolvedValueOnce(undefined);
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'Retire' }));
    expect(h.setActive).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(h.setActive).toHaveBeenCalledTimes(1);
    expect(await screen.findByText('Some changes were not saved. Try again.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(h.setActive).toHaveBeenCalledTimes(2);
  });

  it('does not repeat a successful rename when activation fails', async () => {
    h.upsert.mockResolvedValue(undefined);
    h.setActive.mockRejectedValueOnce(new Error('failure')).mockResolvedValueOnce(undefined);
    renderPage();
    const row = screen.getAllByTestId('purchase-type-row')[0];
    await userEvent.clear(within(row).getByLabelText('Name (English)'));
    await userEvent.type(within(row).getByLabelText('Name (English)'), 'Revised goods');
    await userEvent.click(within(row).getByRole('button', { name: 'Retire' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Some changes were not saved. Try again.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(h.upsert).toHaveBeenCalledTimes(1);
    expect(h.setActive).toHaveBeenCalledTimes(2);
  });

  it('AC-PTR-016 a refusal from the server is shown in words, not swallowed', async () => {
    h.upsert.mockRejectedValue(new Error('PTYPE_IN_USE: purchases use this type; retire it and add a new one instead'));
    renderPage();
    const row = screen.getAllByTestId('purchase-type-row')[0];
    await userEvent.click(row.querySelector('input[type="checkbox"]') as HTMLElement);
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Purchases use this type. Retire it and add a new one instead.')).toBeInTheDocument();
  });

  it('T2 #3478 renders inside the settings page template: types and the add row are setting rows in a section', async () => {
    const { container } = renderPage();
    expect(screen.getByRole('heading', { level: 1, name: 'Purchase types' })).toBeInTheDocument();
    // One section needs no section list, and its content is visible.
    expect(screen.queryByRole('navigation', { name: 'On this page' })).not.toBeInTheDocument();
    const section = container.querySelector('[data-settings-section]');
    expect(section).not.toBeNull();
    expect(section).toContainElement(screen.getByTestId('purchase-type-new'));
    expect(container.querySelectorAll('[data-slot="setting-row"]')).toHaveLength(3);
    expect(screen.getByRole('region', { name: 'Types' })).toBeVisible();
  });

  it('guards an Administration draft when switching sections', async () => {
    render(<MemoryRouter><ToastProvider><SettingsSaveProvider administration><PurchaseTypeSettingsContent /><SettingsSaveAction /><Link to="/administration/users">Users</Link></SettingsSaveProvider></ToastProvider></MemoryRouter>);
    const field = within(screen.getAllByTestId('purchase-type-row')[0]).getByLabelText('Name (English)');
    await userEvent.clear(field);
    await userEvent.type(field, 'Changed');
    await userEvent.click(screen.getByRole('link', { name: 'Users' }));
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Stay on this page' }));
    expect(field).toHaveValue('Changed');
    expect(h.upsert).not.toHaveBeenCalled();
  });

  it('AC-PTR-013 the type list is not offered while purchase types are off', () => {
    h.enabled = false;
    renderPage();
    expect(screen.queryByTestId('purchase-type-row')).not.toBeInTheDocument();
  });

  it('marks staged type fields and the retire toggle until Reset without writing', async () => {
    renderPage();
    const row = screen.getAllByTestId('purchase-type-row')[0];
    const name = within(row).getByLabelText('Name (English)');
    await userEvent.clear(name);
    await userEvent.type(name, 'Revised goods');
    expect(within(row).getByText('Changed')).toBeVisible();
    await userEvent.click(within(row).getByRole('button', { name: 'Retire' }));
    expect(within(row).getAllByText('Changed')).toHaveLength(2);
    expect(h.upsert).not.toHaveBeenCalled();
    expect(h.setActive).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(screen.queryByText('Changed')).not.toBeInTheDocument();
    expect(name).toHaveValue('Goods');
    expect(h.upsert).not.toHaveBeenCalled();
    expect(h.setActive).not.toHaveBeenCalled();
  });
});

it('#2989 a background refetch keeps typed text, follows the untouched fields and keeps a half-typed new type', async () => {
  h.role = 'Admin'; h.enabled = true; h.empty = false; h.remote = null;
  h.upsert.mockReset().mockResolvedValue(undefined);
  const page = () => <MemoryRouter><ToastProvider><PurchaseTypeSettingsPage /></ToastProvider></MemoryRouter>;
  const view = render(page());
  const row = (i: number) => within(screen.getAllByTestId('purchase-type-row')[i]);
  await userEvent.type(row(0).getByLabelText('Name (English)'), ' typed');
  await userEvent.type(within(screen.getByTestId('purchase-type-new')).getByLabelText('Name (English)'), 'Half typed');
  h.remote = [
    { id: 't1', name: 'Goods', nameId: 'Barang baru', isRental: true, position: 1, active: true },
    { id: 't2', name: 'Hire renamed', nameId: null, isRental: true, position: 2, active: true },
    { id: 't3', name: 'Added elsewhere', nameId: null, isRental: false, position: 3, active: true },
  ];
  view.rerender(page());
  expect(row(0).getByLabelText('Name (English)')).toHaveValue('Goods typed');
  expect(within(screen.getByTestId('purchase-type-new')).getByLabelText('Name (English)')).toHaveValue('Half typed');
  expect(row(0).getByLabelText('Name in Bahasa Indonesia')).toHaveValue('Barang baru');
  expect(row(1).getByLabelText('Name (English)')).toHaveValue('Hire renamed');
  expect(row(1).getByRole('button', { name: 'Retire' })).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(h.upsert.mock.calls).toEqual([
    [{ id: 't1', name: 'Goods typed', nameId: 'Barang baru', isRental: true, position: 1 }],
    [{ id: null, name: 'Half typed', nameId: null, isRental: false, position: 4 }],
  ]);
  expect(h.setActive).not.toHaveBeenCalled();
  expect(within(screen.getByTestId('purchase-type-new')).getByLabelText('Name (English)')).toHaveValue('');
  h.remote = null;
});
