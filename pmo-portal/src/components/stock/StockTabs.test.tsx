import { describe, it, expect, vi, beforeAll, afterEach } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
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

  it('keeps the same tabs on the opening stock screen: it is not a tab', () => {
    realRole = 'Admin';
    renderStrip('/stock/opening');
    expect(screen.getByRole('link', { name: 'Ledger' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'On hand' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Opening stock' })).not.toBeInTheDocument();
  });

  it('keeps the same tabs on the move leftover screen: it is not a tab', () => {
    realRole = 'Admin';
    renderStrip('/stock/work-order-transfer');
    expect(screen.queryByRole('link', { name: 'Move leftover between work orders' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'On hand' })).toBeInTheDocument();
  });

  it('offers a way back when the section strip is scrolled', async () => {
    realRole = 'Admin';
    renderStrip('/stock/setup');
    const nav = screen.getByRole('navigation', { name: 'Stock sections' });
    const scrollBy = vi.fn();
    nav.scrollBy = scrollBy;
    Object.defineProperty(nav, 'scrollLeft', { configurable: true, value: 100 });
    fireEvent.scroll(nav);
    await userEvent.click(screen.getByRole('button', { name: 'Scroll tabs left' }));
    expect(scrollBy).toHaveBeenCalledWith(expect.objectContaining({ left: expect.any(Number) }));
    expect(scrollBy.mock.calls[0][0].left).toBeLessThan(0);
  });

  it('keeps the scroll cue at its own width over a partial tab, as the record picture draws the cut tab', () => {
    realRole = 'Admin';
    renderStrip('/stock');
    const nav = screen.getByRole('navigation', { name: 'Stock sections' });
    Object.defineProperty(nav, 'clientWidth', { configurable: true, value: 300 });
    Object.defineProperty(nav, 'scrollWidth', { configurable: true, value: 800 });
    nav.getBoundingClientRect = () => ({ left: 0, right: 300, width: 300 } as DOMRect);
    const links = within(nav).getAllByRole('link');
    links.forEach((link, index) => {
      const left = [0, 100, 200, 270][index] ?? 340 + index * 80;
      link.getBoundingClientRect = () => ({ left, right: left + (index === 2 ? 70 : 100), width: 100 } as DOMRect);
    });
    fireEvent.scroll(nav);
    expect(screen.getByRole('button', { name: 'Scroll tabs right' })).toHaveStyle({ width: '44px' });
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
      expect(scrollIntoView).toHaveBeenCalledWith({ inline: 'start', block: 'nearest' });

      await userEvent.click(documentsTab);

      expect(documentsTab).toHaveAttribute('aria-current', 'page');
      expect(scrollIntoView).toHaveBeenCalledTimes(2);
      expect(scrollIntoView.mock.contexts).toEqual([setupTab, documentsTab]);
    } finally {
      scrollIntoView.mockRestore();
    }
  });
});
