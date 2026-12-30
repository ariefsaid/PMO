import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
const api = vi.hoisted(() => ({ listPage: vi.fn(), listItems: vi.fn(), listRates: vi.fn(), listVariants: vi.fn(), addVariants: vi.fn(), setDefaultVariant: vi.fn() }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { rateCatalogue: api } }));
vi.mock('@/src/lib/import', () => ({ makeRateCatalogueImportDescriptor: () => ({ create: async () => ({ id: 'saved' }) }) }));
vi.mock('@/src/components/import', () => ({ ImportWizard: ({ descriptor, onImportComplete }: {
  descriptor: { create: (row: object) => Promise<unknown> }; onImportComplete?: () => void;
}) => <div>Import wizard<button onClick={() => void descriptor.create({})}>Save first row</button>
  <button onClick={onImportComplete}>Finish all rows</button></div> }));
import { analyticsClient } from '@/src/lib/analytics/client';
const fill = (text: string, vars?: Record<string, unknown>) => text.replace(/{{(\w+)}}/g, (_m, k: string) => String(vars?.[k] ?? ''));
const translate = (_key: string, fallback: unknown, vars?: Record<string, unknown>) => {
  if (typeof fallback === 'string') return fill(fallback, vars);
  const o = fallback as Record<string, unknown>;
  const text = (o.count === 1 ? o.defaultValue_one : o.defaultValue_other) ?? o.defaultValue;
  return fill(String(text ?? ''), o);
};
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: translate, i18n: { language: 'en' } }) }));
vi.mock('@/src/hooks/useOrgToday', () => ({ useOrgToday: () => '2026-06-01', orgDayNow: () => '2026-06-01' }));
import RateCatalogue from './RateCatalogue';
import { setPricesHidden } from '@/src/lib/priceReadPath';
const EMPTY = { items: [], rates: [], total: 0, hasMoreItems: false, hasMoreRates: false, itemsWithMoreRates: [] };
describe('Rate catalogue', () => {
  beforeEach(() => { vi.clearAllMocks(); api.listPage.mockResolvedValue(EMPTY); api.listItems.mockResolvedValue([]); api.listRates.mockResolvedValue([]); api.listVariants.mockResolvedValue([]); });
  it('shows an import action on the empty catalogue for a writer', async () => {
    api.listVariants.mockResolvedValue([{ id: 'v', name: 'Remote', is_default: true }]);
    render(<RateCatalogue projectId="p1" currency="USD" canWrite />);
    expect(await screen.findByText('No catalogue items')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Import' }));
    expect(screen.getByText('Import wizard')).toBeInTheDocument();
  });
  it('shows rates without a write action for a reader', async () => {
    api.listPage.mockResolvedValue({ items: [{ id: 'i', item_code: 'A', description: 'Weld', unit: 'm', category: '', class: '' }], rates: [{ item_id: 'i', variant_id: 'v', rate: 120, effective_from: '2026-01-01' }], total: 1, hasMoreItems: false, hasMoreRates: false, itemsWithMoreRates: [] });
    api.listVariants.mockResolvedValue([{ id: 'v', name: 'Remote', is_default: true }]);
    api.listRates.mockResolvedValue([{ item_id: 'i', variant_id: 'v', rate: 120, effective_from: '2026-01-01' }]);
    render(<RateCatalogue projectId="p1" currency="USD" canWrite={false} />);
    expect(await screen.findByText(/Weld/)).toBeInTheDocument();
    expect(screen.getByText(/120/)).toBeInTheDocument();
    expect(screen.getByText(/1 Jan 2026/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Import' })).not.toBeInTheDocument();
  });
  it('says prices are hidden, not that no rate is set, to a reader who may not see prices (#2789)', async () => {
    setPricesHidden(true);
    api.listPage.mockResolvedValue({ ...EMPTY, items: [{ id: 'i', item_code: 'A', description: 'Weld', unit: 'm' }], total: 1 });
    render(<RateCatalogue projectId="p1" currency="USD" canWrite={false} />);
    expect(await screen.findByText(/Weld/)).toBeInTheDocument();
    expect(screen.getByText('Prices are hidden from requesters.')).toBeInTheDocument();
    expect(screen.queryByText('No rate yet')).not.toBeInTheDocument();
  });
  it('requests the next item page and the older rates of an item on demand', async () => {
    api.listPage.mockImplementation(async (_project, itemPage, ratePage) => ({
      items: [{ id: 'i', item_code: 'A', description: 'Weld', unit: 'm' }],
      rates: [{ item_id: 'i', variant_id: 'v', rate: ratePage ? 200 : 100, effective_from: ratePage ? '2025-01-01' : '2026-01-01' }],
      total: 45, hasMoreItems: itemPage === 0, hasMoreRates: ratePage === 0, itemsWithMoreRates: ratePage === 0 ? ['i'] : [],
    }));
    api.listVariants.mockResolvedValue([{ id: 'v', name: 'Remote', is_default: true }]);
    render(<RateCatalogue projectId="p1" currency="USD" canWrite={false} />);
    expect(await screen.findByText(/100/)).toBeInTheDocument();
    expect(api.listPage).toHaveBeenCalledWith('p1', 0, 0, '');
    await userEvent.click(screen.getByRole('button', { name: 'Older rates' }));
    expect(await screen.findByText(/200/)).toBeInTheDocument();
    expect(api.listPage).toHaveBeenCalledWith('p1', 0, 1, '');
    await userEvent.click(screen.getByRole('button', { name: 'Newest rates' }));
    expect(await screen.findByText(/100/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Next page' }));
    await waitFor(() => expect(api.listPage).toHaveBeenCalledWith('p1', 1, 0, ''));
    expect(api.listRates).not.toHaveBeenCalled();
    expect(api.listItems).not.toHaveBeenCalled();
  });

  it('lets a writer retry an unsuccessful read', async () => {
    api.listPage.mockRejectedValueOnce(new Error('offline')).mockResolvedValue(EMPTY);
    render(<RateCatalogue projectId="p1" currency="USD" canWrite />);
    await userEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(screen.getByText('No locations yet. Add a location.')).toBeInTheDocument());
  });
});

it('reports a completed catalogue import only after the whole file succeeds', async () => {
  const capture = vi.spyOn(analyticsClient, 'capture').mockImplementation(() => {});
  try {
    api.listVariants.mockResolvedValue([{ id: 'v', name: 'Remote', is_default: true }]);
    render(<RateCatalogue projectId="p1" currency="USD" canWrite />);
    await userEvent.click(await screen.findByRole('button', { name: 'Import' }));
    await userEvent.click(screen.getByText('Save first row'));
    expect(capture).not.toHaveBeenCalledWith('user_job_done', expect.anything());
    await userEvent.click(screen.getByText('Finish all rows'));
    expect(capture).toHaveBeenCalledWith('user_job_done', { job_id: 'CF-FIN-1', duration_ms: expect.any(Number) });
  } finally { capture.mockRestore(); }
});


const weld = { id: 'i', item_code: 'A-1', description: 'Weld seam', unit: 'm', category: '', class: '' };
const bare = { id: 'j', item_code: 'B-2', description: 'Black sand', unit: 'm', category: '', class: '' };
const locations = [{ id: 'v1', name: 'Remote', is_default: true }, { id: 'v2', name: 'Coastal', is_default: false }];
const page = (items: object[], rates: object[], total = items.length, more: string[] = []) => ({ items, rates, total, hasMoreItems: false, hasMoreRates: more.length > 0, itemsWithMoreRates: more });

describe('Rate catalogue: one row per item (#3851)', () => {
  beforeEach(() => { vi.clearAllMocks(); api.listVariants.mockResolvedValue(locations); api.listItems.mockResolvedValue([]); api.listRates.mockResolvedValue([]); });

  it('draws one row for an item with two locations, one line per rate, and marks only a replaced rate as old', async () => {
    api.listPage.mockResolvedValue(page([weld, bare], [
      { item_id: 'i', variant_id: 'v1', rate: 150, effective_from: '2026-03-01' },
      { item_id: 'i', variant_id: 'v2', rate: 90, effective_from: '2026-02-01' },
      { item_id: 'i', variant_id: 'v1', rate: 120, effective_from: '2026-01-01' },
      { item_id: 'i', variant_id: 'v2', rate: 99, effective_from: '2027-01-01' }, // starts in the future: neither current nor old
    ]));
    render(<RateCatalogue projectId="p1" currency="USD" canWrite={false} />);
    expect(await screen.findByText('Weld seam')).toBeInTheDocument();
    expect(screen.getAllByText('A-1')).toHaveLength(1);
    const lines = screen.getAllByTestId('rate-line');
    expect(lines).toHaveLength(4); // newest first: 2027 (future), 2026-03, 2026-02, 2026-01
    expect(screen.getAllByText('Old')).toHaveLength(1);
    expect(within(lines[3]).getByText('Old')).toBeInTheDocument();
    expect(within(lines[0]).queryByText('Old')).not.toBeInTheDocument();
    expect(screen.getByText('No rate yet')).toBeInTheDocument();
  });

  it('finds a rate by words through the server, on an item that is not on the first page, and restores the list on clear', async () => {
    api.listPage.mockImplementation(async (_p: string, _i: number, _r: number, search: string) => (search
      ? page([bare], [{ item_id: 'j', variant_id: 'v1', rate: 70, effective_from: '2026-01-01' }], 1)
      : page([weld], [{ item_id: 'i', variant_id: 'v1', rate: 150, effective_from: '2026-03-01' }], 312)));
    render(<RateCatalogue projectId="p1" currency="USD" canWrite={false} />);
    expect(await screen.findByText('Weld seam')).toBeInTheDocument();
    expect(screen.getByText(/312 items/)).toBeInTheDocument();
    const user = userEvent.setup();
    await user.type(screen.getByRole('searchbox', { name: 'Search by item code or name' }), 'black sand');
    expect(api.listPage).not.toHaveBeenCalledWith('p1', 0, 0, 'black sand'); // not before the pause
    await waitFor(() => expect(api.listPage).toHaveBeenCalledWith('p1', 0, 0, 'black sand'));
    expect(await screen.findByText('1 of 312 items match · showing 1–1')).toBeInTheDocument();
    expect(screen.queryByText('Weld seam')).not.toBeInTheDocument();
    expect(screen.getAllByText('B-2').length).toBeGreaterThan(0);
    await user.clear(screen.getByRole('searchbox', { name: 'Search by item code or name' }));
    expect(await screen.findByText('Weld seam')).toBeInTheDocument();
    expect(api.listPage).toHaveBeenLastCalledWith('p1', 0, 0, '');
  });

  it('shows the no-match line with the text kept, and Clear search restores the list', async () => {
    api.listPage.mockImplementation(async (_p: string, _i: number, _r: number, search: string) => (search ? page([], [], 0) : page([weld], [], 3)));
    render(<RateCatalogue projectId="p1" currency="USD" canWrite={false} />);
    const user = userEvent.setup();
    await user.type(await screen.findByRole('searchbox', { name: 'Search by item code or name' }), 'zzz');
    expect(await screen.findByText('No item for “zzz”')).toBeInTheDocument();
    expect(screen.getByRole('searchbox', { name: 'Search by item code or name' })).toHaveValue('zzz');
    await user.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(await screen.findByText('Weld seam')).toBeInTheDocument();
    expect(screen.getByRole('searchbox', { name: 'Search by item code or name' })).toHaveValue('');
  });

  it('never lets a slow answer for an old search text replace the newer one', async () => {
    let releaseOld: (value: unknown) => void = () => undefined;
    api.listPage.mockImplementation((_p: string, _i: number, _r: number, search: string) => {
      if (search === 'we') return new Promise((resolve) => { releaseOld = resolve; });
      if (search === 'wel') return Promise.resolve(page([weld], [], 1));
      return Promise.resolve(page([weld, bare], [], 2));
    });
    render(<RateCatalogue projectId="p1" currency="USD" canWrite={false} />);
    const user = userEvent.setup();
    const box = await screen.findByRole('searchbox', { name: 'Search by item code or name' });
    await user.type(box, 'we');
    await waitFor(() => expect(api.listPage).toHaveBeenCalledWith('p1', 0, 0, 'we'));
    await user.type(box, 'l');
    await waitFor(() => expect(api.listPage).toHaveBeenCalledWith('p1', 0, 0, 'wel'));
    await waitFor(() => expect(screen.queryByText('Black sand')).not.toBeInTheDocument());
    await act(async () => { releaseOld(page([weld, bare], [], 2)); });
    expect(screen.queryByText('Black sand')).not.toBeInTheDocument();
    expect(screen.getByText('1 of 2 items match · showing 1–1')).toBeInTheDocument();
  });

  it('keeps the old rows, dimmed, while a new search is read', async () => {
    api.listPage.mockImplementation((_p: string, _i: number, _r: number, search: string) => (search ? new Promise(() => undefined) : Promise.resolve(page([weld], [], 1))));
    render(<RateCatalogue projectId="p1" currency="USD" canWrite={false} />);
    await userEvent.type(await screen.findByRole('searchbox', { name: 'Search by item code or name' }), 'w');
    expect(await screen.findByText('Searching…')).toBeInTheDocument();
    expect(screen.getByRole('table')).toHaveTextContent('Weld seam'); // the word is split by the highlight
    expect(screen.getByRole('table').closest('[aria-busy="true"]')).not.toBeNull();
  });

  it('keeps the search text when the read fails', async () => {
    api.listPage.mockImplementation(async (_p: string, _i: number, _r: number, search: string) => { if (search) throw new Error('offline'); return page([weld], [], 1); });
    render(<RateCatalogue projectId="p1" currency="USD" canWrite={false} />);
    await userEvent.type(await screen.findByRole('searchbox', { name: 'Search by item code or name' }), 'x');
    expect(await screen.findByText('Rates could not be loaded.')).toBeInTheDocument();
    expect(screen.getByRole('searchbox', { name: 'Search by item code or name' })).toHaveValue('x');
  });

  it('on the older-rates page marks a rate old only when a newer started rate of the same location is loaded', async () => {
    const rate = (variant: string, effective_from: string) => ({ item_id: 'i', variant_id: variant, rate: 100, effective_from });
    // Remote has many rates (this window holds its 3rd to 5th newest); Coastal has one old rate that is still the valid one.
    api.listPage.mockImplementation(async (_p: string, _i: number, ratePage: number) => page([weld], ratePage === 0
      ? [rate('v1', '2026-05-01')]
      : [rate('v1', '2025-03-01'), rate('v1', '2025-02-01'), rate('v1', '2025-01-01'), rate('v2', '2020-01-01')], 1, ['i']));
    render(<RateCatalogue projectId="p1" currency="USD" canWrite={false} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Older rates' }));
    await waitFor(() => expect(api.listPage).toHaveBeenCalledWith('p1', 0, 1, ''));
    const lines = await screen.findAllByTestId('rate-line');
    expect(lines).toHaveLength(4);
    // newest first: v1 2025-03 (newest loaded, no label), v1 2025-02 (old), v1 2025-01 (old), v2 2020 (only rate: no label)
    expect(within(lines[0]).queryByText('Old')).not.toBeInTheDocument();
    expect(within(lines[1]).getByText('Old')).toBeInTheDocument();
    expect(within(lines[2]).getByText('Old')).toBeInTheDocument();
    expect(within(lines[3]).queryByText('Old')).not.toBeInTheDocument();
  });

  it('returns to page 1 when the text is cleared, not to the page the person was on before typing', async () => {
    const user = userEvent.setup();
    api.listPage.mockImplementation(async (_p: string, itemPage: number, _r: number, search: string) => ({ ...page([weld], [], search ? 1 : 60), hasMoreItems: !search }));
    render(<RateCatalogue projectId="p1" currency="USD" canWrite={false} />);
    await user.click(await screen.findByRole('button', { name: 'Page 3' }));
    await waitFor(() => expect(api.listPage).toHaveBeenCalledWith('p1', 2, 0, ''));
    const box = screen.getByRole('searchbox', { name: 'Search by item code or name' });
    await user.type(box, 'w');
    await waitFor(() => expect(api.listPage).toHaveBeenCalledWith('p1', 0, 0, 'w'));
    await user.clear(box);
    await waitFor(() => expect(api.listPage).toHaveBeenLastCalledWith('p1', 0, 0, ''));
    expect(api.listPage).not.toHaveBeenCalledWith('p1', 2, 0, 'w');
  });

  it('keeps one line per rate and the count under the search field, with the name in normal weight', async () => {
    api.listPage.mockResolvedValue(page([weld], [{ item_id: 'i', variant_id: 'v1', rate: 150, effective_from: '2026-03-01' }], 312));
    render(<RateCatalogue projectId="p1" currency="USD" canWrite={false} />);
    const line = await screen.findByTestId('rate-line');
    expect(line.children).toHaveLength(3); // location, rate, date: one line, laid out in a row
    expect(line.className).toContain('grid-cols');
    const count = screen.getByText('312 items · showing 1–1');
    expect(count.compareDocumentPosition(screen.getByRole('table')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText('Weld seam').className).toContain('font-normal');
  });

  it('offers the older rates only for an item that holds more than 10 rates, and asks for the next window of rates', async () => {
    const many = Array.from({ length: 10 }, (_, k) => ({ item_id: 'i', variant_id: 'v1', rate: 100 + k, effective_from: `2026-0${(k % 9) + 1}-${10 + k}` }));
    api.listPage.mockImplementation(async (_p: string, _i: number, ratePage: number) => page([weld, bare], ratePage === 0 ? many : [{ item_id: 'i', variant_id: 'v1', rate: 90, effective_from: '2025-01-01' }], 2, ratePage === 0 ? ['i'] : []));
    render(<RateCatalogue projectId="p1" currency="USD" canWrite={false} />);
    expect(await screen.findAllByTestId('rate-line')).toHaveLength(10);
    expect(screen.getAllByRole('button', { name: 'Older rates' })).toHaveLength(1); // the item with 10 or fewer rates has none
    await userEvent.click(screen.getByRole('button', { name: 'Older rates' }));
    await waitFor(() => expect(api.listPage).toHaveBeenCalledWith('p1', 0, 1, ''));
    expect(await screen.findAllByTestId('rate-line')).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Older rates' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Newest rates' })).toBeInTheDocument();
  });
});

describe('Rate catalogue: only the current record stays (#2989)', () => {
  const page = (name: string, total = 1) => ({ ...EMPTY, items: [{ id: name, item_code: name, description: `Item of ${name}`, unit: 'm' }], total });
  beforeEach(() => { vi.clearAllMocks(); api.listVariants.mockResolvedValue([{ id: 'v', name: 'Remote', is_default: true }]); });

  it('drops the slow answer of the old project that arrives after the fast one', async () => {
    let answerOld!: (value: unknown) => void;
    api.listPage.mockImplementation((project: string) => (project === 'old' ? new Promise((resolve) => { answerOld = resolve; }) : Promise.resolve(page('current'))));
    const view = render(<RateCatalogue projectId="old" currency="USD" canWrite={false} />);
    view.rerender(<RateCatalogue projectId="current" currency="USD" canWrite={false} />);
    expect(await screen.findByText('Item of current')).toBeInTheDocument();
    await act(async () => { answerOld(page('old')); });
    expect(screen.getByText('Item of current')).toBeInTheDocument();
    expect(screen.queryByText('Item of old')).not.toBeInTheDocument();
  });

  it('reads the current project again when a save for the old project ends late', async () => {
    let endSave!: () => void;
    api.addVariants.mockImplementation(() => new Promise<void>((resolve) => { endSave = resolve; }));
    api.listPage.mockImplementation(async (project: string) => page(project));
    const view = render(<RateCatalogue projectId="old" currency="USD" canWrite />);
    expect(await screen.findByText('Item of old')).toBeInTheDocument();
    await userEvent.type(screen.getByRole('textbox', { name: 'New location' }), 'Site');
    await userEvent.click(screen.getByRole('button', { name: 'Add location' }));
    view.rerender(<RateCatalogue projectId="current" currency="USD" canWrite />);
    expect(await screen.findByText('Item of current')).toBeInTheDocument();
    await act(async () => { endSave(); });
    expect(screen.getByText('Item of current')).toBeInTheDocument();
    expect(screen.queryByText('Item of old')).not.toBeInTheDocument();
  });
});
