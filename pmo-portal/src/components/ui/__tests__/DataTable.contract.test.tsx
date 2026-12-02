/**
 * Issue #3340 — the shared table's contract, run against BOTH desktop bodies it supports:
 * `table` (the hand-built table, the default) and `grid` (`engine="grid"`, the vendored
 * library grid on TanStack Table v9). Everything below renders the shipped `DataTable` —
 * no copies of its logic — so any replacement of the table's inside keeps what earlier
 * fixes bought (#2102's one-write-per-gesture persistence, the grid's Bahasa labels, the
 * 2 Dec fixes) instead of quietly regressing them.
 *
 * The i18n environment is an isolated instance running the APP's own init options
 * (`i18nInitOptions`) with the real catalogues, because the table resolves several keys
 * (`table.openRow`, `table.resizeColumn`) through the `common` fallback namespace — an
 * instance without that chain would certify English defaults the app never shows.
 */
import { useMemo, useState, type ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createInstance } from 'i18next';
import { I18nextProvider, initReactI18next } from 'react-i18next';
import { AuthContext } from '@/src/auth/AuthContext';
import { i18nInitOptions } from '@/src/lib/i18n';
import { DataTable, type Column, type SortState } from '../DataTable';
import { cycleSort, sortTableRows } from '../dataTableSort';
import commonEn from '../../../../public/locales/en/common.json';
import commonId from '../../../../public/locales/id/common.json';
import projectsEn from '../../../../public/locales/en/projects.json';
import projectsId from '../../../../public/locales/id/projects.json';
import uiEn from '../../../../public/locales/en/ui.json';
import uiId from '../../../../public/locales/id/ui.json';

const ENGINES = ['table', 'grid'] as const;
type Engine = (typeof ENGINES)[number];
const USER = 'contract-user';
const widthsKey = (tableId: string) => `pmo.table.${tableId}.widths.v1:${USER}`;

const i18nTest = createInstance();
void i18nTest
  .use(initReactI18next)
  .init({
    // The app's own config (fallbackNS common, returnEmptyString false, …) with the real
    // catalogues — a re-typed subset would certify the test, not the app.
    ...i18nInitOptions('en', i18nTest),
    resources: {
      en: { common: commonEn, projects: projectsEn, ui: uiEn },
      id: { common: commonId, projects: projectsId, ui: uiId },
    },
  });

interface Row { id: string; name: string; phase: string; amount: number }
const rows: Row[] = [
  { id: 'r1', name: 'Alpha', phase: 'Design', amount: 200 },
  { id: 'r2', name: 'Beta', phase: 'Build', amount: 100 },
  { id: 'r3', name: 'Gamma', phase: 'Build', amount: 300 },
];
const columns: Column<Row>[] = [
  { key: 'name', header: 'Project', cell: (row) => row.name, size: 180, minSize: 120, maxSize: 240 },
  { key: 'amount', header: 'Amount', align: 'num', cell: (row) => row.amount, size: 100, minSize: 80, maxSize: 140, sortKey: 'amount_value' },
];

function desktopViewport() {
  vi.stubGlobal('matchMedia', vi.fn().mockImplementation((query: string) => ({
    matches: query.includes('min-width: 768px'), media: query, onchange: null,
    addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: vi.fn(),
  })));
}

const AUTH = { currentUser: { id: USER } } as never;
function withProviders(ui: ReactElement) {
  return (
    <I18nextProvider i18n={i18nTest}>
      <AuthContext.Provider value={AUTH}>{ui}</AuthContext.Provider>
    </I18nextProvider>
  );
}
function renderContract(ui: ReactElement) {
  const view = render(withProviders(ui));
  return { ...view, rerender: (next: ReactElement) => view.rerender(withProviders(next)) };
}

/** The rendered order of the body rows, read the way a person does: first column top to bottom. */
function displayedOrder(): string[] {
  return screen.getAllByRole('row').slice(1)
    .map((row) => within(row).getAllByRole('cell')[0]?.textContent ?? '');
}

/** A page holding the sort state and applying it with the shipped helpers — what an uncontrolled
 *  consumer gets and what a controlled one (server-side sort) implements. */
function SortHarness({ engine, onSorted }: { engine: Engine; onSorted: (event: string | SortState | undefined) => void }) {
  const [sort, setSort] = useState<SortState | undefined>();
  const shown = useMemo(() => sortTableRows(rows, columns, sort), [sort]);
  return (
    <DataTable<Row>
      engine={engine}
      rows={shown}
      columns={columns}
      rowKey={(row) => row.id}
      sort={sort}
      onSort={(key) => { onSorted(key); setSort((current) => cycleSort(current, key)); }}
      onSortChange={(next) => { onSorted(next); setSort(next); }}
    />
  );
}

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  await act(async () => { await i18nTest.changeLanguage('en'); });
});

