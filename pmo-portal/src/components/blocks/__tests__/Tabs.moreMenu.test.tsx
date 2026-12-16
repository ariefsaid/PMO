import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React, { useState } from 'react';
import { MemoryRouter } from 'react-router';
import { Tabs, type TabItem } from '../Tabs';

// #3591 (from #3586): below 640 px a record's section tabs show the tabs that fit, always the active
// one, and put the rest in a keyboard-reachable More menu. No tab is ever dropped.
const ITEMS: TabItem[] = ['Overview', 'Tasks', 'Budget', 'Orders', 'Billing', 'Documents', 'Purchases', 'Issues', 'History']
  .map((label) => ({ value: label.toLowerCase(), label }));

let narrow = true;
const originals = {
  offsetWidth: Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetWidth'),
  clientWidth: Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth'),
};

beforeEach(() => {
  narrow = true;
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('max-width: 639px') ? narrow : !narrow,
    media: query, addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn(),
  }));
  // Each tab is 100 px wide, the More button 80 px, the strip 390 px.
  Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, get(this: HTMLElement) {
    if (this.getAttribute('role') === 'tab') return 100;
    if (this.hasAttribute('data-tabs-more')) return 80;
    return 0;
  } });
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get(this: HTMLElement) {
    return this.hasAttribute('data-tabs-fit') ? 390 : 0;
  } });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  if (originals.offsetWidth) Object.defineProperty(HTMLElement.prototype, 'offsetWidth', originals.offsetWidth);
  if (originals.clientWidth) Object.defineProperty(HTMLElement.prototype, 'clientWidth', originals.clientWidth);
});

function Harness({ initial = 'purchases' }: { initial?: string }) {
  const [value, setValue] = useState(initial);
  return <MemoryRouter><Tabs kind="section" items={ITEMS} value={value} onChange={setValue} ariaLabel="Project sections" idBase="t" /></MemoryRouter>;
}

const visibleTabs = () => within(screen.getByRole('tablist', { name: 'Project sections' })).getAllByRole('tab').map((tab) => tab.textContent);

it('keeps the active tab visible and moves the tabs that do not fit into More', async () => {
  render(<Harness />);
  // 390 px less 80 px for More fits three tabs: the active one first, then the first others in order.
  expect(await screen.findByRole('button', { name: /more/i })).toBeInTheDocument();
  expect(visibleTabs()).toEqual(['Overview', 'Tasks', 'Purchases']);
  await userEvent.click(screen.getByRole('button', { name: /more/i }));
  const menu = await screen.findByRole('menu');
  const hidden = within(menu).getAllByRole('menuitem').map((item) => item.textContent);
  expect(hidden).toEqual(['Budget', 'Orders', 'Billing', 'Documents', 'Issues', 'History']);
  // Nothing is dropped: the strip and the menu together hold every tab once.
  expect([...visibleTabs(), ...hidden].sort()).toEqual(ITEMS.map((item) => item.label).sort());
});

it('opens a tab from More by keyboard and then shows it in the strip', async () => {
  const user = userEvent.setup();
  render(<Harness />);
  const more = await screen.findByRole('button', { name: /more/i });
  more.focus();
  await user.keyboard('{Enter}');
  await screen.findByRole('menu');
  await user.keyboard('{ArrowDown}{ArrowDown}{Enter}');
  expect(screen.queryByRole('menu')).toBeNull();
  expect(visibleTabs()).toContain('Billing');
  expect(screen.getByRole('tab', { name: 'Billing' })).toHaveAttribute('aria-selected', 'true');
});

it('shows every tab and no More at desktop width', () => {
  narrow = false;
  render(<Harness />);
  expect(screen.queryByRole('button', { name: /more/i })).toBeNull();
  expect(visibleTabs()).toHaveLength(ITEMS.length);
});
