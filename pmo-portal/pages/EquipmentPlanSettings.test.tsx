import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, MemoryRouter } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';

const h = vi.hoisted(() => ({ role: 'Admin', enabled: true, remote: null as null | object[], approvalStep: 'spend_approvers', setSettings: vi.fn(), upsert: vi.fn(), setActive: vi.fn() }));
const ok = { isPending: false, isError: false, refetch: vi.fn() };
vi.mock('@/src/hooks/useEquipmentPlans', () => ({
  useEquipmentPlanSettings: () => ({ ...ok, data: { enabled: h.enabled, approvalStep: h.approvalStep, allowSelfApproval: false } }),
  usePlanCategories: () => ({ ...ok, data: h.remote ?? [
    { id: 'k1', name: 'Cranes', nameId: 'Derek', position: 1, active: true },
    { id: 'k2', name: 'Pumps', nameId: null, position: 2, active: false },
  ] }),
  usePlanSettingsMutations: () => ({
    setSettings: { mutateAsync: h.setSettings, isPending: false }, upsertCategory: { mutateAsync: h.upsert, isPending: false }, setCategoryActive: { mutateAsync: h.setActive, isPending: false },
  }),
}));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'o1', role: h.role } }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: h.role, effectiveRole: h.role }) }));
vi.mock('@/src/components/shell', () => ({ BackBar: () => null }));

import EquipmentPlanSettingsPage, { EquipmentPlanSettingsContent } from './EquipmentPlanSettings';
import { SettingsSaveProvider, SettingsSaveAction } from '@/src/components/admin/SettingsSave';

const renderPage = (section?: string) => render(<MemoryRouter initialEntries={[section ? `/?section=${section}` : '/']}><ToastProvider><EquipmentPlanSettingsPage /></ToastProvider></MemoryRouter>);