describe.each(ENGINES)('DataTable contract (%s engine)', (engine) => {
  it('writes a dragged column’s widths to storage exactly once, on release; a keyboard step writes once; a fresh mount reads them back', () => {
    desktopViewport();
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    const tableId = `contract-${engine}-resize`;
    const { unmount } = renderContract(
      <DataTable<Row> engine={engine} rows={rows} columns={columns} rowKey={(row) => row.id} tableId={tableId} />,
    );

    // A drag of many pointer moves persists NOTHING while it moves…
    const handle = screen.getByRole('separator', { name: 'Resize Project column' });
    fireEvent.mouseDown(handle, { button: 0, clientX: 100 });
    for (let x = 101; x <= 130; x += 1) fireEvent.mouseMove(document, { clientX: x });
    expect(setItem.mock.calls.filter(([key]) => key === widthsKey(tableId))).toHaveLength(0);
    // …and ONE write when it releases (180px + 30px, inside the column's bounds).
    fireEvent.mouseUp(document, { clientX: 130 });
    const writes = setItem.mock.calls.filter(([key]) => key === widthsKey(tableId));
    expect(writes).toHaveLength(1);
    const saved = JSON.parse(writes[0]![1] as string) as Record<string, number>;
    expect(saved.name).toBe(210);

    // A keyboard step is one discrete gesture: exactly one more write (100px + 16px).
    fireEvent.keyDown(screen.getByRole('separator', { name: 'Resize Amount column' }), { key: 'ArrowRight' });
    expect(setItem.mock.calls.filter(([key]) => key === widthsKey(tableId))).toHaveLength(2);

    // A fresh mount reads the saved widths back.
    unmount();
    renderContract(
      <DataTable<Row> engine={engine} rows={rows} columns={columns} rowKey={(row) => row.id} tableId={tableId} />,
    );
    expect(screen.getByRole('separator', { name: 'Resize Project column' })).toHaveAttribute('aria-valuenow', '210');
    expect(screen.getByRole('separator', { name: 'Resize Amount column' })).toHaveAttribute('aria-valuenow', '116');
  });

  it('renders Bahasa with no English default string in headers, sort controls, the group toggle or the resize handle’s name', async () => {
    desktopViewport();
    await act(async () => { await i18nTest.changeLanguage('id'); });
    renderContract(
      <DataTable<Row> engine={engine} rows={rows} columns={columns} rowKey={(row) => row.id} groupBy={(row) => row.phase} />,
    );

    // Every built-in label the two engines carry. If the label wiring is lost (the grid's i18n
    // prop, the fallback chain behind the table's t() calls), one of these renders and fails.
    const englishDefaults = [
      'Asc', 'Desc', 'Sort ascending', 'Sort descending',
      'Pin to left', 'Pin to right', 'Move to left', 'Move to right',
      'Columns', 'Toggle Columns', 'Unpin Project column', 'Unpin Amount column',
      'Resize Project column', 'Resize Amount column',
      'Expand row', 'Collapse row', 'Expand group', 'Collapse group',
      'Select row', 'Select all', 'Select all rows', 'Actions',
      'Loading...', 'No data available', 'All records loaded', 'Nothing here yet',
    ];
    for (const label of englishDefaults) {
      expect(screen.queryByText(label)).toBeNull();
      expect(screen.queryByTitle(label)).toBeNull();
      expect(screen.queryByRole('button', { name: label })).toBeNull();
      expect(screen.queryByRole('separator', { name: label })).toBeNull();
      expect(screen.queryByRole('columnheader', { name: label })).toBeNull();
    }

    // The resize handle speaks the viewer's language — through the grid's own label set
    // (`ui`) on the grid, through the `common` fallback chain on the hand-built table.
    expect(screen.getByRole('separator', {
      name: engine === 'grid' ? 'Ubah lebar kolom Project' : 'Ubah ukuran kolom Project',
    })).toBeInTheDocument();

    // The group toggle: the caller's label and count, with the grid's built-in title in Bahasa.
    const design = screen.getByRole('button', { name: /Design/ });
    expect(design).toHaveAttribute('aria-expanded', 'true');
    if (engine === 'grid') expect(design).toHaveAttribute('title', 'Tutup grup');
  });

  it('sorts from a header click, reporting the column’s sort key, and reverses on the second click', async () => {
    desktopViewport();
    const user = userEvent.setup();
    const events: Array<string | SortState | undefined> = [];
    renderContract(<SortHarness engine={engine} onSorted={(event) => events.push(event)} />);

    await user.click(within(screen.getByRole('columnheader', { name: /Amount/ })).getByRole('button'));
    expect(events).toEqual(engine === 'grid'
      ? [{ key: 'amount_value', dir: 'asc' }]
      : ['amount_value']);
    expect(displayedOrder()).toEqual(['Beta', 'Alpha', 'Gamma']);

    await user.click(within(screen.getByRole('columnheader', { name: /Amount/ })).getByRole('button'));
    expect(events).toEqual(engine === 'grid'
      ? [{ key: 'amount_value', dir: 'asc' }, { key: 'amount_value', dir: 'desc' }]
      : ['amount_value', 'amount_value']);
    expect(displayedOrder()).toEqual(['Gamma', 'Alpha', 'Beta']);
  });

  it('removes a hidden column and restores it when it is shown again', () => {
    desktopViewport();
    const tableProps = { engine, rows, columns, rowKey: (row: Row) => row.id } as const;
    const view = renderContract(
      <DataTable<Row> {...tableProps} hiddenColumns={new Set(['amount'])} />,
    );
    expect(screen.queryByRole('columnheader', { name: /Amount/ })).not.toBeInTheDocument();
    expect(screen.queryByText('300')).not.toBeInTheDocument();

    view.rerender(<DataTable<Row> {...tableProps} hiddenColumns={new Set()} />);
    expect(screen.getByRole('columnheader', { name: /Amount/ })).toBeInTheDocument();
    expect(screen.getByText('300')).toBeInTheDocument();
  });

  it('renders group rows with their label and count, and collapsing hides the group’s rows', async () => {
    desktopViewport();
    const user = userEvent.setup();
    renderContract(
      <DataTable<Row> engine={engine} rows={rows} columns={columns} rowKey={(row) => row.id} groupBy={(row) => row.phase} />,
    );

    const design = screen.getByRole('button', { name: /Design/ });
    expect(design).toHaveAttribute('aria-expanded', 'true');
    expect(design.textContent).toContain('1');
    const build = screen.getByRole('button', { name: /Build/ });
    expect(build).toHaveAttribute('aria-expanded', 'true');
    expect(build.textContent).toContain('2');
    expect(screen.getByText('Beta')).toBeInTheDocument();

    await user.click(build);
    expect(build).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('Beta')).not.toBeInTheDocument();
    expect(screen.queryByText('Gamma')).not.toBeInTheDocument();
    expect(screen.getByText('Alpha')).toBeInTheDocument();
  });

  it('activates a clicked row, and never a row whose accessible label is empty', async () => {
    desktopViewport();
    const user = userEvent.setup();
    const onActivate = vi.fn();
    renderContract(
      <DataTable<Row>
        engine={engine}
        rows={rows}
        columns={columns}
        rowKey={(row) => row.id}
        onActivate={onActivate}
        rowLabel={(row) => (row.id === 'r3' ? '' : `Open ${row.name}`)}
      />,
    );

    await user.click(screen.getByText('200'));
    expect(onActivate).toHaveBeenCalledTimes(1);
    expect(onActivate).toHaveBeenLastCalledWith(rows[0]);

    // r3 answers '' for its label: it opens neither from a click nor a control.
    await user.click(screen.getByText('300'));
    expect(onActivate).toHaveBeenCalledTimes(1);
    expect(onActivate).not.toHaveBeenLastCalledWith(rows[2]);
    expect(screen.queryByRole('button', { name: 'Open Gamma' })).not.toBeInTheDocument();
  });

  it('keeps the pager the caller renders below still present, after the table', () => {
    desktopViewport();
    renderContract(
      <>
        <DataTable<Row> engine={engine} rows={rows} columns={columns} rowKey={(row) => row.id} />
        <footer data-testid="contract-footer">Pager the caller renders</footer>
      </>,
    );

    const tableEl = screen.getByRole('table');
    const footer = screen.getByTestId('contract-footer');
    expect(tableEl.compareDocumentPosition(footer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe.each(ENGINES)('DataTable contract, a parent re-render with the same data (%s engine)', (engine) => {
  // it.fails is deliberate and must stay until the engine actually skips: the hand-built table's
  // row/body memo (#2102) repaints nothing on a parent pass; the library grid repaints every row
  // (observed on this base: 12 cell renders for 3 rows × 2 cells — every cell, on every parent pass).
  const repaintCase = engine === 'grid' ? it.fails : it;
  repaintCase('re-renders no row', () => {
    desktopViewport();
    const record: string[] = [];
    const countingColumns: Column<Row>[] = [
      { key: 'name', header: 'Project', cell: (row) => { record.push(row.id); return row.name; }, size: 180 },
      { key: 'amount', header: 'Amount', align: 'num', cell: (row) => { record.push(`${row.id}$`); return row.amount; }, size: 100 },
    ];
    const view = renderContract(
      <DataTable<Row> engine={engine} rows={rows} columns={countingColumns} rowKey={(row) => row.id} />,
    );
    expect(record.length).toBeGreaterThan(0); // mounted and painted
    record.length = 0;

    view.rerender(
      <DataTable<Row> engine={engine} rows={rows} columns={countingColumns} rowKey={(row) => row.id} />,
    );
    expect(record).toEqual([]);
  });
});
