import { describe, it, expect, vi, beforeAll } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthContext, type AuthContextValue } from '@/src/auth/AuthContext';
import React from 'react';
import i18next from 'i18next';
import stockEn from '@/public/locales/en/stock.json';

const h = vi.hoisted(() => ({ twoStep: false }));
vi.mock('@/src/hooks/useStockTransfers', () => ({ useIsTwoStep: () => h.twoStep }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => false }));

import { StockTabs } from './StockTabs';

beforeAll(() => { i18next.addResourceBundle('en', 'stock', stockEn, true, true); });

const wrap = (ui: React.ReactNode) => <QueryClientProvider client={new QueryClient()}><AuthContext.Provider value={{} as AuthContextValue}><MemoryRouter>{ui}</MemoryRouter></AuthContext.Provider></QueryClientProvider>;

describe('StockTabs Transfers tab (AC-TST-027)', () => {
  it('AC-TST-027 a one-step organisation sees the same tabs as before', () => {
    h.twoStep = true;
    const two = render(wrap(<StockTabs />));
    const withTransfers = screen.getAllByRole('link').map((a) => a.textContent);
    two.unmount();
    h.twoStep = false;
    render(wrap(<StockTabs />));
    expect(screen.queryByRole('link', { name: 'Stock transfers' })).not.toBeInTheDocument();
    const oneStep = screen.getAllByRole('link').map((a) => a.textContent);
    expect(withTransfers.filter((t) => t !== 'Stock transfers')).toEqual(oneStep);
    expect(withTransfers).toHaveLength(oneStep.length + 1);
  });
  it('AC-TST-027 a two-step organisation gets a Transfers tab', () => {
    h.twoStep = true;
    render(wrap(<StockTabs />));
    expect(screen.getByRole('link', { name: 'Stock transfers' })).toHaveAttribute('href', '/stock/transfers');
  });
  it('identifies the current Transfers page even when two-step transfers are off', () => {
    h.twoStep = false;
    render(<QueryClientProvider client={new QueryClient()}><AuthContext.Provider value={{} as AuthContextValue}><MemoryRouter initialEntries={['/stock/transfers']}><StockTabs /></MemoryRouter></AuthContext.Provider></QueryClientProvider>);
    expect(screen.getByRole('link', { name: 'Stock transfers' })).toHaveAttribute('aria-current', 'page');
  });
});
