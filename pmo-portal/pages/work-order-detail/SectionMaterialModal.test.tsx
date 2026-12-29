import React from 'react';
import { describe, it, expect, vi, beforeEach, onTestFinished } from 'vitest';
import { resetActiveLocale, setActiveLocale } from '@/src/lib/locale/activeLocale';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { I18nextProvider } from 'react-i18next';
import { createInstance } from 'i18next';
import enCommon from '../../public/locales/en/common.json';
import enWos from '../../public/locales/en/workOrderSections.json';
import enRefusals from '../../public/locales/en/refusals.json';
import { ToastProvider } from '@/src/components/blocks/Toast';
import type { SectionRollupRow } from '@/src/lib/repositories/workOrderSections';

type Q = { data?: unknown; isPending?: boolean; isError?: boolean; fetchStatus?: string; refetch?: () => void };

const ITEMS = vi.hoisted(() => [{ id: 'i1', code: 'CBL', name: 'Cable', description: null, unit_id: 'u1' }, { id: 'i2', code: 'PIP', name: 'Pipe', description: null, unit_id: 'u1' }]);
const h = vi.hoisted(() => ({
  searchInputs: [] as Array<{ excludeIds?: string[] }>,
  allocationsPending: false,
  allocations: [] as Array<{ id: string; sectionId: string; itemId: string; quantity: string }>,
  set: vi.fn(),
  plan: 100,
  alloc: {} as Q, items: {} as Q, units: {} as Q, plans: {} as Q,
  refetch: { alloc: vi.fn(), items: vi.fn(), units: vi.fn(), plans: vi.fn() },
}));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => false }));
vi.mock('@/src/hooks/useWorkOrderSectionMaterials', () => ({
  useSectionAllocations: () => ({ data: h.allocationsPending ? undefined : h.allocations, isPending: h.allocationsPending, isError: false, refetch: h.refetch.alloc, ...h.alloc }),
  useSetAllocation: () => ({ mutateAsync: h.set, isPending: false }),
}));
vi.mock('@/src/hooks/useStock', () => ({
  useStockItemSearch: (input: { excludeIds?: string[] }) => {
    h.searchInputs.push(input);
    const rows = ITEMS.filter((r) => !input.excludeIds?.includes(r.id));
    return { data: { pages: [{ rows, total: rows.length }] }, isPending: false, isError: false, isFetching: false, isFetchingNextPage: false, hasNextPage: false, fetchNextPage: vi.fn(), refetch: vi.fn() };
  },
  useStockItemsByIds: (ids: string[]) => ({ data: ITEMS.filter((r) => ids.includes(r.id)), isError: false, refetch: h.refetch.items, ...h.items }),
  useStockUnits: () => ({ data: [{ id: 'u1', code: 'm' }], refetch: h.refetch.units, ...h.units }),
}));
vi.mock('@/src/hooks/useMaterialRequests', () => ({ useLinePlans: (_w: unknown, ids: string[]) => ({ data: ids.map((itemId) => ({ itemId, planQty: h.plan, priorQty: 0 })), isPending: false, refetch: h.refetch.plans, ...h.plans }) }));

import { SectionMaterialModal } from './SectionMaterialModal';

const section = { sectionId: 's1', code: 'A', name: 'North' } as SectionRollupRow;

async function mount() {
  const i18n = createInstance();
  await i18n.init({ lng: 'en', ns: ['common', 'workOrderSections', 'refusals'], defaultNS: 'common', interpolation: { escapeValue: false },
    resources: { en: { common: enCommon, workOrderSections: enWos, refusals: enRefusals } } });
  const tree = () => <I18nextProvider i18n={i18n}><ToastProvider><SectionMaterialModal workOrderId="w1" section={section} onClose={vi.fn()} /></ToastProvider></I18nextProvider>;
  const view = render(tree());
  return { ...view, refresh: () => view.rerender(tree()) };
}

beforeEach(() => { h.allocationsPending = false; h.allocations = []; h.set.mockReset(); h.set.mockResolvedValue(undefined); h.plan = 100; h.alloc = {}; h.items = {}; h.units = {}; h.plans = {}; Object.values(h.refetch).forEach((f) => f.mockClear()); });

const pickItem = async (name: RegExp) => {
  await userEvent.click(screen.getByRole('combobox', { name: 'Item' }));
  await userEvent.click(await screen.findByRole('option', { name }));
};

