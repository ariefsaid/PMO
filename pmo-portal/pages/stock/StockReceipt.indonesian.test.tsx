/** #2445: the receipt form and the shared "Showing x of y" lines, rendered in Indonesian, show no English text. */
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import i18next from 'i18next';
import { pickOption } from '@/src/test/pickCombobox';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { FilterBar } from '@/src/components/blocks/FilterBar';
import { ListPage } from '@/src/components/templates/ListPage';
import { DataTable, type Column } from '@/src/components/templates/table/DataTable';
import { AutoPagedDataTable } from '@/src/components/templates/table/AutoPagedDataTable';
import { PaginationFooter, WindowPaginationFooter } from '@/src/components/templates/table/PaginationFooter';
import { setActiveLocale } from '@/src/lib/locale/activeLocale';

const { master, documents, project, receiving } = vi.hoisted(() => ({
  master: { listUnits: vi.fn(), listItems: vi.fn(), listWarehouses: vi.fn(), listKeepers: vi.fn() },
  documents: { create: vi.fn(), issuableWorkItems: vi.fn(), issueLines: vi.fn(), issueLinesPage: vi.fn() },
  project: { list: vi.fn(), searchPickerOptions: vi.fn(), getWithRefs: vi.fn(), identitiesByIds: vi.fn() },
  receiving: { enabled: vi.fn(), setEnabled: vi.fn() },
}));
vi.mock('@/src/lib/repositories', () => ({ repositories: { stock: { master, documents }, project } }));
vi.mock('@/src/lib/repositories/orderReceiving', () => ({ orderReceivingRepository: receiving }));
vi.mock('@/src/hooks/useOrgFxContext', () => ({ useOrgFxContext: () => ({ data: { currency: 'IDR', timezone: 'UTC' }, isPlaceholderData: false, isError: false, refetch: vi.fn() }) }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'me', org_id: 'org-1' } }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Admin', effectiveRole: 'Admin' }) }));
vi.mock('@/src/hooks/useStockSiteWork', () => ({ useStockTags: () => ({ data: [] }) }));
vi.mock('@/src/hooks/useFxOrgDay', () => ({ useFxOrgDay: () => ({ day: '2026-11-01' }) }));

import StockNewEntry from './StockNewEntry';

type Language = 'en' | 'id';
type Catalogue = Record<string, unknown>;
const catalogues = import.meta.glob<Catalogue>('/public/locales/{en,id}/*.json', { eager: true, import: 'default' });

// Organisation data is shown as typed, so its words mean nothing here: they use letters no catalogue uses.
const WAREHOUSE = { id: 'w1', code: 'QZX-1', name: 'Qzxwarehouse', kind: 'site', project_id: null, archived_at: null };
const ITEM = { id: 'i1', code: 'QZX-2', name: 'Qzxitem', unit_id: 'u1', archived_at: null, needs_quality_check: true, tag_id: null };
const isData = (word: string) => /^(qzx|idr$)/.test(word);

/** Words that are correct in both languages: "Rows per page" is "Baris per halaman". */
const SHARED_WORDS = new Set(['per']);

/** Every text a person can read or hear on the page: text nodes, names, descriptions, placeholders and titles. */
function shownTexts(): string[] {
  const out: string[] = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) out.push(walker.currentNode.textContent ?? '');
  for (const el of document.body.querySelectorAll('*')) {
    for (const name of ['aria-label', 'aria-description', 'aria-valuetext', 'placeholder', 'title', 'alt']) {
      const value = el.getAttribute(name);
      if (value) out.push(value);
    }
  }
  return out.map((text) => text.trim()).filter((text) => /\p{L}/u.test(text));
}
const wordsOf = (texts: string[]) => new Set(texts.flatMap((text) => text.toLowerCase().match(/\p{L}{2,}/gu) ?? []));

/**
 * Show the same screen in both languages. A word on the Indonesian screen that is also on the English one was not
 * translated: a missing key falls back to its English default, and fixed text does not change at all.
 */
async function untranslated(show: (language: Language) => Promise<unknown> | unknown): Promise<string[]> {
  const words = {} as Record<Language, Set<string>>;
  for (const language of ['en', 'id'] as const) {
    await i18next.changeLanguage(language);
    setActiveLocale({ locale: language, numberLocale: language === 'id' ? 'id-ID' : 'en-US', timezone: 'Asia/Jakarta' });
    await show(language);
    words[language] = wordsOf(shownTexts());
    expect(words[language].size, `the ${language} screen shows text`).toBeGreaterThan(0);
    cleanup();
  }
  return [...words.id].filter((word) => words.en.has(word) && !isData(word) && !SHARED_WORDS.has(word));
}

beforeAll(() => {
  for (const [path, words] of Object.entries(catalogues)) {
    const [, language, namespace] = path.match(/locales\/(en|id)\/(.+)\.json$/)!;
    i18next.addResourceBundle(language, namespace, words, true, true);
  }
});
beforeEach(() => {
  vi.clearAllMocks();
  receiving.enabled.mockResolvedValue(false);
  master.listUnits.mockResolvedValue([{ id: 'u1', code: 'bag', name: 'Bag', whole_only: true, archived_at: null }]);
  master.listItems.mockResolvedValue([ITEM]);
  master.listWarehouses.mockResolvedValue([WAREHOUSE]);
  master.listKeepers.mockResolvedValue([{ warehouse_id: 'w1', user_id: 'me', org_id: 'org-1' }]);
  project.searchPickerOptions.mockResolvedValue({ rows: [], hasMore: false });
  project.identitiesByIds.mockResolvedValue([]);
  documents.issuableWorkItems.mockResolvedValue([]);
  documents.issueLines.mockResolvedValue([]);
  documents.issueLinesPage.mockResolvedValue({ rows: [], hasMore: false, nextCursor: null });
});
afterEach(async () => { await i18next.changeLanguage('en'); });

