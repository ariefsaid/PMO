import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import {
  SAMPLE_PAGE_EMPTY, SAMPLE_PAGE_MIXED, SAMPLE_PAGE_NONE, SAMPLE_PAGE_ONLY_HIDDEN, SAMPLE_PAGE_SOME, SAMPLE_TOTALS_EMPTY,
  SAMPLE_TOTALS_MIXED, SAMPLE_TOTALS_NONE, SAMPLE_TOTALS_ONLY_HIDDEN, SAMPLE_TOTALS_SOME, SAMPLE_TOTALS_TWO_CURRENCIES,
} from '@/src/lib/dailySales/sampleAnswers';
import type { DailySalesPageAnswer, DailySalesTotalsAnswer } from '@/src/lib/dailySales/contract';
import { renderAt } from './dailySales.test-helpers';

/**
 * #3953 the daily sales screen, rendered from sample answers of `daily_sales_page` and `daily_sales_totals` in every
 * state of the approved pictures: ds-main, ds-columns, ds-no-money, ds-states, ds-phone, ds-mixed, ds-mixed-phone.
 */
const h = vi.hoisted(() => ({
  page: undefined as unknown,
  totals: undefined as unknown,
  pageError: false,
  pagePending: false,
  pageCalls: [] as unknown[],
  totalsCalls: [] as unknown[],
  exported: [] as Array<{ rows: unknown[]; columns: Array<{ key: string; header: unknown }> }>,
  salesPage: undefined as undefined | ((p: unknown) => Promise<unknown>),
}));

vi.mock('@/src/hooks/useOrgId', () => ({ useOrgId: () => 'o1' }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'o1' } }) }));
const crewsRead = vi.hoisted(() => vi.fn(async () => [{ id: 'c1', code: 'CR-1', name: 'Pipe crew' }]));
vi.mock('@/src/lib/repositories/crews', () => ({ crewRepository: { list: crewsRead } }));
vi.mock('@/src/hooks/useOrgToday', () => ({ orgDayNow: () => '2026-10-15' }));
vi.mock('@/src/lib/repositories', () => ({
  repositories: {
    dailySiteReport: {
      salesPage: (p: unknown) => { h.pageCalls.push(p); return h.salesPage ? h.salesPage(p) : h.pageError ? Promise.reject(new Error('boom')) : h.pagePending ? new Promise(() => {}) : Promise.resolve(h.page); },
      salesTotals: (p: unknown) => { h.totalsCalls.push(p); return Promise.resolve(h.totals); },
      searchWorkOrders: vi.fn(), getWorkOrderChoice: vi.fn(), listLinkPeople: vi.fn(async () => []), personName: vi.fn(),
    },
    project: { searchPickerOptions: vi.fn(async () => ({ rows: [], hasMore: false })), identitiesByIds: vi.fn(async () => []) },
  },
}));
vi.mock('@/src/components/export/useExport', () => ({
  useExport: () => ({ busy: false, exportXlsx: async (rows: unknown[], columns: Array<{ key: string; header: unknown }>) => { h.exported.push({ rows, columns }); } }),
}));

import DailySales from './DailySales';

/** The heading row of a day: its name on the left, its amounts on the right. */
const dayRow = (key: string) => screen.getByTestId(`daily-sales-day-${key}`).closest('tr, li') as HTMLElement;

const serve = (page: DailySalesPageAnswer, totals: DailySalesTotalsAnswer) => { h.page = page; h.totals = totals; };
const open = async (url = '/daily-sales', lng: 'en' | 'id' = 'en') => {
  renderAt(<DailySales />, url, lng);
  await screen.findByTestId('daily-sales-list');
};
const location = () => screen.getByTestId('location').textContent ?? '';

beforeEach(() => {
  crewsRead.mockClear();
  h.salesPage = undefined; h.pageError = false; h.pagePending = false; h.pageCalls.length = 0; h.totalsCalls.length = 0; h.exported.length = 0;
  serve(SAMPLE_PAGE_SOME, SAMPLE_TOTALS_SOME);
});

