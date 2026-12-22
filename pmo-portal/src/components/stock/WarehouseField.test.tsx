import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import i18next from 'i18next';
import stockEn from '@/public/locales/en/stock.json';
import stockId from '@/public/locales/id/stock.json';
import { optionNames, pickOption } from '@/src/test/pickCombobox';

const h = vi.hoisted(() => ({ identities: vi.fn() }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { project: { identitiesByIds: h.identities } } }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'me', org_id: 'org-1' } }) }));

import { WarehouseField, type WarehouseChoice } from './WarehouseField';

// Two locations with the same name at different sites, plus one with no site.
const rows: WarehouseChoice[] = [
  { id: 'w1', code: 'ST-A', name: 'Site store', project_id: 'pa' },
  { id: 'w2', code: 'ST-B', name: 'Site store', project_id: 'pb' },
  { id: 'w3', code: 'CEN', name: 'Central', project_id: null },
];
const sites = [{ id: 'pa', name: 'Tower A', short_name: null }, { id: 'pb', name: 'Tower B', short_name: null }];
beforeEach(async () => {
  h.identities.mockReset().mockImplementation(async (ids: string[]) => sites.filter((s) => ids.includes(s.id)));
  i18next.addResourceBundle('en', 'stock', stockEn, true, true);
  i18next.addResourceBundle('id', 'stock', stockId, true, true);
  await i18next.changeLanguage('en');
});
const Harness = ({ exclude, initial = '', onValue }: { exclude?: string; initial?: string; onValue?: (v: string) => void }) => {
  const [v, setV] = useState(initial);
  return <WarehouseField label="Warehouse" value={v} warehouses={rows} excludeId={exclude} clearable onChange={(x) => { setV(x); onValue?.(x); }} />;
};
const renderField = (p: { exclude?: string; initial?: string; onValue?: (v: string) => void } = {}) =>
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><Harness {...p} /></QueryClientProvider>);

describe('WarehouseField (#3559)', () => {
  it('reads no project names for a closed empty field', async () => {
    renderField();
    await new Promise((r) => setTimeout(r, 30));
    expect(h.identities).not.toHaveBeenCalled();
  });

  it('on open reads only the listed locations\' sites, once, and shows the site beside name and code', async () => {
    const onValue = vi.fn();
    renderField({ onValue });
    await userEvent.click(screen.getByRole('combobox', { name: 'Warehouse' }));
    await screen.findByRole('option', { name: /ST-B · Tower B/ });
    expect((await screen.findAllByRole('option')).map((o) => o.textContent)).toEqual([
      'Site storeST-A · Tower A', 'Site storeST-B · Tower B', 'CentralCEN']);
    expect(h.identities).toHaveBeenCalledTimes(1);
    expect(h.identities).toHaveBeenCalledWith(['pa', 'pb']);
    await userEvent.click(screen.getByRole('option', { name: /ST-B · Tower B/ }));
    expect(onValue).toHaveBeenCalledWith('w2');
    // closed again: the chosen one reads apart from its same-named twin by code and site
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Warehouse' })).toHaveTextContent('Site store · ST-B · Tower B'));
  });

  it('a saved location names its site with one read of that project, and no list read', async () => {
    renderField({ initial: 'w1' });
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Warehouse' })).toHaveTextContent('Site store · ST-A · Tower A'));
    expect(h.identities).toHaveBeenCalledTimes(1);
    expect(h.identities).toHaveBeenCalledWith(['pa']);
  });

  it('says the site is not loaded when its read fails, and Retry recovers', async () => {
    h.identities.mockRejectedValueOnce(new Error('down'));
    renderField({ initial: 'w1' });
    expect(await screen.findByText(/The site names could not be loaded/)).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Warehouse' })).toHaveTextContent('Site store · ST-A');
    expect(screen.getByRole('combobox', { name: 'Warehouse' })).not.toHaveTextContent('Tower A');
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Warehouse' })).toHaveTextContent('Tower A'));
  });

  it('in the menu a failed site read is named, never dropped', async () => {
    h.identities.mockRejectedValue(new Error('down'));
    renderField();
    const names = await optionNames(screen.getByRole('combobox', { name: 'Warehouse' }));
    await waitFor(async () => expect((await optionNames(screen.getByRole('combobox', { name: 'Warehouse' }))).join('|')).toMatch(/site not loaded/));
    expect(names.length).toBe(3);
  });

  it('a site the reader cannot read is "site not available", not blank', async () => {
    h.identities.mockResolvedValue([sites[0]]);
    renderField();
    await userEvent.click(screen.getByRole('combobox', { name: 'Warehouse' }));
    expect(await screen.findByRole('option', { name: /ST-B · site not available/ })).toBeInTheDocument();
  });

  it('finds a location by site name or by code', async () => {
    renderField();
    await userEvent.click(screen.getByRole('combobox', { name: 'Warehouse' }));
    await screen.findByRole('option', { name: /Tower B/ });
    await userEvent.type(screen.getByRole('combobox', { name: /^search /i }), 'tower b');
    await waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(1));
    await userEvent.clear(screen.getByRole('combobox', { name: /^search /i }));
    await userEvent.type(screen.getByRole('combobox', { name: /^search /i }), 'cen');
    expect(await screen.findByRole('option', { name: /Central/ })).toBeInTheDocument();
  });

  it('never offers the excluded location, so a transfer cannot go to itself', async () => {
    renderField({ exclude: 'w1' });
    const names = await optionNames(screen.getByRole('combobox', { name: 'Warehouse' }));
    expect(names.some((n) => /ST-A/.test(n))).toBe(false);
    expect(names).toHaveLength(2);
  });

  it('keeps the unset choice optional: clearing reports an empty id', async () => {
    const onValue = vi.fn();
    renderField({ onValue });
    await pickOption(screen.getByRole('combobox', { name: 'Warehouse' }), /CEN/);
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Warehouse' })).toHaveAttribute('aria-expanded', 'false'));
    await userEvent.click(await screen.findByRole('button', { name: 'Clear location' }));
    expect(onValue).toHaveBeenLastCalledWith('');
  });

  it('a saved location missing from the list reads as such, never blank', () => {
    renderField({ initial: 'gone' });
    expect(screen.getByRole('combobox', { name: 'Warehouse' })).toHaveTextContent('Location not in this list');
  });

  it('speaks Indonesian: noun, search label and unlisted text', async () => {
    await i18next.changeLanguage('id');
    renderField({ initial: 'gone' });
    expect(screen.getByRole('combobox', { name: 'Warehouse' })).toHaveTextContent('Lokasi tidak ada di daftar ini');
    await userEvent.click(screen.getByRole('combobox', { name: 'Warehouse' }));
    expect(await screen.findByRole('combobox', { name: /lokasi/i })).toBeInTheDocument();
  });
});
