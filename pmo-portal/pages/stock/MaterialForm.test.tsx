/**
 * The material form's unit and tag reads (FIX-PICKER-READ-STATE): loading, failed, loaded empty and a
 * disabled tag feature are four different things, and a failed read never looks like an empty list.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import i18next from 'i18next';
import stockEn from '@/public/locales/en/stock.json';

const h = vi.hoisted(() => ({
  units: {} as Record<string, unknown>, tags: {} as Record<string, unknown>,
  create: vi.fn(), update: vi.fn(), tagsEnabledArg: undefined as unknown,
}));
vi.mock('@/src/hooks/useStock', () => ({
  useStockUnits: () => h.units,
  useStockItems: () => ({ data: [], isError: false }),
  useStockMasterMutations: () => ({ createItem: { mutateAsync: h.create }, updateItem: { mutateAsync: h.update } }),
}));
vi.mock('@/src/hooks/useStockSiteWork', () => ({ useStockTags: (_a: boolean, enabled: boolean) => { h.tagsEnabledArg = enabled; return h.tags; } }));

import MaterialForm from './MaterialForm';

const ok = (data: unknown[]) => ({ data, isPending: false, isError: false, isSuccess: true, refetch: vi.fn() });
const bag = { id: 'u1', code: 'bag', name: 'Bag', archived_at: null };
const mount = (tagsEnabled = false, item: unknown = null) => render(<MaterialForm item={item as never} tagsEnabled={tagsEnabled} onClose={vi.fn()} onDone={vi.fn()} />);

beforeEach(() => {
  i18next.addResourceBundle('en', 'stock', stockEn, true, true);
  h.units = ok([bag]); h.tags = ok([]); h.create.mockReset().mockResolvedValue({ id: 'new' });
});

describe('MaterialForm unit read', () => {
  it('loading: the unit field says loading and is disabled', () => {
    h.units = { data: undefined, isPending: true, isError: false, isSuccess: false, refetch: vi.fn() };
    mount();
    expect(screen.getByRole('combobox', { name: /Unit/ })).toBeDisabled();
    expect(screen.getByRole('option', { name: 'Loading units…' })).toBeInTheDocument();
  });

  it('failed: the field says it failed and Retry refetches the units', async () => {
    const refetch = vi.fn();
    h.units = { data: undefined, isPending: false, isError: true, isSuccess: false, refetch };
    mount();
    expect(screen.getByRole('alert')).toHaveTextContent('Units could not be loaded.');
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it('loaded empty: says no units are set up, which is not the failed message', () => {
    h.units = ok([]);
    mount();
    expect(screen.getByText(/No units are set up yet/)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('a failed read keeps the saved unit of an edited item, so it can still be saved', async () => {
    h.units = { data: undefined, isPending: false, isError: true, isSuccess: false, refetch: vi.fn() };
    const item = { id: 'i1', code: 'CEM', name: 'Cement', unit_id: 'u1', lead_time_days: null, tag_id: null, description: null, consumable: false, needs_quality_check: false, needs_heat_number: false };
    mount(false, item);
    await userEvent.click(screen.getByRole('button', { name: 'Save item' }));
    expect(h.update).toHaveBeenCalledWith({ id: 'i1', input: expect.objectContaining({ unitId: 'u1' }) });
  });
});

describe('MaterialForm tag read', () => {
  it('the tag feature off: no tag field and the tag read is not enabled', () => {
    mount(false);
    expect(screen.queryByRole('combobox', { name: /Tag/ })).toBeNull();
    expect(h.tagsEnabledArg).toBe(false);
  });

  it('failed: Save stays blocked, and the field says why with Retry', async () => {
    const refetch = vi.fn();
    h.tags = { data: undefined, isPending: false, isError: true, isSuccess: false, refetch };
    mount(true);
    expect(screen.getByRole('alert')).toHaveTextContent('Stock tags could not be loaded.');
    expect(screen.getByRole('button', { name: 'Create item' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it('loading says loading; a loaded empty list is the plain No tag choice', () => {
    h.tags = { data: undefined, isPending: true, isError: false, isSuccess: false, refetch: vi.fn() };
    const v = mount(true);
    expect(screen.getByRole('option', { name: 'Loading stock tags…' })).toBeInTheDocument();
    v.unmount();
    h.tags = ok([]);
    mount(true);
    expect(screen.getByRole('option', { name: 'No tag' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