describe('SectionMaterialModal (FR-WOS-013)', () => {
  it('lists this section\'s allocations only and offers items not yet planned', async () => {
    h.allocations = [{ id: 'a1', sectionId: 's1', itemId: 'i1', quantity: '60.000' }, { id: 'a2', sectionId: 's2', itemId: 'i2', quantity: '5.000' }];
    await mount();
    const list = screen.getByTestId('wos-allocations');
    expect(list.textContent).toContain('Cable');
    expect(list.textContent).toContain('60 m');
    expect(list.textContent).not.toContain('Pipe');
    await userEvent.click(screen.getByRole('combobox', { name: 'Item' }));
    expect(await screen.findByRole('option', { name: /Pipe/ })).toHaveTextContent('PIP · m');
    expect(screen.queryByRole('option', { name: /Cable/ })).toBeNull();
    // the exclusion is sent to the server search, so an allocated item can never be offered on any page
    expect(h.searchInputs.at(-1)?.excludeIds).toEqual(['i1']);
  });

  it('shows the room left under the work order\'s plan and writes the allocation', async () => {
    h.allocations = [{ id: 'a2', sectionId: 's2', itemId: 'i2', quantity: '30.000' }];
    await mount();
    await pickItem(/Pipe/);
    expect(screen.getByText(/Work-order plan 100; planned on other sections 30; room 70/)).toBeTruthy();
    await userEvent.type(screen.getByLabelText('Planned quantity'), '40');
    await userEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(h.set).toHaveBeenCalledWith({ sectionId: 's1', itemId: 'i2', quantity: '40' });
    expect(screen.getByRole('combobox', { name: 'Item' })).not.toHaveTextContent('Pipe');
    expect(screen.getByLabelText('Planned quantity')).toHaveValue('');
  });

  it('shows planned quantities in the person\'s number format, so 92 never reads as 92.000', async () => {
    setActiveLocale({ locale: 'id', numberLocale: 'id-ID', timezone: 'Asia/Jakarta' });
    onTestFinished(() => resetActiveLocale());
    h.allocations = [{ id: 'a1', sectionId: 's1', itemId: 'i1', quantity: '92.000' }];
    await mount();
    expect(screen.getByTestId('wos-allocations')).toHaveTextContent(/92 /);
    expect(screen.getByTestId('wos-allocations')).not.toHaveTextContent('92.000');
  });

  it.each([['id-ID', '40,5', '40.5'], ['id-ID', '1.000', '1000'], ['en-US', '1,000.5', '1000.5']])('%s: a quantity typed "%s" is written as %s', async (numberLocale, typed, posted) => {
    setActiveLocale({ locale: numberLocale === 'id-ID' ? 'id' : 'en', numberLocale, timezone: 'Asia/Jakarta' });
    onTestFinished(() => resetActiveLocale());
    await mount();
    await pickItem(/Cable/);
    await userEvent.type(screen.getByLabelText('Planned quantity'), typed);
    await userEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(h.set).toHaveBeenCalledWith(expect.objectContaining({ quantity: posted }));
  });

  it.each([['id-ID', '40.5'], ['en-US', '40,5']])('%s: a quantity typed in the other convention ("%s") is refused beside the field', async (numberLocale, typed) => {
    setActiveLocale({ locale: numberLocale === 'id-ID' ? 'id' : 'en', numberLocale, timezone: 'Asia/Jakarta' });
    onTestFinished(() => resetActiveLocale());
    await mount();
    await pickItem(/Cable/);
    await userEvent.type(screen.getByLabelText('Planned quantity'), typed);
    await userEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(h.set).not.toHaveBeenCalled();
    expect(await screen.findByText('Enter a quantity above zero, with up to 3 decimals.')).toBeTruthy();
  });

  it('refuses a malformed or zero quantity before asking the database', async () => {
    await mount();
    await pickItem(/Cable/);
    await userEvent.type(screen.getByLabelText('Planned quantity'), '0');
    await userEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(h.set).not.toHaveBeenCalled();
    expect(await screen.findByText('Enter a quantity above zero, with up to 3 decimals.')).toBeTruthy();
  });

  it('AC-WOS-008 a figure above the plan is refused by the database and the screen says so in plain words', async () => {
    h.set.mockRejectedValue(Object.assign(new Error('WOS_ALLOCATION_CAP: the allocations would be 110.000 against a work-order plan of 100.000'), { code: '23514', details: '{"total":"110.000","plan":"100.000"}' }));
    await mount();
    await pickItem(/Cable/);
    await userEvent.type(screen.getByLabelText('Planned quantity'), '110');
    await userEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(await screen.findByText('Above the work-order plan')).toBeTruthy();
    expect(screen.getByText('The planned quantities would add up to 110.000 against a work-order plan of 100.000.')).toBeTruthy();
    expect(screen.getByRole('combobox', { name: 'Item' })).toHaveTextContent('Cable');
    expect(screen.getByLabelText('Planned quantity')).toHaveValue('110');
  });

  it('#3557 before the allocations are read no item is offered, so an allocated item is never offered again', async () => {
    h.allocationsPending = true;
    await mount();
    await userEvent.click(screen.getByRole('combobox', { name: 'Item' }));
    expect(await screen.findByTestId('combo-loading')).toBeTruthy();
    expect(screen.queryAllByRole('option')).toHaveLength(0);
  });

  it('removes an allocation', async () => {
    h.allocations = [{ id: 'a1', sectionId: 's1', itemId: 'i1', quantity: '60.000' }];
    await mount();
    await userEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(h.set).toHaveBeenCalledWith({ sectionId: 's1', itemId: 'i1', quantity: null });
  });

  describe('read feedback (#3546)', () => {
    const waiting: Q = { data: undefined, isPending: true, fetchStatus: 'fetching' };
    const failed: Q = { data: undefined, isPending: false, isError: true, fetchStatus: 'idle' };

    it('says loading, not "No planned material yet", while allocations are pending', async () => {
      h.alloc = waiting;
      await mount();
      expect(screen.getByText('Loading planned material…')).toBeTruthy();
      expect(screen.queryByTestId('wos-allocations-empty')).toBeNull();
    });

    it('says the plan could not be loaded when allocations fail, keeps the draft, and retries only that read once', async () => {
      const view = await mount();
      await pickItem(/Cable/);
      await userEvent.type(screen.getByLabelText('Planned quantity'), '7');
      h.alloc = failed;
      view.refresh();
      expect(screen.queryByTestId('wos-allocations-empty')).toBeNull();
      expect(screen.getByTestId('wos-material-read-failed').textContent).toContain('Planned material could not be loaded.');
      await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
      expect(h.refetch.alloc).toHaveBeenCalledTimes(1);
      expect(h.refetch.items).not.toHaveBeenCalled();
      expect(h.refetch.plans).not.toHaveBeenCalled();
      expect(h.set).not.toHaveBeenCalled();
      expect(screen.getByLabelText('Item')).toHaveTextContent('Cable');
      expect(screen.getByLabelText('Planned quantity')).toHaveValue('7');
    });

    it('ignores Retry while the read is already fetching', async () => {
      h.alloc = { ...failed, fetchStatus: 'fetching' };
      await mount();
      const retry = screen.getByRole('button', { name: 'Trying again…' });
      expect(retry).toHaveAttribute('aria-disabled', 'true');
      await userEvent.click(retry);
      expect(h.refetch.alloc).not.toHaveBeenCalled();
    });

    it('reports a genuine empty result as no planned material', async () => {
      await mount();
      expect(screen.getByTestId('wos-allocations-empty')).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
    });

    it('keeps healthy rows and tells an unconfirmed item name and unit from a missing label', async () => {
      h.allocations = [{ id: 'a1', sectionId: 's1', itemId: 'i1', quantity: '60.000' }];
      h.items = { data: undefined, isPending: true, fetchStatus: 'fetching' };
      const { unmount } = await mount();
      expect(screen.getByTestId('wos-allocations').textContent).toContain('60');
      expect(screen.getByTestId('wos-allocations').textContent).toContain('Loading item…');
      expect(screen.getByTestId('wos-allocations').textContent).not.toContain('—');
      unmount();
      h.items = {}; h.units = failed;
      await mount();
      expect(screen.getByTestId('wos-allocations').textContent).toContain('60 unit unavailable');
      await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
      expect(h.refetch.units).toHaveBeenCalledTimes(1);
      expect(h.refetch.alloc).not.toHaveBeenCalled();
    });

    it('retries every failed idle source together and leaves healthy and fetching ones alone', async () => {
      h.items = failed; h.units = failed; h.alloc = { data: [], isPending: false, isError: true, fetchStatus: 'fetching' };
      await mount();
      await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
      expect(h.refetch.items).toHaveBeenCalledTimes(1);
      expect(h.refetch.units).toHaveBeenCalledTimes(1);
      expect(h.refetch.alloc).not.toHaveBeenCalled();
    });

    it('explains a failed work-order plan only once an item is chosen, and retries just the plan', async () => {
      h.plans = { data: undefined, isPending: false, isError: true, fetchStatus: 'idle' };
      await mount();
      expect(screen.queryByTestId('wos-material-read-failed')).toBeNull();
      await pickItem(/Cable/);
      expect(screen.getByTestId('wos-material-read-failed').textContent).toContain('The work-order plan could not be loaded.');
      await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
      expect(h.refetch.plans).toHaveBeenCalledTimes(1);
      expect(h.refetch.alloc).not.toHaveBeenCalled();
    });

    it('says the plan is loading while it is pending for a chosen item', async () => {
      h.plans = { data: undefined, isPending: true, fetchStatus: 'fetching' };
      await mount();
      await pickItem(/Cable/);
      expect(screen.getByText('Loading the work-order plan…')).toBeTruthy();
    });
  });
});

it('keeps the quantity and names an unavailable item and unit after a successful lookup', async () => {
  h.allocations = [{ id: 'a1', sectionId: 's1', itemId: 'no-longer-listed', quantity: '60.000' }];
  await mount();
  const row = screen.getByTestId('wos-allocations');
  expect(row).toHaveTextContent('Item unavailable');
  expect(row).toHaveTextContent('60 unit unavailable');
  expect(row).not.toHaveTextContent('no-longer-listed');
  expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
});