describe('monthly plan settings (#2700)', () => {
  beforeEach(() => { h.role = 'Admin'; h.enabled = true; h.approvalStep = 'spend_approvers'; h.setSettings.mockReset(); h.upsert.mockReset(); h.setActive.mockReset(); });

  it('no sentence under the categories title explains the list', () => {
    renderPage();
    expect(screen.queryByText(/Your own list/)).not.toBeInTheDocument();
  });

  it('AC-EQP-018 a non-Admin sees no save, add or retire control', () => {
    h.role = 'Engineer';
    renderPage();
    expect(screen.getByText('Only an Admin can change the plan settings.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add category' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retire' })).not.toBeInTheDocument();
  });

  it('AC-EQP-018 an Admin sees the categories as data, a retired one marked and restorable', () => {
    renderPage('categories');
    expect(screen.getAllByTestId('plan-category-row')).toHaveLength(2);
    expect(screen.getByDisplayValue('Pumps')).toBeInTheDocument();
    expect(screen.getByText('Retired')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Restore' })).toBeInTheDocument();
  });

  it('AC-EQP-018 an Admin adds a category with any name', async () => {
    h.upsert.mockResolvedValue(undefined);
    renderPage('categories');
    const fresh = screen.getByTestId('plan-category-new');
    await userEvent.type(fresh.querySelector('input') as HTMLElement, 'Scaffolding');
    await userEvent.click(screen.getByRole('button', { name: 'Add category' }));
    expect(h.upsert).toHaveBeenCalledWith({ id: null, name: 'Scaffolding', nameId: null, position: 3 });
  });

  it('AC-EQP-018 an Admin changes the approval step and self-approval, and saves them', async () => {
    h.setSettings.mockResolvedValue(undefined);
    renderPage();
    await userEvent.selectOptions(screen.getByLabelText('Approval step'), 'senior_role');
    await userEvent.click(screen.getByLabelText('The author may approve their own plan'));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(h.setSettings).toHaveBeenCalledWith({ enabled: true, approvalStep: 'senior_role', allowSelfApproval: true });
  });

  it('AC-EQP-018 a refusal from the server is shown in words, not swallowed', async () => {
    h.setSettings.mockRejectedValue(new Error('EQP_PREREQ: turn on purchase types first'));
    renderPage();
    await userEvent.click(screen.getByLabelText('The author may approve their own plan'));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Turn on purchase types and keep an active rental type first.')).toBeInTheDocument();
  });

  it('T2 #3478 renders inside the settings page template: the switch and the categories are sections of setting rows', async () => {
    const { container } = renderPage();
    expect(screen.getByRole('heading', { level: 1, name: 'Monthly plan settings' })).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'On this page' })).toBeInTheDocument();
    expect(container.querySelectorAll('[data-settings-section]')).toHaveLength(2);
    expect(container.querySelectorAll('[data-slot="setting-row"]').length).toBeGreaterThanOrEqual(6);
    expect(await screen.findByRole('tab', { name: 'Plan categories' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Use the monthly plan' })).toHaveAttribute('aria-selected', 'true');
  });

  it('AC-EQP-001 the category list is hidden while the plan is off', () => {
    h.enabled = false;
    renderPage();
    expect(screen.queryAllByTestId('plan-category-row')).toHaveLength(0);
  });
});

it('Administration holds the approval step and retries a failed save', async () => {
  h.role = 'Admin'; h.enabled = true; h.approvalStep = 'spend_approvers'; h.setSettings.mockReset().mockRejectedValueOnce(new Error('failed')).mockImplementationOnce(async (value) => { h.approvalStep = value.approvalStep; });
  render(<MemoryRouter><ToastProvider><SettingsSaveProvider administration><EquipmentPlanSettingsContent /><SettingsSaveAction /></SettingsSaveProvider></ToastProvider></MemoryRouter>);
  await userEvent.selectOptions(screen.getByLabelText('Approval step'), 'senior_role');
  expect(h.setSettings).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  expect(await screen.findByText('Some changes were not saved. Try again.')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  expect(h.setSettings).toHaveBeenCalledTimes(2);
  expect(await screen.findByDisplayValue('Senior approvers')).toBeInTheDocument();
});

it('Administration protects a plan draft when switching sections', async () => {
  h.role = 'Admin'; h.enabled = true; h.approvalStep = 'spend_approvers'; h.setSettings.mockReset();
  render(<MemoryRouter><ToastProvider><SettingsSaveProvider administration><Link to="/administration/equipment-targets">Equipment targets</Link><EquipmentPlanSettingsContent /><SettingsSaveAction /></SettingsSaveProvider></ToastProvider></MemoryRouter>);
  await userEvent.selectOptions(screen.getByLabelText('Approval step'), 'senior_role');
  await userEvent.click(screen.getByRole('link', { name: 'Equipment targets' }));
  expect(screen.getByRole('alertdialog')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Stay on this page' }));
  expect(screen.getByLabelText('Approval step')).toHaveValue('senior_role');
  expect(h.setSettings).not.toHaveBeenCalled();
});

it('Administration holds category additions and retirements until save', async () => {
  h.role = 'Admin'; h.enabled = true; h.upsert.mockReset().mockResolvedValue(undefined); h.setActive.mockReset().mockResolvedValue(undefined);
  render(<MemoryRouter><ToastProvider><SettingsSaveProvider administration><EquipmentPlanSettingsContent /><SettingsSaveAction /></SettingsSaveProvider></ToastProvider></MemoryRouter>);
  await userEvent.click(screen.getByRole('button', { name: 'Retire' }));
  await userEvent.type(screen.getByTestId('plan-category-new').querySelector('input') as HTMLElement, 'Scaffolding');
  expect(h.upsert).not.toHaveBeenCalled(); expect(h.setActive).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  expect(h.setActive).toHaveBeenCalledWith({ id: 'k1', active: false });
  expect(h.upsert).toHaveBeenCalledWith({ id: null, name: 'Scaffolding', nameId: null, position: 3 });
});

it('marks staged plan fields and category edits until Reset without writing', async () => {
  h.role = 'Admin'; h.enabled = true; h.approvalStep = 'spend_approvers';
  h.setSettings.mockReset(); h.upsert.mockReset(); h.setActive.mockReset();
  render(<MemoryRouter><ToastProvider><SettingsSaveProvider administration><EquipmentPlanSettingsContent /><SettingsSaveAction /></SettingsSaveProvider></ToastProvider></MemoryRouter>);
  await userEvent.selectOptions(screen.getByLabelText('Approval step'), 'senior_role');
  expect(screen.getByText('Changed')).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: 'Retire' }));
  expect(screen.getAllByText('Changed')).toHaveLength(2);
  expect(h.setSettings).not.toHaveBeenCalled();
  expect(h.setActive).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('button', { name: 'Reset' }));
  expect(screen.queryByText('Changed')).not.toBeInTheDocument();
  expect(h.setSettings).not.toHaveBeenCalled();
  expect(h.setActive).not.toHaveBeenCalled();
});

it('#2989 a background refetch keeps typed text, follows the untouched fields and keeps a half-typed new category', async () => {
  h.role = 'Admin'; h.enabled = true; h.remote = null;
  h.upsert.mockReset().mockResolvedValue(undefined); h.setActive.mockReset().mockResolvedValue(undefined);
  const page = () => <MemoryRouter><ToastProvider><SettingsSaveProvider administration><EquipmentPlanSettingsContent /><SettingsSaveAction /></SettingsSaveProvider></ToastProvider></MemoryRouter>;
  const view = render(page());
  const fields = (id: string, i = 0) => screen.getAllByTestId(id)[i].querySelectorAll('input');
  await userEvent.type(fields('plan-category-row')[0], ' typed');
  await userEvent.type(fields('plan-category-new')[0], 'Half typed');
  h.remote = [
    { id: 'k1', name: 'Cranes', nameId: 'Derek baru', position: 1, active: true },
    { id: 'k2', name: 'Pumps renamed', nameId: null, position: 2, active: true },
    { id: 'k3', name: 'Added elsewhere', nameId: null, position: 3, active: true },
  ];
  view.rerender(page());
  expect(fields('plan-category-row')[0]).toHaveValue('Cranes typed');
  expect(fields('plan-category-new')[0]).toHaveValue('Half typed');
  expect(fields('plan-category-row')[1]).toHaveValue('Derek baru');
  expect(fields('plan-category-row', 1)[0]).toHaveValue('Pumps renamed');
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  expect(h.upsert.mock.calls).toEqual([
    [{ id: 'k1', name: 'Cranes typed', nameId: 'Derek baru', position: 1 }],
    [{ id: null, name: 'Half typed', nameId: null, position: 4 }],
  ]);
  expect(h.setActive).not.toHaveBeenCalled();
  h.remote = null;
});
