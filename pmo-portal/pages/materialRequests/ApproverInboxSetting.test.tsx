/** #2685 AC-MRI-017 — only an Admin sees the toggle, it calls the server function, and it has English and Bahasa Indonesia text. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { readFileSync } from 'node:fs';
import { SettingsSaveAction, SettingsSaveProvider } from '@/src/components/admin/SettingsSave';

const h = vi.hoisted(() => ({ role: 'Admin', get: vi.fn(), set: vi.fn() }));
vi.mock('@/src/lib/repositories/materialRequests', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/src/lib/repositories/materialRequests')>();
  return { ...actual, materialRequestRepository: { ...actual.materialRequestRepository, setApproverInbox: h.set,
    // the one shared settings read carries the approvals-inbox switch
    settings: async () => ({ cutoff: null, deliveryNote: { enabled: false, signatureBlocks: [] }, usageThresholds: { pct1: null, pct2: null }, approverInbox: await h.get(), usageInstalledSource: 'site_reports' }),
    chain: async () => [], standIns: async () => [] } };
});
vi.mock('@/src/hooks/useUsers', () => ({ useUsers: () => ({ data: [] }) }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'org-1', role: h.role } }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: h.role, effectiveRole: h.role }) }));
vi.mock('@/src/components/shell', () => ({ BackBar: () => null }));

import MaterialRequestSettingsPage from '../MaterialRequestSettings';
import { ApproverInboxSetting } from './ApproverInboxSetting';

const renderCard = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <ToastProvider><ApproverInboxSetting /></ToastProvider></QueryClientProvider>);
const renderPage = () => render(
  <MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <ToastProvider><MaterialRequestSettingsPage /></ToastProvider></QueryClientProvider></MemoryRouter>);

beforeEach(() => { h.get.mockReset(); h.set.mockReset(); h.get.mockResolvedValue(false); h.set.mockResolvedValue(undefined); });

describe('AC-MRI-017 approvals inbox toggle', () => {
  it('an Admin sees it off by default and turning it on calls the server function', async () => {
    h.role = 'Admin';
    renderCard(); // it sits in the Stock module card in Administration (#2746)
    const box = await screen.findByRole('switch', { name: 'Approvals inbox and notifications' });
    await waitFor(() => expect(box).not.toBeDisabled());
    expect(box).toHaveAttribute('aria-checked', 'false');
    await userEvent.click(box);
    await waitFor(() => expect(h.set).toHaveBeenCalledWith(true));
  });

  it('on the Administration page the switch is a flat row held by the one Save bar', async () => {
    h.role = 'Admin';
    const { container } = render(
      <MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ToastProvider><SettingsSaveProvider administration><ApproverInboxSetting /><SettingsSaveAction /></SettingsSaveProvider></ToastProvider></QueryClientProvider></MemoryRouter>);
    const sw = await screen.findByRole('switch', { name: 'Approvals inbox and notifications' });
    await waitFor(() => expect(sw).not.toBeDisabled());
    expect(screen.getByText(/each approver is also notified in the app/)).toBeInTheDocument();
    expect(container.querySelector('[data-slot="card"], [data-slot="record-section"]')).toBeNull();
    await userEvent.click(sw);
    expect(h.set).not.toHaveBeenCalled();
    expect(screen.getByText('Changed')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(h.set).toHaveBeenCalledWith(true));
  });

  it('the material request settings page no longer carries it, for an Admin too (it moved to the Stock module card)', () => {
    h.role = 'Admin';
    renderPage();
    expect(screen.queryByText('Approvals inbox and notifications')).toBeNull();
    // The switch arrives with the page's one shared settings read; the page offers no control for it.
    expect(screen.queryByRole('switch', { name: 'Approvals inbox and notifications' })).toBeNull();
  });

  it('has English and Bahasa Indonesia text for every new key', () => {
    for (const lang of ['en', 'id']) {
      const d = JSON.parse(readFileSync(`public/locales/${lang}/materialRequests.json`, 'utf8'));
      for (const k of ['approverInbox', 'approverInboxSub', 'approverInboxLabel', 'approverInboxError', 'approverInboxSaved']) expect(d.settings[k]).toBeTruthy();
      for (const k of ['scope', 'heading', 'label', 'errorTitle', 'errorSub', 'step', 'standingIn', 'neededBy', 'sent', 'open']) expect(d.inbox[k]).toBeTruthy();
    }
  });
});
