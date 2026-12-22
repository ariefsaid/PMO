/** ux3551 — the shared server-searched asset picker: the machine register searched on the server, one bounded page at a time. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { pickOption } from '@/src/test/pickCombobox';
import i18next from 'i18next';
import equipmentEn from '@/public/locales/en/equipment.json';
import equipmentId from '@/public/locales/id/equipment.json';
i18next.addResourceBundle('en', 'equipment', equipmentEn, true, true);
i18next.addResourceBundle('id', 'equipment', equipmentId, true, true);

const { search, identities } = vi.hoisted(() => ({ search: vi.fn(), identities: vi.fn() }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { equipment: { searchAssetPickerOptions: search, identitiesByIds: identities } } }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'org1' } }) }));

import { AssetSearchField, type AssetChoice } from './AssetSearchField';

const a = (id: string, code: string, name: string) => ({ id, code, name });
const page = (rows: ReturnType<typeof a>[], hasMore = false) => ({ rows, hasMore });

function Harness({ initial = null, selected = null, idOnly = false, rentedOnly = false, required = false, module = 'equipment', excludeIds, subFor, onValue }: {
  initial?: string | null; selected?: AssetChoice | null; idOnly?: boolean; rentedOnly?: boolean; required?: boolean;
  module?: 'equipment' | 'workOrders'; excludeIds?: string[]; subFor?: (asset: AssetChoice) => string | undefined; onValue?: (v: string | null) => void;
}) {
  const [value, setValue] = useState<string | null>(initial);
  const [picked, setPicked] = useState<AssetChoice | null>(selected);
  return (
    <AssetSearchField label="Machine" value={value} selected={idOnly ? null : picked} noneLabel="No machine" module={module}
      rentedOnly={rentedOnly} required={required} excludeIds={excludeIds} subFor={subFor}
      onChange={(id, asset) => { setValue(id); setPicked(asset); onValue?.(id); }} />
  );
}
const renderField = (props: React.ComponentProps<typeof Harness> = {}) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><Harness {...props} /></QueryClientProvider>,
);

const searchBox = () => screen.findByRole('combobox', { name: /^search /i });
beforeEach(async () => { search.mockReset(); identities.mockReset().mockResolvedValue([]); await i18next.changeLanguage('en'); });

describe('AssetSearchField (ux3551)', () => {
  it('reads nothing until opened, then one bounded first page', async () => {
    search.mockResolvedValue(page([a('a1', 'EX-1', 'Excavator')]));
    renderField();
    expect(search).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('combobox', { name: 'Machine' }));
    await screen.findByRole('option', { name: /Excavator/ });
    expect(search).toHaveBeenCalledTimes(1);
    expect(search).toHaveBeenCalledWith({ query: '', offset: 0 });
  });

  it('finds a machine beyond the loaded pages by partial name and by code, and saves only its id', async () => {
    search.mockImplementation(async ({ query }: { query: string }) =>
      query === 'roll' ? page([a('a-77', 'RD-77', 'Roller 77')]) : page([a('a1', 'EX-1', 'Excavator')], true));
    const onValue = vi.fn();
    renderField({ onValue });
    const user = userEvent.setup();
    await user.click(screen.getByRole('combobox', { name: 'Machine' }));
    await user.type(await searchBox(), 'roll');
    const option = await screen.findByRole('option', { name: /Roller 77/ });
    expect(search).toHaveBeenLastCalledWith({ query: 'roll', offset: 0 });
    expect(screen.queryByRole('option', { name: /Excavator/ })).not.toBeInTheDocument();
    await user.click(option);
    expect(onValue).toHaveBeenCalledWith('a-77');
    expect(screen.getByRole('combobox', { name: 'Machine' })).toHaveTextContent('RD-77 · Roller 77');
  });

  it('finds by code', async () => {
    search.mockImplementation(async ({ query }: { query: string }) =>
      page(query ? [a('x2', 'RD-02', 'Roller')] : [a('x1', 'EX-01', 'Excavator')]));
    renderField();
    const user = userEvent.setup();
    await user.click(screen.getByRole('combobox', { name: 'Machine' }));
    await user.type(await searchBox(), 'rd-02');
    await waitFor(() => expect(search).toHaveBeenLastCalledWith({ query: 'rd-02', offset: 0 }));
    await screen.findByRole('option', { name: /Roller/ });
  });

  it('pages further results with Show more, from the number already loaded', async () => {
    search.mockImplementation(async ({ offset }: { offset: number }) =>
      offset === 0 ? page([a('a1', 'EX-1', 'Excavator')], true) : page([a('a2', 'RD-2', 'Roller')]));
    renderField();
    const user = userEvent.setup();
    await user.click(screen.getByRole('combobox', { name: 'Machine' }));
    await user.click(await screen.findByRole('button', { name: 'Show more machines' }));
    expect(await screen.findByRole('option', { name: /Roller/ })).toBeInTheDocument();
    expect(search).toHaveBeenLastCalledWith({ query: '', offset: 1 });
  });

  it('the rented-only scope asks the server for the rented machines the check page offered', async () => {
    search.mockResolvedValue(page([a('r1', 'RT-1', 'Rented unit')]));
    renderField({ rentedOnly: true });
    await userEvent.click(screen.getByRole('combobox', { name: 'Machine' }));
    await screen.findByRole('option', { name: /Rented unit/ });
    expect(search).toHaveBeenCalledWith({ query: '', offset: 0, ownership: 'rented' });
  });

  it('never offers a machine that is excluded: the ids go to the bounded search, not a client-side filter', async () => {
    search.mockImplementation(async ({ excludeIds }: { excludeIds?: string[] }) =>
      page([a('a1', 'EX-1', 'Excavator'), a('a2', 'RD-2', 'Roller')].filter((r) => !(excludeIds ?? []).includes(r.id))));
    renderField({ excludeIds: ['a1'] });
    await userEvent.click(screen.getByRole('combobox', { name: 'Machine' }));
    await screen.findByRole('option', { name: /Roller/ });
    expect(search).toHaveBeenCalledWith({ query: '', offset: 0, excludeIds: ['a1'] });
    expect(screen.queryByRole('option', { name: /Excavator/ })).not.toBeInTheDocument();
  });

  it('a page of only-excluded machines is never a false "no machines": eligible ones stay reachable past it', async () => {
    // The server drops excluded ids before pagination, so a taken register cannot fill the page with hidden rows.
    search.mockImplementation(async ({ offset, excludeIds }: { offset: number; excludeIds?: string[] }) => {
      const register = [a('t1', 'TT-1', 'Taken one'), a('t2', 'TT-2', 'Taken two'), a('e1', 'EL-1', 'Eligible far')];
      const eligible = register.filter((r) => !(excludeIds ?? []).includes(r.id));
      return { rows: eligible.slice(offset, offset + 1), hasMore: offset + 1 < eligible.length };
    });
    renderField({ excludeIds: ['t1', 't2'], module: 'workOrders' });
    const user = userEvent.setup();
    await user.click(screen.getByRole('combobox', { name: 'Machine' }));
    const far = await screen.findByRole('option', { name: /Eligible far/ });
    expect(screen.queryByText(/No machine matches/)).not.toBeInTheDocument();
    await user.click(far);
    expect(screen.getByRole('combobox', { name: 'Machine' })).toHaveTextContent('EL-1 · Eligible far');
  });

  it('shows a machine\'s extra line (its live down status) on the option', async () => {
    search.mockResolvedValue(page([a('a1', 'EX-1', 'Excavator')]));
    renderField({ subFor: (asset) => (asset.id === 'a1' ? 'Broken' : undefined) });
    await userEvent.click(screen.getByRole('combobox', { name: 'Machine' }));
    const option = await screen.findByRole('option', { name: /Excavator/ });
    expect(option).toHaveTextContent('Broken');
  });

  it('keeps the chosen machine named through later searches that no longer list it', async () => {
    search.mockImplementation(async ({ query }: { query: string }) => page(query ? [a('z', 'ZY-1', 'Zombie crane')] : [a('a1', 'EX-1', 'Excavator')]));
    renderField({ idOnly: true });
    await pickOption(screen.getByRole('combobox', { name: 'Machine' }), /Excavator/);
    await userEvent.click(screen.getByRole('combobox', { name: 'Machine' }));
    await userEvent.type(await searchBox(), 'zombie');
    await screen.findByRole('option', { name: /Zombie crane/ });
    expect(screen.getByRole('combobox', { name: 'Machine' })).toHaveTextContent('EX-1 · Excavator');
  });

  it('names a saved id with one narrow identity read when it is not on the page, and says it is loading meanwhile', async () => {
    let release: (v: unknown) => void = () => undefined;
    identities.mockImplementation(() => new Promise((r) => { release = r; }));
    renderField({ initial: 'a9' });
    expect(screen.getByRole('combobox', { name: 'Machine' })).toHaveTextContent('Loading machine…');
    expect(screen.getByRole('combobox', { name: 'Machine' })).not.toHaveTextContent('No machine');
    release([{ id: 'a9', code: 'GR-9', name: 'Grader 9' }]);
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Machine' })).toHaveTextContent('GR-9 · Grader 9'));
    expect(identities).toHaveBeenCalledTimes(1);
    expect(identities).toHaveBeenCalledWith(['a9']);
  });

  it('a failed identity read keeps the saved id and offers a Retry', async () => {
    identities.mockRejectedValueOnce(new Error('down')).mockResolvedValue([{ id: 'a9', code: 'GR-9', name: 'Grader 9' }]);
    renderField({ initial: 'a9' });
    expect(await screen.findByText(/This machine's name could not be loaded/)).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Machine' })).toHaveTextContent('Machine name not loaded');
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Machine' })).toHaveTextContent('GR-9 · Grader 9'));
    expect(identities).toHaveBeenCalledTimes(2);
  });

  it('a machine the reader cannot read is "not available", not the empty choice', async () => {
    identities.mockResolvedValue([]);
    renderField({ initial: 'a9' });
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Machine' })).toHaveTextContent('Machine not available'));
  });

  it('clears to the optional none choice', async () => {
    const onValue = vi.fn();
    renderField({ initial: 'old', selected: { id: 'old', code: 'OL-1', name: 'Old unit' }, onValue });
    const trigger = screen.getByRole('combobox', { name: 'Machine' });
    expect(trigger).toHaveTextContent('OL-1 · Old unit');
    expect(search).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Clear machine' }));
    expect(onValue).toHaveBeenCalledWith(null);
    expect(screen.getByRole('combobox', { name: 'Machine' })).toHaveTextContent('No machine');
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Machine' })).toHaveFocus());
  });

  it('a required picker offers no clear', async () => {
    renderField({ initial: 'old', selected: { id: 'old', code: 'OL-1', name: 'Old unit' }, required: true });
    expect(screen.getByRole('combobox', { name: 'Machine' })).toHaveTextContent('OL-1 · Old unit');
    expect(screen.queryByRole('button', { name: 'Clear machine' })).not.toBeInTheDocument();
  });

  it('says so when nothing matches', async () => {
    search.mockResolvedValue(page([]));
    renderField();
    const user = userEvent.setup();
    await user.click(screen.getByRole('combobox', { name: 'Machine' }));
    await user.type(await searchBox(), 'zzz');
    expect(await screen.findByText(/No machine matches "zzz"/)).toBeInTheDocument();
  });

  it('announces the number of results politely', async () => {
    search.mockResolvedValue(page([a('a1', 'EX-1', 'Excavator'), a('a2', 'RD-2', 'Roller')]));
    renderField();
    await userEvent.click(screen.getByRole('combobox', { name: 'Machine' }));
    await screen.findAllByRole('option');
    await waitFor(() => expect(screen.getAllByRole('status').map((n) => n.textContent)).toContain('2 machines found'));
  });

  it('speaks Indonesian for its own states', async () => {
    await i18next.changeLanguage('id');
    search.mockResolvedValue(page([a('r1', 'RT-1', 'Unit sewa')], true));
    identities.mockResolvedValue([]);
    renderField({ initial: 'a9' });
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Machine' })).toHaveTextContent('Mesin tidak tersedia'));
    await userEvent.click(screen.getByRole('combobox', { name: 'Machine' }));
    await screen.findAllByRole('option');
    expect(await screen.findByRole('button', { name: 'Tampilkan mesin lain' })).toBeInTheDocument();
  });
});