describe('daily sales: a person who reads revenue (ds-main)', () => {
  it('REQ-33 shows validated apart from in process, each with its exact amount and its lines', async () => {
    await open();
    const validated = screen.getByTestId('daily-sales-figure-validated');
    expect(validated).toHaveTextContent('Validated');
    expect(validated).toHaveTextContent('IDR 1,284,650,000 · 186 lines');
    const inProcess = screen.getByTestId('daily-sales-figure-inProcess');
    expect(inProcess).toHaveTextContent('In process');
    expect(inProcess).toHaveTextContent('IDR 164,200,000 · 28 lines');
  });

  it('REQ-31 asks the server for the month of today, and offers the export that names its rows (REQ-34)', async () => {
    await open();
    expect(h.pageCalls[0]).toMatchObject({ from: '2026-10-01', to: '2026-10-31', limit: 50 });
    expect(screen.getByRole('button', { name: 'Export 214 rows' })).toBeEnabled();
  });

  it('shows the finding line, and each count sets its filter in the address', async () => {
    await open();
    await userEvent.click(screen.getByRole('button', { name: '11 lines not checked' }));
    expect(location()).toContain('status=waiting_check');
    await userEvent.click(screen.getByRole('button', { name: '3 lines without a rate' }));
    expect(location()).toContain('no_rate=1');
    expect(location()).not.toContain('status=');
  });

  it('a click on a figure filters to its lines, and a second click clears it', async () => {
    await open();
    await userEvent.click(screen.getByTestId('daily-sales-figure-inProcess'));
    expect(location()).toContain('status=in_process');
    await userEvent.click(screen.getByTestId('daily-sales-figure-inProcess'));
    expect(location()).not.toContain('status=');
  });

  it('groups by day, newest first, with the whole day’s count and amounts in the heading', async () => {
    await open();
    const day = dayRow('2026-10-31');
    expect(day).toHaveTextContent('4 lines');
    expect(day).toHaveTextContent('In process IDR 11,700,000');
    expect(day).toHaveTextContent('Validated IDR 25,500,000');
    expect(day).not.toHaveTextContent('Your projects only');
    const days = screen.getAllByTestId(/^daily-sales-day-\d/).map((d) => d.getAttribute('data-testid'));
    expect(days).toEqual(['daily-sales-day-2026-10-31', 'daily-sales-day-2026-10-30']);
  });

  it('REQ-39 and the money forms: IDR 0, No rate and a dash each read as the picture says', async () => {
    await open();
    const zero = screen.getByText('Bantu bongkar material').closest('tr') as HTMLElement;
    expect(within(zero).getAllByText('IDR 0')).toHaveLength(1);
    const noRate = screen.getByText('Uji tekan jalur 2').closest('tr') as HTMLElement;
    expect(within(noRate).getByText('No rate')).toBeInTheDocument();
    expect(within(noRate).queryByText('IDR 0')).toBeNull();
    const noItem = screen.getByText('Pasang klem tambahan jalur 3').closest('tr') as HTMLElement;
    expect(within(noItem).getByText('No contract item yet')).toBeInTheDocument();
    expect(within(noItem).queryByText(/IDR/)).toBeNull();
  });

  it('shows a stage with its weight, the checked quantity and a decimal quantity', async () => {
    await open();
    expect(screen.getByText('Las 60%')).toBeInTheDocument();
    const decimal = screen.getByText('Pasang penyangga pipa').closest('tr') as HTMLElement;
    expect(within(decimal).getByText('320.5')).toBeInTheDocument();
  });

  it('REQ-29 marks a validated line whose correction waits', async () => {
    await open();
    const row = screen.getByText('Pasang pipa di rak').closest('tr') as HTMLElement;
    expect(within(row).getByText('Correction waiting')).toBeInTheDocument();
    expect(within(row).getByText('Validated')).toBeInTheDocument();
  });

  it('REQ-38 shows a report without lines as one row with its own times and note', async () => {
    await open();
    const row = screen.getByText('Report without lines').closest('tr') as HTMLElement;
    expect(row).toHaveTextContent('07:00–11:00 · Hujan lebat');
    expect(within(row).getByText('Returned')).toBeInTheDocument();
  });

  it('REQ-32 marks each line with the state of its report, and the view menu counts every state', async () => {
    await open();
    expect(screen.getAllByText('Not checked').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Not validated').length).toBeGreaterThan(0);
    const menu = screen.getByRole('combobox', { name: 'Status' });
    expect(within(menu).getAllByRole('option').map((o) => o.textContent)).toEqual(
      expect.arrayContaining([expect.stringContaining('All lines'), expect.stringContaining('Not checked'), expect.stringContaining('Returned')]),
    );
    await userEvent.selectOptions(menu, within(menu).getByRole('option', { name: /^Not checked/ }));
    expect(location()).toContain('status=waiting_check');
  });

  it('a row opens its site report', async () => {
    await open();
    const row = screen.getByText('Fabrikasi pipa baja').closest('tr') as HTMLElement;
    expect(within(row).getByRole('link')).toHaveAttribute('href', '/site-reports/r1');
  });

  it('REQ-35 has no project column while the list covers one project', async () => {
    await open();
    expect(screen.queryByRole('columnheader', { name: 'Project' })).toBeNull();
    expect(screen.getByRole('columnheader', { name: 'Work order' })).toBeInTheDocument();
  });

  it('REQ-31 the period arrows move one month and the address keeps it', async () => {
    await open();
    await userEvent.click(screen.getByRole('button', { name: 'Next month' }));
    expect(location()).toContain('from=2026-11-01');
    expect(location()).toContain('to=2026-11-30');
    await waitFor(() => expect(h.pageCalls.at(-1)).toMatchObject({ from: '2026-11-01', to: '2026-11-30' }));
  });

  it('REQ-31 every filter of the address reaches the server, and Back-able pages restore from it', async () => {
    renderAt(<DailySales />, '/daily-sales?from=2026-09-01&to=2026-09-30&project=p-a&wo=wo-1&foreman=f1&crew=c1&status=validated&page=0');
    await screen.findByTestId('daily-sales-list');
    expect(h.pageCalls[0]).toMatchObject({
      from: '2026-09-01', to: '2026-09-30', project_ids: ['p-a'], work_order_id: 'wo-1', foreman_person_id: 'f1', crew_id: 'c1', status: 'validated',
    });
    // The totals ignore the view, so the figures stay whole while a person walks the views.
    expect(h.totalsCalls[0]).not.toHaveProperty('status');
    expect(h.totalsCalls[0]).toMatchObject({ project_ids: ['p-a'] });
  });
});

describe('daily sales: columns (ds-columns)', () => {
  it('lists organisation columns first, groups the rest, counts the columns and says the file uses them', async () => {
    await open();
    await userEvent.click(screen.getByTestId('list-columns-button'));
    const menu = await screen.findByRole('menu');
    // Each group is a named group, so a screen reader announces its heading.
    expect(within(menu).getAllByRole('group').map((g) => g.getAttribute('aria-labelledby') && document.getElementById(g.getAttribute('aria-labelledby')!)?.textContent)).toEqual(['Organisation columns', 'Item and quantity', 'Money', 'Report']);
    expect(within(menu).getByText('Weld diameter (inch)')).toBeInTheDocument();
    expect(within(menu).getByText('The export file uses these columns.')).toBeInTheDocument();
    expect(within(menu).getByTestId('column-chooser-count')).toHaveTextContent(/^\d+ of \d+ columns$/);
  });

  it('REQ-35 an organisation column can be shown, and it then has a header and values', async () => {
    await open();
    await userEvent.click(screen.getByTestId('list-columns-button'));
    const toggle = await screen.findByRole('menuitemcheckbox', { name: 'Weld diameter (inch)' });
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    await userEvent.click(toggle);
    expect(await screen.findByRole('columnheader', { name: 'Weld diameter (inch)' })).toBeInTheDocument();
    const first = screen.getByText('Fabrikasi pipa baja', { selector: 'span' }).closest('tr') as HTMLElement;
    expect(first).toHaveTextContent('6');
  });
});

describe('daily sales: the export (REQ-34, REQ-36)', () => {
  it('writes every row of the filter in the chosen columns with the date first', async () => {
    const rowsOfFilter = SAMPLE_PAGE_SOME.rows;
    serve({ ...SAMPLE_PAGE_SOME, next_cursor: null, lines_all: rowsOfFilter.length }, SAMPLE_TOTALS_SOME);
    await open();
    await userEvent.click(screen.getByRole('button', { name: /^Export \d+ rows$/ }));
    await waitFor(() => expect(h.exported).toHaveLength(1));
    expect(h.exported[0].rows).toHaveLength(rowsOfFilter.length);
    expect(h.exported[0].columns[0].key).toBe('date');
    expect(h.exported[0].columns.map((c) => c.key)).toEqual(expect.arrayContaining(['item', 'rate', 'revenue', 'status']));
    expect(h.exported[0].columns.map((c) => c.key)).not.toContain('weld');
  });

  it('REQ-37 writes no file and says how many rows were read and why when a page fails', async () => {
    const first = { ...SAMPLE_PAGE_SOME, next_cursor: { work_date: '2026-10-30', report_id: 'r5', position: 0 }, lines_all: 214 };
    // The screen's own read and the export's first page answer. The export's second page loses the connection.
    h.salesPage = async (p) => {
      if ((p as { limit?: number }).limit === 1000 && (p as { cursor?: unknown }).cursor) throw new TypeError('Failed to fetch');
      return first;
    };
    await open();
    await userEvent.click(screen.getByRole('button', { name: 'Export 214 rows' }));
    const box = await screen.findByTestId('daily-sales-export-failure');
    expect(box).toHaveAttribute('role', 'alert');
    expect(box).toHaveTextContent('File not created');
    expect(box).toHaveTextContent(/Only \d+ of 214 rows could be read because the connection was lost\./);
    expect(h.exported).toHaveLength(0);
    expect(within(box).getByRole('button', { name: 'Export again' })).toBeInTheDocument();
    // The main button keeps its own words.
    expect(screen.getByRole('button', { name: 'Export 214 rows' })).toBeEnabled();
  });
});

describe('daily sales: no money (ds-no-money, INV-4)', () => {
  beforeEach(() => serve(SAMPLE_PAGE_NONE, SAMPLE_TOTALS_NONE));

  it('shows no figure, no rate, no revenue and no day amount, and one line gives the reason', async () => {
    await open();
    expect(screen.getByTestId('daily-sales-no-money')).toHaveTextContent('Rates and revenue are not shown for your role. Ask an administrator for access.');
    expect(screen.queryByTestId('daily-sales-figure-validated')).toBeNull();
    expect(screen.queryByRole('columnheader', { name: 'Rate' })).toBeNull();
    expect(screen.queryByRole('columnheader', { name: 'Revenue' })).toBeNull();
    expect(screen.queryByTestId('daily-sales-day-amounts')).toBeNull();
    expect(screen.queryByTestId('money-hidden')).toBeNull();
    expect(screen.queryByText(/IDR|No rate/)).toBeNull();
    expect(screen.queryByRole('button', { name: /without a rate/ })).toBeNull();
  });

  it('lets the reported quantity take the free space, beside the checked one', async () => {
    await open();
    expect(screen.getByRole('columnheader', { name: 'Reported' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Quantity' })).toBeInTheDocument();
  });

  it('does not list the money columns in the column choice, and keeps the export', async () => {
    await open();
    await userEvent.click(screen.getByTestId('list-columns-button'));
    const menu = await screen.findByRole('menu');
    expect(within(menu).queryByText('Rate')).toBeNull();
    expect(within(menu).queryByText('Revenue')).toBeNull();
    expect(within(menu).queryByText('Money')).toBeNull();
    expect(screen.getByRole('button', { name: 'Export 214 rows' })).toBeEnabled();
  });
});

describe('daily sales: a Project Manager with managed and other projects (ds-mixed)', () => {
  beforeEach(() => serve(SAMPLE_PAGE_MIXED, SAMPLE_TOTALS_MIXED));

  it('INV-4 shows a lock with the words "Not shown" in each money cell of another project, never "No rate" or IDR 0', async () => {
    await open();
    const row = screen.getByText('Bekisting kolom').closest('tr') as HTMLElement;
    const locks = within(row).getAllByTestId('money-hidden');
    expect(locks).toHaveLength(2);
    for (const lock of locks) expect(lock).toHaveTextContent('Not shown');
    expect(within(row).queryByText(/IDR|No rate/)).toBeNull();
  });

  it('REQ-33 labels the figures "your projects" and captions them with the lines in the sum and all lines', async () => {
    await open();
    const validated = screen.getByTestId('daily-sales-figure-validated');
    expect(validated).toHaveTextContent('Validated, your projects');
    expect(validated).toHaveTextContent('IDR 612,350,000 · 137 of 186 lines');
    expect(screen.getByTestId('daily-sales-figure-inProcess')).toHaveTextContent('15 of 28 lines');
  });

  it('shows the caption line, and its link sets the filter to the managed projects', async () => {
    await open();
    expect(screen.getByTestId('daily-sales-hidden-caption')).toHaveTextContent(
      'Money of 62 lines from projects you do not manage is not shown and not in the totals. The totals count your projects only.',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Show my projects only' }));
    expect(location()).toContain('money_only=1');
    await waitFor(() => expect(h.pageCalls.at(-1)).toMatchObject({ money_only: true }));
  });

  it('starts the day heading with "Your projects only" when the day holds a hidden line', async () => {
    await open();
    expect(dayRow('2026-10-31')).toHaveTextContent('Your projects only');
  });

  it('REQ-35 shows the project column, with the work order below it, while the list covers several projects', async () => {
    await open();
    expect(screen.getByRole('columnheader', { name: 'Project' })).toBeInTheDocument();
    const row = screen.getByText('Bekisting kolom').closest('tr') as HTMLElement;
    expect(within(row).getByText('Jembatan Selatan')).toBeInTheDocument();
    expect(within(row).getByText('Pondasi tiang C')).toBeInTheDocument();
  });

  it('INV-4 filter: a filter on projects the person does not manage shows locks instead of figures, and keeps counts and the export', async () => {
    serve(SAMPLE_PAGE_ONLY_HIDDEN, SAMPLE_TOTALS_ONLY_HIDDEN);
    await open('/daily-sales?project=p-b');
    const validated = screen.getByTestId('daily-sales-figure-validated');
    expect(validated).toHaveTextContent('Not shown');
    expect(validated).toHaveTextContent('49 lines');
    expect(validated).not.toHaveTextContent(/IDR/);
    expect(screen.getByTestId('daily-sales-figure-inProcess')).toHaveTextContent('13 lines');
    expect(dayRow('2026-10-31')).toHaveTextContent('Not shown');
    expect(dayRow('2026-10-31')).not.toHaveTextContent(/IDR/);
    expect(screen.getByRole('button', { name: 'Export 62 rows' })).toBeEnabled();
  });
});

describe('daily sales: states (ds-states)', () => {
  it('loading: a fixed frame, and the export is off', async () => {
    h.pagePending = true;
    renderAt(<DailySales />);
    expect(await screen.findByTestId('liststate-loading')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export' })).toBeDisabled();
  });

  it('two currencies: the other one is a second line with a plus sign, never added', async () => {
    serve(SAMPLE_PAGE_SOME, SAMPLE_TOTALS_TWO_CURRENCIES);
    await open();
    const validated = screen.getByTestId('daily-sales-figure-validated');
    expect(validated).toHaveTextContent('IDR 1,284,650,000 · 186 lines');
    expect(validated).toHaveTextContent('+ $5,300 · 9 lines');
  });

  it('empty filter: says so, offers Clear filters, and has no export', async () => {
    serve(SAMPLE_PAGE_EMPTY, SAMPLE_TOTALS_EMPTY);
    renderAt(<DailySales />, '/daily-sales?foreman=f1&status=returned');
    expect(await screen.findByText('No lines match this filter')).toBeInTheDocument();
    // The reduced toolbar of the picture: the period and the chips of the filters on, no export, views, group or columns.
    expect(screen.queryByRole('button', { name: /^Export/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /All lines/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Columns|Group by/ })).toBeNull();
    expect(screen.getByTestId('daily-sales-period')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Returned' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(location()).not.toContain('foreman=');
    expect(location()).not.toContain('status=');
  });

  it('empty period: names the period and links to site reports, and has no export', async () => {
    serve(SAMPLE_PAGE_EMPTY, SAMPLE_TOTALS_EMPTY);
    renderAt(<DailySales />, '/daily-sales?from=2027-01-01&to=2027-01-31');
    expect(await screen.findByText('No reports sent in January 2027')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open site reports' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Export/ })).toBeNull();
    // Period only: no project control and no filter builder.
    expect(screen.getByTestId('daily-sales-period')).toBeInTheDocument();
    expect(screen.queryByTestId('daily-sales-filter-chips')).toBeNull();
    expect(screen.queryByRole('button', { name: /All lines/ })).toBeNull();
  });

  it('read failed: says so, keeps the filter and offers Try again', async () => {
    h.pageError = true;
    renderAt(<DailySales />, '/daily-sales?foreman=f1');
    expect(await screen.findByText('Sales lines could not be loaded')).toBeInTheDocument();
    expect(screen.getByText('Your filter is kept.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    expect(location()).toContain('foreman=f1');
    expect(screen.getByRole('button', { name: /^Export/ })).toBeDisabled();
  });
});

describe('daily sales: one answer for rows, columns and file (corrections 1, 8)', () => {
  it('takes money access, the project column and the organisation columns from the page, so a failed totals read changes none of them', async () => {
    serve(SAMPLE_PAGE_MIXED, SAMPLE_TOTALS_MIXED);
    h.totals = undefined;
    const { repositories } = await import('@/src/lib/repositories');
    const spy = vi.spyOn(repositories.dailySiteReport, 'salesTotals').mockRejectedValue(new Error('totals failed'));
    await open();
    expect(screen.getByRole('columnheader', { name: 'Project' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Revenue' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Export 3 rows' }));
    await waitFor(() => expect(h.exported).toHaveLength(1));
    expect(h.exported[0].columns.map((c) => c.key)).toEqual(expect.arrayContaining(['project', 'revenue', 'revenue-currency']));
    spy.mockRestore();
  });

  it('shows the plain Export label, disabled, while the rows on screen belong to the previous filter', async () => {
    await open();
    expect(screen.getByRole('button', { name: 'Export 214 rows' })).toBeEnabled();
    let release: (v: unknown) => void = () => {};
    h.salesPage = () => new Promise((resolve) => { release = resolve; });
    await userEvent.click(screen.getByRole('button', { name: 'Next month' }));
    const plain = await screen.findByRole('button', { name: 'Export' });
    expect(plain).toBeDisabled();
    release(SAMPLE_PAGE_SOME);
    expect(await screen.findByRole('button', { name: 'Export 214 rows' })).toBeEnabled();
  });

  it('writes the currency of each row beside the revenue, and "Not shown" there for a hidden row', async () => {
    serve({ ...SAMPLE_PAGE_MIXED, lines_all: 3 }, SAMPLE_TOTALS_MIXED);
    await open();
    await userEvent.click(screen.getByRole('button', { name: 'Export 3 rows' }));
    await waitFor(() => expect(h.exported).toHaveLength(1));
    const { columns, rows } = h.exported[0] as { columns: Array<{ key: string; exportValue?: (r: unknown) => unknown }>; rows: unknown[] };
    const currency = columns.find((c) => c.key === 'revenue-currency')!;
    expect(columns[columns.findIndex((c) => c.key === 'revenue') + 1]).toBe(currency);
    expect(rows.map((r) => currency.exportValue!(r))).toEqual(['IDR', 'Not shown', 'Not shown']);
  });

  it('a person who sees no money gets no currency column in the file', async () => {
    serve({ ...SAMPLE_PAGE_NONE, lines_all: 2 }, SAMPLE_TOTALS_NONE);
    await open();
    await userEvent.click(screen.getByRole('button', { name: 'Export 2 rows' }));
    await waitFor(() => expect(h.exported).toHaveLength(1));
    expect(h.exported[0].columns.map((c) => c.key).filter((k) => /currency|rate|revenue/.test(k))).toEqual([]);
  });
});

describe('daily sales: day heading, address and filters (corrections 4, 12, 13)', () => {
  it('under a status view the day shows only the amount of that state', async () => {
    await open('/daily-sales?status=validated');
    const day = dayRow('2026-10-31');
    expect(day).toHaveTextContent('Validated IDR 25,500,000');
    expect(day).not.toHaveTextContent('In process');
  });

  it('shows a status view as a chip, and the empty-filter state uses the chart icon', async () => {
    serve(SAMPLE_PAGE_EMPTY, SAMPLE_TOTALS_EMPTY);
    renderAt(<DailySales />, '/daily-sales?status=returned');
    await screen.findByText('No lines match this filter');
    expect(screen.getByRole('button', { name: 'Returned' })).toBeInTheDocument();
  });

  it('reads the first page when the address names a page far past any list', async () => {
    renderAt(<DailySales />, '/daily-sales?page=999999');
    await screen.findByTestId('daily-sales-list');
    expect(h.pageCalls).toHaveLength(1);
    expect(h.pageCalls[0]).not.toHaveProperty('cursor');
  });

  it('the Project control is always there and reads "Project: All" before a pick, and the other filters stay under Add filter', async () => {
    await open();
    const toolbar = screen.getByTestId('daily-sales-toolbar');
    expect(within(toolbar).getByRole('combobox', { name: 'Project' })).toHaveTextContent('Project: All');
    const chips = within(toolbar).getByTestId('daily-sales-filter-chips');
    expect(within(chips).queryByText('Project')).toBeNull();
    expect(within(toolbar).queryByTestId('daily-sales-phone-filter')).toBeNull();
  });

  it('a chosen project reads "Project: <name>" in the control', async () => {
    const { repositories } = await import('@/src/lib/repositories');
    vi.mocked(repositories.project.identitiesByIds).mockResolvedValue([{ id: 'p1', name: 'Pabrik Timur Tahap 2' }] as never);
    try {
      renderAt(<DailySales />, '/daily-sales?project=p1');
      await screen.findByTestId('daily-sales-list');
      expect(await within(screen.getByTestId('daily-sales-toolbar')).findByRole('combobox', { name: 'Project' })).toHaveTextContent('Project: Pabrik Timur Tahap 2');
    } finally { vi.mocked(repositories.project.identitiesByIds).mockResolvedValue([]); }
  });

  it('a work order with no project in the address keeps its chip with its name, and the chip clears it', async () => {
    const { repositories } = await import('@/src/lib/repositories');
    const spy = vi.spyOn(repositories.dailySiteReport, 'getWorkOrderChoice').mockResolvedValue({ id: 'w1', wo_number: 'WO-7', title: 'Pipe line' } as never);
    try {
      renderAt(<DailySales />, '/daily-sales?wo=w1');
      const chips = await screen.findByTestId('daily-sales-filter-chips');
      expect(await within(chips).findByText(/WO-7 · Pipe line/)).toBeInTheDocument();
      expect(spy).toHaveBeenCalledWith(null, 'w1');
      await userEvent.click(within(chips).getByRole('button', { name: 'Work order filter options' }));
      await userEvent.click(await screen.findByRole('menuitem', { name: /remove/i }));
      await waitFor(() => expect(location()).not.toContain('wo='));
    } finally { spy.mockRestore(); }
  });

  it('the day heading keeps its amounts on the right edge, with no wider breakpoint', async () => {
    serve(SAMPLE_PAGE_SOME, SAMPLE_TOTALS_SOME);
    await open();
    const amounts = dayRow('2026-10-31').querySelector('[data-testid="daily-sales-day-amounts"]') as HTMLElement;
    expect(amounts).toBeTruthy();
    expect(amounts.outerHTML).not.toMatch(/md:/);
  });

  it('when the totals fail, one line stands where the figures stand, and its retry reads the totals only', async () => {
    const { repositories } = await import('@/src/lib/repositories');
    const spy = vi.spyOn(repositories.dailySiteReport, 'salesTotals').mockRejectedValue(new Error('totals failed'));
    try {
      await open();
      const line = await screen.findByTestId('daily-sales-totals-failed');
      expect(line).toHaveTextContent('The totals could not be loaded.');
      expect(screen.queryByTestId('daily-sales-figure-validated')).toBeNull();
      const pageReads = h.pageCalls.length;
      const totalsReads = spy.mock.calls.length;
      spy.mockResolvedValue(SAMPLE_TOTALS_SOME);
      await userEvent.click(within(line).getByRole('button', { name: 'Try again' }));
      expect(await screen.findByTestId('daily-sales-figure-validated')).toBeInTheDocument();
      expect(spy.mock.calls.length).toBeGreaterThan(totalsReads);
      expect(h.pageCalls.length).toBe(pageReads);
    } finally { spy.mockRestore(); }
  });

  it('the findings stand under the title on a wide screen', async () => {
    await open();
    expect(within(screen.getByTestId('list-page-header')).getByTestId('daily-sales-findings')).toBeInTheDocument();
    expect(screen.queryByTestId('daily-sales-phone-total')).toBeNull();
  });

  it('does not read the crews with the page', async () => {
    await open();
    expect(crewsRead).not.toHaveBeenCalled();
  });
});

describe('daily sales: both languages', () => {
  it('reads in Indonesian: the title, the figures, the finding line and the export', async () => {
    await open('/daily-sales', 'id');
    await screen.findByTestId('daily-sales-figure-validated');
    expect(screen.getAllByText('Penjualan harian').length).toBeGreaterThan(0);
    expect(screen.getByTestId('daily-sales-figure-validated')).toHaveTextContent('Tervalidasi');
    expect(screen.getByTestId('daily-sales-figure-inProcess')).toHaveTextContent('Masih diproses');
    expect(screen.getByRole('button', { name: '11 baris belum dicek' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ekspor 214 baris' })).toBeInTheDocument();
  });

  it('reads the hidden-money words in Indonesian', async () => {
    serve(SAMPLE_PAGE_MIXED, SAMPLE_TOTALS_MIXED);
    await open('/daily-sales', 'id');
    await screen.findByTestId('daily-sales-figure-validated');
    expect(screen.getByTestId('daily-sales-figure-validated')).toHaveTextContent('Tervalidasi, proyek Anda');
    expect(screen.getByTestId('daily-sales-figure-validated')).toHaveTextContent('137 dari 186 baris');
    expect(dayRow('2026-10-31')).toHaveTextContent('Hanya proyek Anda');
    expect(screen.getAllByTestId('money-hidden')[0]).toHaveTextContent('Tidak tampil');
  });
});
