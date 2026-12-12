import { describe, it, expect, vi, beforeAll, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import React from 'react';
import i18next from 'i18next';
import type { Role } from '@/src/auth/AuthContext';
import stockEn from '@/public/locales/en/stock.json';

let realRole: Role = 'Admin';
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole, effectiveRole: realRole }) }));

import { StockTabs } from './StockTabs';

beforeAll(() => { i18next.addResourceBundle('en', 'stock', stockEn, true, true); });

const renderStrip = (initialEntry = '/') => render(
  <MemoryRouter initialEntries={[initialEntry]}><StockTabs /></MemoryRouter>,
);
afterEach(() => {
  Reflect.deleteProperty(HTMLElement.prototype, 'scrollWidth');
  Reflect.deleteProperty(HTMLElement.prototype, 'clientWidth');
});

describe('the stock section strip', () => {

  it('offers Setup to a master-data writer and hides it from a reader', () => {
    realRole = 'Admin';
    const first = renderStrip();
    expect(screen.getAllByRole('link').map((link) => link.textContent)).toEqual(['On hand', 'Materials', 'Documents', 'Ledger', 'Reorder', 'Usage standards', 'At risk', 'Setup']);
    first.unmount();
    realRole = 'Engineer';
    renderStrip();
    expect(screen.getAllByRole('link').map((link) => link.textContent)).toEqual(['On hand', 'Materials', 'Documents', 'Ledger', 'Reorder', 'Usage standards', 'At risk']);
  });

  it('keeps stock navigation on the opening stock screen', () => {
    realRole = 'Admin';
    renderStrip('/stock/opening');
    expect(screen.getByRole('link', { name: 'Ledger' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'On hand' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: stockEn.opening.title })).toHaveAttribute('aria-current', 'page');
  });

  it('scrolls only the current section tab into view on mount and route change', async () => {
    realRole = 'Admin';
    const scrollIntoView = vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockImplementation(() => {});
    try {
      renderStrip('/stock/setup');
      const setupTab = screen.getByRole('link', { name: 'Setup' });
      const documentsTab = screen.getByRole('link', { name: 'Documents' });

      expect(scrollIntoView).toHaveBeenCalledTimes(1);
      expect(scrollIntoView.mock.contexts).toEqual([setupTab]);
      expect(scrollIntoView).toHaveBeenCalledWith({ inline: 'nearest', block: 'nearest' });

      await userEvent.click(documentsTab);

      expect(documentsTab).toHaveAttribute('aria-current', 'page');
      expect(scrollIntoView).toHaveBeenCalledTimes(2);
      expect(scrollIntoView.mock.contexts).toEqual([setupTab, documentsTab]);
    } finally {
      scrollIntoView.mockRestore();
    }
  });
});