const L = {
  en: { warehouse: /^Warehouse/, item: /^Item/, quantity: /^Quantity/, cost: /^Unit cost/, passed: /^Passed/, rejected: /^Rejected/, receive: /^Receive 1 item$/ },
  id: { warehouse: /^Gudang/, item: /^Barang/, quantity: /^Kuantitas/, cost: /^Biaya satuan/, passed: /^Lulus/, rejected: /^Ditolak/, receive: /^Terima 1 barang$/ },
} as const;

async function openReceipt(language: Language) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ToastProvider>
        <MemoryRouter initialEntries={['/stock/new/receive']}>
          <Routes><Route path="/stock/new/:kind" element={<StockNewEntry />} /></Routes>
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
  await screen.findByRole('combobox', { name: L[language].warehouse });
  await screen.findByRole('combobox', { name: L[language].item });
}
async function fillReceipt(language: Language, passed: string, rejected: string) {
  await openReceipt(language);
  await pickOption(screen.findByRole('combobox', { name: L[language].warehouse }), /Qzxwarehouse/);
  await pickOption(screen.findByRole('combobox', { name: L[language].item }), /Qzxitem/);
  await userEvent.type(screen.getByLabelText(L[language].quantity), '10');
  await userEvent.type(screen.getByLabelText(L[language].cost), '25');
  await userEvent.type(screen.getByLabelText(L[language].passed), passed);
  await userEvent.type(screen.getByLabelText(L[language].rejected), rejected);
}

describe('#2445 the receipt form in Indonesian', () => {
  it('shows no English on the empty form, with what is still missing', async () => {
    expect(await untranslated(openReceipt)).toEqual([]);
  });

  it('shows no English while a warehouse and an item are being chosen', async () => {
    expect(await untranslated(async (language) => {
      await openReceipt(language);
      await userEvent.click(screen.getByRole('combobox', { name: L[language].item }));
      await screen.findByRole('option', { name: /Qzxitem/ });
    })).toEqual([]);
  });

  it('shows no English on a filled line with its unit, its quality check and the errors of a refused save', async () => {
    expect(await untranslated(async (language) => {
      await fillReceipt(language, '8', '2');
      await userEvent.click(screen.getByRole('button', { name: L[language].receive }));
      // The reason for the rejected part is missing, so the form asks for it.
      await waitFor(() => expect(document.querySelector('[aria-invalid="true"]')).not.toBeNull());
    })).toEqual([]);
  });

  it('shows no English when passed and rejected do not add up', async () => {
    expect(await untranslated(async (language) => {
      await fillReceipt(language, '8', '1');
      await userEvent.click(screen.getByRole('button', { name: L[language].receive }));
      await waitFor(() => expect(document.querySelector('[aria-invalid="true"]')).not.toBeNull());
    })).toEqual([]);
  });

  it('shows no English in the question asked before the receipt is posted', async () => {
    expect(await untranslated(async (language) => {
      await fillReceipt(language, '10', '0');
      await userEvent.click(screen.getByRole('button', { name: L[language].receive }));
      await screen.findByRole('dialog');
    })).toEqual([]);
  });
});

describe('#2445 the "Showing x of y" line in Indonesian', () => {
  const columns: Column<{ id: string }>[] = [{ key: 'id', header: 'Qzxcolumn', cell: (row) => row.id }];
  const rows = Array.from({ length: 20 }, (_, i) => ({ id: `Qzx ${i}` }));
  const noop = () => undefined;
  const lines: [name: string, line: React.ReactElement, indonesian: string][] = [
    ['the table footer', <PaginationFooter pagination={{ page: 2, pageSize: 50, onPageChange: noop, onPageSizeChange: noop }} total={1205} shown={50} />, 'Menampilkan 51-100 dari 1.205'],
    ['the footer of a list whose total is unknown', <WindowPaginationFooter page={1} pageSize={50} shown={50} hasMore onPageChange={noop} />, 'Menampilkan 1 sampai 50 · 50 dimuat, masih ada lainnya'],
    ['the filter bar', <FilterBar searchKey="q" searchLabel="Qzxsearch" filters={[]} values={{ q: 'Qzx' }} onChange={noop} onClear={noop} shown={20} total={41} />, 'Menampilkan 20 dari 41'],
    ['a table that loads more rows', <DataTable rows={rows} columns={columns} rowKey={(row) => row.id} total={41} hasMore onLoadMore={noop} loadMoreLabel="Qzxmore" />, 'Menampilkan 20 dari 41'],
    ['a table that pages through loaded rows', <MemoryRouter><AutoPagedDataTable rows={rows} columns={columns} rowKey={(row) => row.id} hasMore onLoadMore={noop} /></MemoryRouter>, 'Menampilkan 1 sampai 20 dari 20 yang dimuat'],
    ['the list page', <MemoryRouter><ListPage title="Qzxtitle" forceFrame showing={{ shown: 20, total: 41 }}><p>Qzx</p></ListPage></MemoryRouter>, 'Menampilkan 20 dari 41'],
  ];

  it.each(lines)('%s shows no English', async (_name, line, indonesian) => {
    expect(await untranslated((language) => {
      render(line);
      if (language === 'id') expect(screen.getByText(indonesian)).toBeInTheDocument();
    })).toEqual([]);
  });
});

it('the check itself finds an untranslated label', async () => {
  expect(await untranslated((language) => { render(<p>{language === 'id' ? 'Jumlah (Bag)' : 'Quantity (Bag)'}</p>); })).toEqual(['bag']);
});
