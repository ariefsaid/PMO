/** AC-ETS-007/008/009 (unit layer, #2701): targets mark metric figures only when set, the flag label names the
 *  organisation's escalation limit, and only an Admin or the equipment manager sees the settings form. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, MemoryRouter } from 'react-router';
import React from 'react';
import type { Role } from '@/src/auth/AuthContext';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthContext, type AuthContextValue } from '@/src/auth/AuthContext';

const h = vi.hoisted(() => ({
  role: 'Admin' as string,
  equipmentManager: false,
  save: vi.fn(),
  loadTargets: vi.fn(),
  targets: { availability_target_pct: null, utilisation_target_pct: null, escalation_down_days: 2 } as { availability_target_pct: number | null; utilisation_target_pct: number | null; escalation_down_days: number },
}));
vi.mock('@/src/hooks/useEquipment', () => ({
  useEquipmentAssetPages: () => ({ data: { pages: [{ rows: [{ id: 'a1', code: 'EQ-1', name: 'Loader', default_unit: 'hours', ownership: 'owned', archived_at: null }], truncated: false }] }, isPending: false, isError: false, refetch: vi.fn(), hasNextPage: false }),
}));
vi.mock('@/src/hooks/useOrgToday', () => ({ useOrgToday: () => '2026-09-26' }));
vi.mock('@/src/hooks/useResolvedLocale', () => ({ useOrgBusinessTimezone: () => 'UTC' }));
vi.mock('./RentalInvoiceCheck', () => ({ default: () => <div>Rental invoice check</div> }));
vi.mock('@/src/hooks/useCompanies', () => ({ useCompanyOptions: () => ({ data: [] }) }));
vi.mock('@/src/hooks/useEquipmentAvailability', () => ({
  useLatestStatusDays: () => ({ data: [] }),
  useEquipmentProofs: () => ({ data: [] }),
  useDowntimeFlags: () => ({ data: [{ asset_id: 'a1', period_start: '2026-09-21', down_days: 6 }] }),
  useEquipmentMetrics: () => ({ data: [{ asset_id: 'a1', bucket_start: '2026-09-01', availability_pct: '80.0', in_service_days: 25, available_days: 20, utilisation_pct: '95.0', unrecorded_days: 0, pending_usage_entries: 0 }] }),
  useSetStatusBulk: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useAttachProof: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useEndRentalTerm: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useRentalTerms: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useRentalTermHistory: () => ({ data: [] }),
  useEquipmentOwnership: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useChangeRentalRate: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useEquipmentWorkingHours: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock('@/src/lib/repositories', () => ({
  repositories: { equipmentAvailability: { getTargets: () => h.loadTargets(), setTargets: (v: unknown) => h.save(v) } },
}));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: h.role as Role, effectiveRole: h.role as Role }) }));
vi.mock('@/src/auth/policy', async (orig) => ({ ...(await orig<typeof import('@/src/auth/policy')>()), can: (action: string) => action !== 'configure' || (['Admin', 'Project Manager'].includes(h.role) || h.equipmentManager) })); // the configure roles themselves are proven in policy.test.ts

import EquipmentAvailabilityPage from './EquipmentAvailability';
import EquipmentTargetsPanel from '../admin/panels/EquipmentTargets';
import { SettingsSaveProvider, SettingsSaveAction } from '@/src/components/admin/SettingsSave';

const auth = { currentUser: { org_id: 'org-1' } } as unknown as AuthContextValue;
const renderPage = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <AuthContext.Provider value={auth}><MemoryRouter><ToastProvider><EquipmentAvailabilityPage /></ToastProvider></MemoryRouter></AuthContext.Provider>
  </QueryClientProvider>);

beforeEach(() => {
  h.role = 'Admin';
  h.equipmentManager = false;
  h.save = vi.fn().mockResolvedValue(undefined);
  h.targets = { availability_target_pct: null, utilisation_target_pct: null, escalation_down_days: 2 };
  h.loadTargets.mockReset().mockImplementation(() => Promise.resolve(h.targets));
});

describe('equipment target settings (#2701)', () => {
  it('AC-ETS-007 marks only the figure below a set target and shows the target', async () => {
    h.targets = { availability_target_pct: 90, utilisation_target_pct: 60, escalation_down_days: 2 };
    renderPage();
    expect(await screen.findByText('target 90%')).toBeInTheDocument();
    expect(screen.getAllByText('Below target')).toHaveLength(1);
    expect(screen.getByText('target 60%')).toBeInTheDocument();
  });

  it('E3 availability reads as days available out of days in service, beside the percentage', () => {
    renderPage();
    expect(screen.getByText('20 of 25 days')).toBeInTheDocument();
  });

  it('AC-ETS-007 shows no marker and no target while none is set', () => {
    renderPage();
    expect(screen.queryByText('Below target')).not.toBeInTheDocument();
    expect(screen.queryByText(/target \d/)).not.toBeInTheDocument();
  });

  it('AC-ETS-008 the flag label names the organisation limit', async () => {
    h.targets = { availability_target_pct: null, utilisation_target_pct: null, escalation_down_days: 5 };
    renderPage();
    expect(await screen.findByText('Down more than 5 days')).toBeInTheDocument();
  });

  it('AC-ETS-009 an Admin saves the typed settings; empty targets are sent as null', async () => {
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Targets and hours' }));
    await userEvent.type(await screen.findByLabelText('Availability target (%)'), '92.5');
    await userEvent.clear(screen.getByLabelText('Escalate after more than (days down)'));
    await userEvent.type(screen.getByLabelText('Escalate after more than (days down)'), '4');
    await userEvent.click(screen.getByRole('button', { name: 'Save targets' }));
    expect(h.save).toHaveBeenCalledWith({ availability: '92.5', utilisation: null, escalationDays: '4' });
  });

  it('AC-ETS-009 other roles do not see the settings form', () => {
    h.role = 'Finance';
    renderPage();
    expect(screen.queryByRole('button', { name: 'Targets and hours' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Availability target (%)')).not.toBeInTheDocument();
  });

  it('AC-EQM-003 the equipment manager (Project Manager) sees and saves the settings form', async () => {
    h.role = 'Project Manager';
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Targets and hours' }));
    await userEvent.type(await screen.findByLabelText('Availability target (%)'), '90');
    await userEvent.click(screen.getByRole('button', { name: 'Save targets' }));
    expect(h.save).toHaveBeenCalledWith(expect.objectContaining({ availability: '90' }));
  });
});

it('Administration holds targets and retries after a failed save', async () => {
  h.save.mockRejectedValueOnce(new Error('failed')).mockImplementationOnce(async (value) => { h.targets = { ...h.targets, availability_target_pct: Number(value.availability) }; });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><AuthContext.Provider value={auth}><MemoryRouter><ToastProvider><SettingsSaveProvider administration><EquipmentTargetsPanel /><SettingsSaveAction /></SettingsSaveProvider></ToastProvider></MemoryRouter></AuthContext.Provider></QueryClientProvider>);
  await userEvent.type(await screen.findByLabelText('Availability target (%)'), '90');
  expect(h.save).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  expect(await screen.findByText('Some changes were not saved. Try again.')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  expect(h.save).toHaveBeenCalledTimes(2);
  expect(await screen.findByDisplayValue('90')).toBeInTheDocument();
});

it('Administration protects a target draft when switching sections', async () => {
  h.role = 'Admin'; h.save.mockReset();
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><AuthContext.Provider value={auth}><MemoryRouter><ToastProvider><SettingsSaveProvider administration><Link to="/administration/equipment-plan">Monthly equipment plan</Link><EquipmentTargetsPanel /><SettingsSaveAction /></SettingsSaveProvider></ToastProvider></MemoryRouter></AuthContext.Provider></QueryClientProvider>);
  await userEvent.type(await screen.findByLabelText('Availability target (%)'), '90');
  await userEvent.click(screen.getByRole('link', { name: 'Monthly equipment plan' }));
  expect(screen.getByRole('alertdialog')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Stay on this page' }));
  expect(screen.getByLabelText('Availability target (%)')).toHaveValue('90');
  expect(h.save).not.toHaveBeenCalled();
});

it('an equipment manager retains the work-page target editor', async () => {
  h.role = 'Engineer'; h.equipmentManager = true;
  renderPage();
  await userEvent.click(await screen.findByRole('button', { name: 'Targets and hours' }));
  await userEvent.type(await screen.findByLabelText('Availability target (%)'), '88');
  await userEvent.click(screen.getByRole('button', { name: 'Save targets' }));
  expect(h.save).toHaveBeenCalledWith(expect.objectContaining({ availability: '88' }));
});

it('a viewer without configure rights cannot edit targets in the Administration panel', async () => {
  h.role = 'Finance';
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><AuthContext.Provider value={auth}><MemoryRouter><ToastProvider><SettingsSaveProvider administration><EquipmentTargetsPanel /><SettingsSaveAction /></SettingsSaveProvider></ToastProvider></MemoryRouter></AuthContext.Provider></QueryClientProvider>);
  expect(await screen.findByText('Only an Admin, an Equipment Manager or a Project Manager can change these targets.')).toBeInTheDocument();
  expect(screen.getByLabelText('Availability target (%)')).toBeDisabled();
});

it('retries a failed Administration target load', async () => {
  h.loadTargets.mockRejectedValueOnce(new Error('offline')).mockImplementation(() => Promise.resolve(h.targets));
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><AuthContext.Provider value={auth}><MemoryRouter><ToastProvider><SettingsSaveProvider administration><EquipmentTargetsPanel /><SettingsSaveAction /></SettingsSaveProvider></ToastProvider></MemoryRouter></AuthContext.Provider></QueryClientProvider>);
  expect(await screen.findByText('Equipment targets could not be loaded.')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(await screen.findByLabelText('Availability target (%)')).toBeInTheDocument();
});

it('marks staged equipment targets and clears the mark on Reset without writing', async () => {
  h.role = 'Admin'; h.save.mockReset();
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><AuthContext.Provider value={auth}><MemoryRouter><ToastProvider><SettingsSaveProvider administration><EquipmentTargetsPanel /><SettingsSaveAction /></SettingsSaveProvider></ToastProvider></MemoryRouter></AuthContext.Provider></QueryClientProvider>);
  const input = await screen.findByLabelText('Availability target (%)');
  await userEvent.type(input, '90');
  expect(screen.getByText('Changed')).toBeVisible();
  expect(h.save).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('button', { name: 'Reset' }));
  expect(screen.queryByText('Changed')).not.toBeInTheDocument();
  expect(input).toHaveValue('');
  expect(h.save).not.toHaveBeenCalled();
});
