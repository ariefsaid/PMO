import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import { ToastProvider } from '@/src/components/blocks/Toast';
import i18next from 'i18next';
import stockEn from '@/public/locales/en/stock.json';

const { master, profile, project, reports, odoo } = vi.hoisted(() => ({
  master: { listUnits: vi.fn(), listItems: vi.fn(), listWarehouses: vi.fn(), listKeepers: vi.fn() },
  profile: { listOrgProfiles: vi.fn() },
  project: { listIdentity: vi.fn() },
  reports: { onHand: vi.fn() },
  odoo: { getConnection: vi.fn() },
}));
vi.mock('@/src/lib/adapterSeam/ownershipCache', () => ({ isOwnershipCacheSynced: () => true, routeDomainWrite: () => 'pmo', subscribeOwnershipCache: () => () => {} }));
vi.mock('@/src/lib/repositories/stockSiteWork', () => ({ stockSiteWorkRepository: { tags: { list: async () => [] } } }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { stock: { master, reports }, profile, project, odoo } }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'me', org_id: 'org-1' } }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Admin', effectiveRole: 'Admin' }) }));

import StockSetup from './StockSetup';

const LocationProbe = () => <output data-testid="location">{useLocation().pathname}</output>;

const renderPage = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ToastProvider>
        <MemoryRouter initialEntries={['/stock/setup']}><StockSetup /><LocationProbe /></MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );

beforeAll(() => { i18next.addResourceBundle('en', 'stock', stockEn, true, true); });
beforeEach(() => {
  vi.clearAllMocks();
  master.listUnits.mockResolvedValue([]); master.listItems.mockResolvedValue([]); master.listWarehouses.mockResolvedValue([]);
  master.listKeepers.mockResolvedValue([]); profile.listOrgProfiles.mockResolvedValue([]); project.listIdentity.mockResolvedValue([]);
  reports.onHand.mockResolvedValue([]);
});

describe('Stock setup navigation (#2448)', () => {
  it('keeps the Stock and materials destinations in the header menu', async () => {
    odoo.getConnection.mockResolvedValue({ status: 'inactive', activated: false });
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: /options/i }));
    expect(screen.getByTestId('stock-setup-materials-link')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('menuitem', { name: /back to stock/i }));
    expect(screen.getByTestId('location')).toHaveTextContent('/stock');
  });

  it('links into the Odoo directories when Odoo is connected', async () => {
    odoo.getConnection.mockResolvedValue({ status: 'active', activated: true });
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: /options/i }));
    await userEvent.click(await screen.findByRole('menuitem', { name: /odoo directories/i }));
    expect(screen.getByTestId('location')).toHaveTextContent('/master-data/product');
  });

  it('hides the directories link when Odoo is not connected', async () => {
    odoo.getConnection.mockResolvedValue({ status: 'inactive', activated: false });
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: /options/i }));
    expect(screen.queryByRole('menuitem', { name: /odoo directories/i })).toBeNull();
  });
});
