import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { onlineManager } from '@tanstack/react-query';
import { AppError } from '@/src/lib/appError';
import { COST_GROUP_KEYS, type DailyProfitDay, type DailyProfitPage, type DailyProfitProjects, type LeftOutList, type ProfitDay } from '@/src/lib/dailyProfit/contract';
import {
  SAMPLE_LEFT_OUT, SAMPLE_LEFT_OUT_PEOPLE_ONLY, SAMPLE_PROFIT_DAY, SAMPLE_PROFIT_DAY_TOTAL, SAMPLE_PROFIT_FILE, SAMPLE_PROFIT_PAGE, SAMPLE_PROFIT_PAGE_FAILED,
  SAMPLE_PROFIT_PAGE_SHORT, SAMPLE_PROFIT_PAGE_TOTAL, SAMPLE_PROFIT_PROJECTS, SAMPLE_PROFIT_PROJECTS_EMPTY, SAMPLE_PROFIT_PROJECTS_MANAGED,
} from '@/src/lib/dailyProfit/sampleAnswers';
import { buildExportRows } from '@/src/lib/export/buildExportRows';
import type { Column } from '@/src/components/templates/table';
import en from '@/public/locales/en/dailyProfit.json';
import id from '@/public/locales/id/dailyProfit.json';
import refusalsEn from '@/public/locales/en/refusals.json';
import refusalsId from '@/public/locales/id/refusals.json';
import { address, renderProfit } from './dailyProfit.test-helpers';

/** The daily profit screen from the sample answers, in every state of its contract, with and without the pay right. */
const h = vi.hoisted(() => ({
  page: vi.fn(), projects: vi.fn(), day: vi.fn(), file: vi.fn(), leftOut: vi.fn(), salesPage: vi.fn(), identities: vi.fn(),
  role: 'Executive', exported: [] as Array<{ rows: unknown[]; columns: unknown[] }>,
}));
vi.mock('@/src/hooks/useOrgId', () => ({ useOrgId: () => 'o1' }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'o1' } }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ effectiveRole: h.role, realRole: h.role }) }));
vi.mock('@/src/hooks/useOrgToday', () => ({ orgDayNow: () => '2026-10-15' }));
vi.mock('@/src/lib/repositories/dailyProfit', () => ({ dailyProfitRepository: { page: h.page, projects: h.projects, day: h.day, file: h.file, leftOut: h.leftOut } }));
vi.mock('@/src/lib/repositories/crews', () => ({ crewRepository: { list: vi.fn(async () => []) } }));
vi.mock('@/src/lib/repositories', () => ({
  repositories: {
    dailySiteReport: { salesPage: h.salesPage },
    project: {
      searchPickerOptions: vi.fn(async () => ({ rows: [{ id: 'p-a', name: 'Harbour Road' }], hasMore: false })),
      identitiesByIds: h.identities,
    },
  },
}));
vi.mock('@/src/components/export/useExport', () => ({ useExport: () => ({ busy: false, exportXlsx: async (rows: unknown[], columns: unknown[]) => { h.exported.push({ rows, columns }); } }) }));

import { DailyProfitScreen } from '../DailySales';

const ONE = '/daily-profit?project=p-a';
const serve = (page: DailyProfitPage = SAMPLE_PROFIT_PAGE, projects: DailyProfitProjects = SAMPLE_PROFIT_PROJECTS, day: DailyProfitDay = SAMPLE_PROFIT_DAY, leftOut: LeftOutList = SAMPLE_LEFT_OUT) => {
  h.page.mockResolvedValue(page); h.projects.mockResolvedValue(projects); h.day.mockResolvedValue(day); h.leftOut.mockResolvedValue(leftOut); h.file.mockResolvedValue(SAMPLE_PROFIT_FILE);
};
const openOne = async (url = ONE, lng: 'en' | 'id' = 'en') => { renderProfit(<DailyProfitScreen />, url, lng); await screen.findByTestId('daily-profit-days'); };
const openAll = async (url = '/daily-profit', lng: 'en' | 'id' = 'en') => { renderProfit(<DailyProfitScreen />, url, lng); await screen.findByTestId('daily-profit-projects'); };
const dayRow = (date: string) => screen.getByTestId(`daily-profit-day-${date}`);
/** The sample page with one day changed, as the server would answer it. */
const withDay = (date: string, over: Partial<ProfitDay>, page = SAMPLE_PROFIT_PAGE): DailyProfitPage => ({ ...page, days: page.days.map((d) => (d.date === date ? { ...d, ...over } : d)) });
const barOn = (date: string) => screen.getByRole('img', { name: /Profit per day/ }).querySelectorAll('rect')[Number(date.slice(8)) - 1].getAttribute('data-bar');
const sheet = () => { const { rows, columns } = h.exported[0]; return buildExportRows(rows, columns as Column<unknown>[]); };

beforeEach(() => {
  vi.clearAllMocks(); h.exported.length = 0; h.role = 'Executive';
  h.identities.mockResolvedValue([{ id: 'p-a', name: 'Harbour Road' }]);
  serve();
});
afterEach(() => { onlineManager.setOnline(true); vi.unstubAllGlobals(); });

describe('daily profit words', () => {
  it('the Indonesian file has one word for a machine and one for the home project', () => {
    // A refusal repeats the sentence of refusals.json, so its words belong to that file.
    const text = JSON.stringify({ ...id, error: {} });
    expect(text).not.toMatch(/\balat\b/i);
    expect(text).not.toMatch(/proyek (asal|rumah|induk|dasar)/i);
    expect(id.summary.capacityPart).toMatch(/kapasitas tak terpakai/i);
  });

  it.each([['English', en, refusalsEn], ['Indonesian', id, refusalsId]] as const)('the %s file names every cost group and gives a refusal one sentence', (_language, words, refusals) => {
    expect(Object.keys(words.groups).sort()).toEqual([...COST_GROUP_KEYS].sort());
    expect(words.error).toEqual(Object.fromEntries(Object.entries(refusals).filter(([code]) => code.startsWith('DP_'))));
  });
});

describe('daily profit of one project', () => {
  it('asks the server once, for the month of today and the project of the address (REQ-31, REQ-45)', async () => {
    await openOne();
    expect(h.page.mock.calls).toEqual([[{ projectId: 'p-a', from: '2026-10-01', to: '2026-10-31' }]]);
    expect(h.projects).not.toHaveBeenCalled();
    expect(h.day).not.toHaveBeenCalled();
    expect(h.leftOut).not.toHaveBeenCalled();
  });

  it('shows the four figures of the period (REQ-30, REQ-32)', async () => {
    await openOne();
    const s = SAMPLE_PROFIT_PAGE.summary;
    const text = (n: number) => `IDR ${n.toLocaleString('en-US')}`;
    expect(screen.getByTestId('daily-profit-figure-profit')).toHaveTextContent('Profit');
    expect(screen.getByTestId('daily-profit-figure-profit')).toHaveTextContent(/margin \d+\.\d%/);
    expect(screen.getByTestId('daily-profit-figure-revenue')).toHaveTextContent('validated, from site reports');
    expect(screen.getByTestId('daily-profit-figure-fixed')).toHaveTextContent(`with unused capacity ${text(s.unused!)}`);
    expect(screen.getByTestId('daily-profit-figure-variable')).toHaveTextContent(`with estimates ${text(s.estimateVariable)}`);
  });

  it('counts what is open under the title, and a count sets the view (REQ-33, REQ-40)', async () => {
    await openOne();
    const findings = screen.getByTestId('daily-profit-findings');
    expect(findings).toHaveTextContent('1 day without a report');
    expect(findings).toHaveTextContent('1 day cost incomplete');
    await userEvent.click(within(findings).getByRole('button', { name: '2 days not complete' }));
    expect(address()).toContain('view=not_complete');
    expect(screen.queryByTestId('daily-profit-day-2026-10-14')).not.toBeInTheDocument();
    expect(dayRow('2026-10-31')).toBeInTheDocument();
    expect(screen.getByText('Showing 2 of 31 days')).toBeInTheDocument();
  });

  it('lists the newest day first and says how many days it shows', async () => {
    await openOne();
    const rows = screen.getAllByTestId(/^daily-profit-day-/).map((r) => r.getAttribute('data-testid'));
    expect(rows).toHaveLength(31);
    expect(rows[0]).toBe('daily-profit-day-2026-10-31');
    expect(screen.getByText('Showing 31 of 31 days')).toBeInTheDocument();
  });

  it('marks a loss day in words and with a minus sign (REQ-35)', async () => {
    await openOne();
    expect(dayRow('2026-10-14')).toHaveTextContent('−IDR 15,000,000');
    expect(dayRow('2026-10-14')).toHaveTextContent('Loss day');
    expect(dayRow('2026-10-13')).not.toHaveTextContent('Loss day');
  });

  it('shows the expected profit of an open day and no margin (REQ-33, REQ-34)', async () => {
    await openOne();
    const day = SAMPLE_PROFIT_PAGE.days.find((d) => d.date === '2026-10-30')!;
    expect(dayRow('2026-10-30')).toHaveTextContent('Not complete');
    expect(dayRow('2026-10-30')).toHaveTextContent(`Expected profit ${day.expectedProfit! < 0 ? '−' : ''}IDR ${Math.abs(day.expectedProfit!).toLocaleString('en-US')}`);
    expect(dayRow('2026-10-30')).not.toHaveTextContent('%');
  });

  it('shows cost and no profit on a day without a report, and a grey row on a day off (REQ-16)', async () => {
    await openOne();
    expect(dayRow('2026-10-20')).toHaveTextContent('No report');
    expect(dayRow('2026-10-20')).toHaveTextContent('IDR 10,600,000');
    expect(dayRow('2026-10-20')).not.toHaveTextContent('%');
    expect(dayRow('2026-10-25')).toHaveTextContent('Not a working day');
    expect(dayRow('2026-10-25')).not.toHaveTextContent('IDR');
  });

  it('shows the estimate of each side under its own cost, in the period and on the day (REQ-25)', async () => {
    const page = withDay('2026-10-14', { estimateFixed: 4_100_000, estimateVariable: 31_500_000, estimate: 35_600_000 });
    serve({ ...page, summary: { ...page.summary, estimateFixed: 4_100_000, estimateVariable: 31_500_000 } });
    await openOne();
    expect(screen.getByTestId('daily-profit-figure-fixed')).toHaveTextContent('with estimates IDR 4,100,000');
    expect(screen.getByTestId('daily-profit-figure-variable')).toHaveTextContent('with estimates IDR 31,500,000');
    const [fixed, variable] = within(dayRow('2026-10-14')).getAllByText(/^estimate IDR/).map((line) => line.parentElement);
    expect(fixed).toHaveTextContent('IDR 10,600,000estimate IDR 4,100,000');
    expect(variable).toHaveTextContent('IDR 49,200,000estimate IDR 31,500,000');
  });

  it('names a cost without a price under the side of its group', async () => {
    const day = SAMPLE_PROFIT_PAGE.days.find((d) => d.date === '2026-10-13')!;
    serve(withDay('2026-10-13', { costIncomplete: true, counted: false, byGroup: { ...day.byGroup, machines_monthly: { ...day.byGroup.machines_monthly, missingCount: 2 } } }));
    await openOne();
    expect(within(dayRow('2026-10-13')).getByText('2 records without a price').parentElement).toHaveTextContent(/^IDR 10,600,000/);
  });

  it('gives no completeness mark to a day off, and colours its bar and its profit by the amount', async () => {
    const profit = { revenueValidated: 30_000_000, fixed: 0, variable: 10_000_000, cost: 10_000_000, profit: 20_000_000 };
    serve(withDay('2026-10-25', { ...profit, revenueValidated: 0, profit: -10_000_000 }, withDay('2026-10-18', profit)));
    await openOne();
    for (const date of ['2026-10-18', '2026-10-25']) expect(dayRow(date)).not.toHaveTextContent('Complete');
    expect(dayRow('2026-10-18')).toHaveTextContent('Not a working day, has revenue');
    expect([barOn('2026-10-18'), barOn('2026-10-25')]).toEqual(['profit', 'loss']);
    expect(within(dayRow('2026-10-25')).getByText('−IDR 10,000,000')).toHaveClass('text-destructive-text');
    expect(dayRow('2026-10-25')).not.toHaveTextContent('Loss day');
    expect(dayRow('2026-10-25')).not.toHaveTextContent('has revenue');
  });

  it('does not colour a negative profit as a loss while the cost of the day is incomplete', async () => {
    serve(withDay('2026-10-22', { profit: -5_000_000 }));
    await openOne();
    expect(barOn('2026-10-22')).toBe('open');
    expect(within(dayRow('2026-10-22')).getByText('−IDR 5,000,000')).not.toHaveClass('text-destructive-text');
    expect(dayRow('2026-10-22')).not.toHaveTextContent('Loss day');
  });

  it('writes "Not shown" and no dash for an amount that the server hides', async () => {
    serve(withDay('2026-10-30', { profit: null, expectedProfit: null }, withDay('2026-10-25', { variable: null, cost: null })));
    await openOne();
    expect(dayRow('2026-10-25')).toHaveTextContent('Not shown');
    expect(dayRow('2026-10-30')).toHaveTextContent('Not shown');
  });

  it('names the estimate and the cost that is missing (REQ-25, REQ-40)', async () => {
    await openOne();
    expect(dayRow('2026-10-14')).toHaveTextContent('estimate IDR 31,500,000');
    expect(dayRow('2026-10-22')).toHaveTextContent('Cost incomplete');
    expect(dayRow('2026-10-22')).toHaveTextContent('1 record in another currency');
  });

  it('sums the period up: average, best, worst, loss days, days without a report and trend (REQ-32, REQ-36)', async () => {
    await openOne();
    const box = screen.getByTestId('daily-profit-summary');
    expect(box).toHaveTextContent(`from ${SAMPLE_PROFIT_PAGE.summary.countedDays} complete days`);
    for (const word of ['Average daily profit', 'Best day', 'Worst day', 'Loss days', 'Days without a report', 'Trend, last 7 days', 'Positive']) expect(box).toHaveTextContent(word);
    expect(box).toHaveTextContent('Cost IDR 10,600,000, in the total');
    await userEvent.click(within(box).getByRole('button', { name: '1 day, Loss days' }));
    expect(address()).toContain('view=loss');
  });

  it('draws one bar for each day, and its text says the period and the loss days', async () => {
    await openOne();
    const chart = screen.getByRole('img', { name: 'Profit per day, October 2026. Loss days: 1.' });
    expect(chart.querySelectorAll('rect')).toHaveLength(31);
    expect(chart.querySelectorAll('[data-bar="loss"]')).toHaveLength(1);
    expect(chart.querySelectorAll('[data-bar="open"]')).toHaveLength(2);
    expect(chart.querySelectorAll('[data-bar="none"]')).toHaveLength(6);
    for (const word of ['Profit', 'Loss day', 'Not complete, cost incomplete']) expect(screen.getByTestId('daily-profit-legend')).toHaveTextContent(word);
  });

  it('puts three amounts beside the profit, outside it (REQ-11, REQ-39, REQ-44)', async () => {
    await openOne();
    const beside = screen.getByTestId('daily-profit-beside');
    expect(beside).toHaveTextContent('Unsettled advances IDR 12,500,000');
    expect(beside).toHaveTextContent('2 advances, outside profit');
    expect(beside).toHaveTextContent('2 people and 1 machine not counted');
    expect(beside).toHaveTextContent('Not in daily profit IDR 38,000,000');
    expect(beside).toHaveTextContent('1 rental bill does not name a machine and its days yet.');
  });

  it('leaves out each line that has nothing to say, and says when a trend has too few days', async () => {
    serve(SAMPLE_PROFIT_PAGE_SHORT);
    await openOne();
    expect(screen.queryByTestId('daily-profit-beside')).not.toBeInTheDocument();
    expect(screen.queryByTestId('daily-profit-findings')).not.toBeInTheDocument();
    expect(screen.getByTestId('daily-profit-summary')).toHaveTextContent('Not enough days');
    expect(screen.getByTestId('daily-profit-summary')).toHaveTextContent('Only 3 complete days');
  });

  it('shows no amount of unused capacity to a reader without the pay right (REQ-29, INV-4)', async () => {
    serve(SAMPLE_PROFIT_PAGE_TOTAL);
    await openOne();
    expect(screen.getByTestId('daily-profit-figure-fixed')).not.toHaveTextContent('unused capacity');
  });

  it('shows no profit and no period total when one part of a day failed, and reads again (REQ-43)', async () => {
    serve(SAMPLE_PROFIT_PAGE_FAILED);
    await openOne();
    expect(dayRow('2026-10-15')).toHaveTextContent('Materials and consumables: failed to read');
    expect(dayRow('2026-10-15')).toHaveTextContent('Not shown');
    expect(dayRow('2026-10-15')).toHaveTextContent('Failed');
    for (const key of ['profit', 'variable']) expect(screen.getByTestId(`daily-profit-figure-${key}`)).toHaveTextContent('Not shown');
    expect(screen.getByTestId('daily-profit-figure-profit')).toHaveTextContent('1 day could not be read');
    serve();
    await userEvent.click(within(dayRow('2026-10-15')).getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(dayRow('2026-10-15')).not.toHaveTextContent('Not shown'));
    expect(h.page).toHaveBeenCalledTimes(2);
    expect(address()).not.toContain('day=');
  });

  it('keeps the last figures with their time when a new read fails, and says so above the table', async () => {
    serve(SAMPLE_PROFIT_PAGE_FAILED);
    await openOne();
    h.page.mockRejectedValue(new Error('boom'));
    await userEvent.click(within(dayRow('2026-10-15')).getByRole('button', { name: 'Try again' }));
    const message = (await screen.findByText('Daily profit could not be read', undefined, { timeout: 5000 })).closest<HTMLElement>('[role=alert]')!;
    expect(message).toHaveTextContent(/These figures are from \d/);
    expect(message.compareDocumentPosition(screen.getByTestId('daily-profit-days')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    for (const shown of ['daily-profit-figure-revenue', 'daily-profit-summary', 'daily-profit-findings']) expect(screen.getByTestId(shown)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export' })).toBeDisabled();
    serve();
    await userEvent.click(within(message).getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.queryByText('Daily profit could not be read')).not.toBeInTheDocument());
    expect(dayRow('2026-10-15')).not.toHaveTextContent('Not shown');
  });

  it('says that the whole page failed, keeps the filter and shows no figure', async () => {
    h.page.mockRejectedValue(new Error('boom'));
    renderProfit(<DailyProfitScreen />, ONE);
    expect(await screen.findByText('Daily profit could not be read', undefined, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.queryByTestId('daily-profit-figure-profit')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export' })).toBeDisabled();
    expect(address()).toContain('project=p-a');
    serve();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await screen.findByTestId('daily-profit-days');
  });

  it('names the reason when the server refuses the period', async () => {
    h.page.mockRejectedValue(new AppError('DP_PERIOD: too long', 'P0001'));
    renderProfit(<DailyProfitScreen />, `${ONE}&from=2024-01-01&to=2026-10-31`);
    expect(await screen.findByText(en.error.DP_PERIOD, undefined, { timeout: 5000 })).toBeInTheDocument();
  });

  it('keeps the figures and turns the export off while the device is offline', async () => {
    await openOne();
    act(() => onlineManager.setOnline(false));
    expect(await screen.findByText(en.page.offline)).toBeInTheDocument();
    expect(dayRow('2026-10-14')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export 31 days' })).toBeDisabled();
  });

  it('names a period without days and the start of the project, and opens the next period', async () => {
    serve({ ...SAMPLE_PROFIT_PAGE_SHORT, projectStart: '2026-11-09', days: [] });
    renderProfit(<DailyProfitScreen />, ONE);
    expect(await screen.findByText('Harbour Road has no days in this period')).toBeInTheDocument();
    expect(screen.getByText(/^This project starts on .*Nov.*2026\.$/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Go to November 2026' }));
    expect(address()).toContain('from=2026-11-01&to=2026-11-30');
  });

  it('exports every day and every cost group of the period, whatever the view (REQ-42)', async () => {
    await openOne(`${ONE}&view=loss`);
    await userEvent.click(screen.getByRole('button', { name: 'Export 31 days' }));
    await waitFor(() => expect(h.exported).toHaveLength(1));
    const { header, body } = sheet();
    expect(body).toHaveLength(31);
    for (const word of ['Date', 'Project', 'Revenue', 'People paid monthly', 'Diesel', 'Subcontractors', 'Fixed cost', 'Variable cost', 'Profit', 'Status', 'Currency']) expect(header).toContain(word);
    const fourteenth = body.find((r) => r[header.indexOf('Date')] === '2026-10-14')!;
    expect(fourteenth[header.indexOf('Profit')]).toBe(-15_000_000);
    expect(fourteenth[header.indexOf('Subcontractors')]).toBe(31_500_000);
    expect(JSON.stringify(body)).not.toMatch(/Lestari|Santoso|Hartono/);
  });

  it('exports with the project name of its own answer, without a second project read', async () => {
    h.identities.mockRejectedValue(new Error('boom'));
    await openOne();
    await userEvent.click(screen.getByRole('button', { name: 'Export 31 days' }));
    await waitFor(() => expect(h.exported).toHaveLength(1));
    const { header, body } = sheet();
    expect(new Set(body.map((row) => row[header.indexOf('Project')]))).toEqual(new Set(['Harbour Road']));
    expect(h.file).not.toHaveBeenCalled();
  });

  it('writes "Not shown" where the reader may not see an amount, in the file too', async () => {
    serve(SAMPLE_PROFIT_PAGE_TOTAL);
    await openOne();
    await userEvent.click(screen.getByRole('button', { name: 'Export 31 days' }));
    await waitFor(() => expect(h.exported).toHaveLength(1));
    const { header, body } = sheet();
    expect(new Set(body.map((r) => r[header.indexOf('Unused capacity')]))).toEqual(new Set(['Not shown']));
  });

  it('speaks Indonesian with the words of the contract', async () => {
    await openOne(ONE, 'id');
    expect(screen.getByRole('heading', { level: 1, name: 'Laba harian' })).toBeInTheDocument();
    expect(dayRow('2026-10-14')).toHaveTextContent('Hari rugi');
    expect(dayRow('2026-10-20')).toHaveTextContent('Tanpa laporan');
    expect(screen.getByText('Menampilkan 31 dari 31 hari')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ekspor 31 hari' })).toBeEnabled();
    expect(screen.getByTestId('daily-profit-figure-fixed')).toHaveTextContent('kapasitas tak terpakai');
  });
});

describe('projects side by side (REQ-41)', () => {
  it('lists the projects in the order of the server, with their trend', async () => {
    await openAll();
    const rows = screen.getAllByTestId(/^daily-profit-project-/);
    expect(rows.map((r) => r.getAttribute('data-testid'))).toEqual(['daily-profit-project-p-b', 'daily-profit-project-p-a']);
    expect(rows[0]).toHaveTextContent('Warehouse South');
    expect(rows[0]).toHaveTextContent('−IDR 21,000,000');
    expect(rows[0]).toHaveTextContent('Negative');
    expect(screen.getByText('Showing 2 of 2 projects')).toBeInTheDocument();
    expect(screen.getByText('Order: negative trend first, then most loss days')).toBeInTheDocument();
    expect(h.page).not.toHaveBeenCalled();
  });

  it('takes every total of the band from the answer and adds nothing', async () => {
    serve(SAMPLE_PROFIT_PAGE, { ...SAMPLE_PROFIT_PROJECTS, total: { profit: 1_000, revenue: 2_000, margin: 0.123, lossDays: 77, notCompleteDays: 55 } });
    await openAll();
    expect(screen.getByTestId('daily-profit-figure-profit')).toHaveTextContent('margin 12.3%');
    expect(screen.getByTestId('daily-profit-figure-loss')).toHaveTextContent('77 days');
    expect(screen.getByTestId('daily-profit-findings')).toHaveTextContent('55 days not complete');
  });

  it('adds the listed projects in the band, and a finding sets the view', async () => {
    await openAll();
    expect(screen.getByTestId('daily-profit-figure-profit')).toHaveTextContent('Profit, all projects');
    expect(screen.getByTestId('daily-profit-figure-loss')).toHaveTextContent('10 days');
    expect(screen.getByTestId('daily-profit-figure-trend')).toHaveTextContent('1 of 2 projects');
    await userEvent.click(screen.getByRole('button', { name: '1 project with a negative trend' }));
    expect(address()).toContain('view=negative');
    expect(screen.queryByTestId('daily-profit-project-p-a')).not.toBeInTheDocument();
  });

  it('opens a project with the same period', async () => {
    await openAll('/daily-profit?from=2026-10-05&to=2026-10-20&view=negative');
    await userEvent.click(screen.getByText('Warehouse South'));
    expect(address()).toBe('/daily-profit?from=2026-10-05&to=2026-10-20&project=p-b');
  });

  it('says "your projects" to a Project Manager (REQ-28)', async () => {
    h.role = 'Project Manager';
    serve(SAMPLE_PROFIT_PAGE_TOTAL, SAMPLE_PROFIT_PROJECTS_MANAGED);
    await openAll();
    expect(screen.getByTestId('daily-profit-figure-profit')).toHaveTextContent('Profit, your projects');
  });

  it('shows one line when there is no project', async () => {
    serve(SAMPLE_PROFIT_PAGE, SAMPLE_PROFIT_PROJECTS_EMPTY);
    renderProfit(<DailyProfitScreen />);
    expect(await screen.findByText('No project to show for this period')).toBeInTheDocument();
    expect(screen.queryByTestId('daily-profit-figure-profit')).not.toBeInTheDocument();
  });

  it('exports every day of every project in one file, from one read (REQ-42)', async () => {
    await openAll();
    await userEvent.click(screen.getByRole('button', { name: 'Export' }));
    await waitFor(() => expect(h.exported).toHaveLength(1));
    expect(h.file.mock.calls).toEqual([['2026-10-01', '2026-10-31']]);
    expect(h.page).not.toHaveBeenCalled();
    const { header, body } = sheet();
    expect(body).toHaveLength(62);
    // The list does not promise a row count: a project that starts in the middle of the period writes fewer days.
    expect(screen.queryByRole('button', { name: /Export \d+ rows/ })).not.toBeInTheDocument();
    expect(new Set(body.map((r) => r[header.indexOf('Project')]))).toEqual(new Set(['Warehouse South', 'Harbour Road']));
    expect(header).toContain('Diesel');
  });

  it('writes no file when the days could not be read', async () => {
    h.file.mockRejectedValue(new Error('boom'));
    await openAll();
    await userEvent.click(screen.getByRole('button', { name: 'Export' }));
    expect((await screen.findByText('File not created')).closest('[role=alert]')).toHaveTextContent('PMO could not read every day, so it wrote no file.');
    expect(h.exported).toHaveLength(0);
  });

  it('says that the role does not read daily profit when the server refuses it', async () => {
    h.projects.mockRejectedValue(new AppError('DP_ROLE: not allowed', '42501'));
    renderProfit(<DailyProfitScreen />);
    expect(await screen.findByText('Your role does not read daily profit.', undefined, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Export/ })).not.toBeInTheDocument();
  });
});

describe('a day opened (REQ-37)', () => {
  const openDay = async () => {
    await userEvent.click(within(dayRow('2026-10-14')).getByRole('link'));
    const panel = await screen.findByRole('dialog');
    await within(panel).findByTestId('daily-profit-day-groups');
    return panel;
  };

  it('opens from its row, holds the day in the address and closes to the same place', async () => {
    await openOne(`${ONE}&view=loss`);
    const panel = await openDay();
    expect(address()).toBe('/daily-profit?project=p-a&view=loss&day=2026-10-14');
    expect(h.day.mock.calls).toEqual([['p-a', '2026-10-14']]);
    expect(within(panel).getByRole('heading', { name: 'Wednesday, 14 Oct 2026' })).toBeInTheDocument();
    await userEvent.click(within(panel).getAllByRole('button', { name: 'Close' })[1]);
    await waitFor(() => expect(address()).toBe('/daily-profit?project=p-a&view=loss'));
  });

  it('shows the figures, the groups with their share, the largest one and the records behind it', async () => {
    await openOne();
    const panel = await openDay();
    const figures = within(panel).getByTestId('daily-profit-day-figures');
    for (const text of ['IDR 44,800,000', 'IDR 59,800,000', '−IDR 15,000,000', '−33.5%']) expect(figures).toHaveTextContent(text);
    const sub = within(panel).getByTestId('daily-profit-group-subcontractors');
    for (const text of ['Subcontractors', 'Largest', 'Variable', 'IDR 31,500,000', '52.7%']) expect(sub).toHaveTextContent(text);
    expect(panel).toHaveTextContent('Pipe welding, 40 m');
    expect(panel).toHaveTextContent('Estimate, bill not yet here');
    expect(panel).toHaveTextContent('Ayu Lestari');
    expect(panel).toHaveTextContent('Diesel');
  });

  it('shows a claim line counted with its purchase in place of an amount, and not as a missing price', async () => {
    h.day.mockResolvedValue({ ...SAMPLE_PROFIT_DAY, records: [...SAMPLE_PROFIT_DAY.records, { ...SAMPLE_PROFIT_DAY.records[SAMPLE_PROFIT_DAY.records.length - 1], recordId: 'claim-1', label: 'Claim, cement', amount: null, countedWithPurchase: true }] });
    await openOne();
    const panel = await openDay();
    const row = within(panel).getByText('Claim, cement').closest('tr')!;
    expect(row).toHaveTextContent('Counted with its purchase');
    expect(row).not.toHaveTextContent('No price');
  });

  it('links to the site report of the day, from the answer of the day alone', async () => {
    await openOne();
    const panel = await openDay();
    expect(await within(panel).findByRole('link', { name: 'Open report' })).toHaveAttribute('href', '/site-reports/r-14');
    expect(h.salesPage).not.toHaveBeenCalled();
  });

  it('shows the cost and the estimates of the server, and adds nothing', async () => {
    const cells = { ...SAMPLE_PROFIT_DAY.cells, cost: 61_234_000, estimateFixed: 4_100_000 };
    serve(SAMPLE_PROFIT_PAGE, SAMPLE_PROFIT_PROJECTS, { ...SAMPLE_PROFIT_DAY, cells });
    await openOne();
    const panel = await openDay();
    expect(within(panel).getByTestId('daily-profit-day-figures')).toHaveTextContent('IDR 61,234,000');
    expect(within(panel).getByRole('rowheader', { name: /^Fixed cost/ })).toHaveTextContent('with estimates IDR 4,100,000');
    expect(within(panel).getByRole('rowheader', { name: /^Variable cost/ })).toHaveTextContent('with estimates IDR 31,500,000');
  });

  it('keeps each change note apart when two have the same time', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const [note] = SAMPLE_PROFIT_DAY.changes;
    serve(SAMPLE_PROFIT_PAGE, SAMPLE_PROFIT_PROJECTS, { ...SAMPLE_PROFIT_DAY, changes: [note, { ...note, id: 'c-9', causes: ['setup'] }] });
    await openOne();
    const panel = await openDay();
    expect(panel).toHaveTextContent('A cost setting changed.');
    expect(errors.mock.calls.filter(([text]) => String(text).includes('same key'))).toEqual([]);
    errors.mockRestore();
  });

  it('shows the change of a past day with its cause and both profits (REQ-27)', async () => {
    await openOne();
    const panel = await openDay();
    expect(panel).toHaveTextContent('This past day changed');
    expect(panel).toHaveTextContent('A bill arrived.');
    expect(panel).toHaveTextContent('Old profit −IDR 14,000,000, new profit −IDR 13,500,000.');
  });

  it('shows totals, counts and a lock line without the pay right, and no name (REQ-29, INV-4)', async () => {
    serve(SAMPLE_PROFIT_PAGE_TOTAL, SAMPLE_PROFIT_PROJECTS, SAMPLE_PROFIT_DAY_TOTAL);
    await openOne();
    const panel = await openDay();
    expect(within(panel).getAllByText('Details of people are not shown for your role. Only the total is shown.')).toHaveLength(2);
    expect(within(panel).getByTestId('daily-profit-group-people_monthly')).toHaveTextContent('IDR 6,500,000');
    expect(panel).toHaveTextContent('14 people');
    expect(panel).not.toHaveTextContent('Ayu Lestari');
    expect(panel).not.toHaveTextContent('Old profit');
    expect(panel).toHaveTextContent('The amount of the change is not shown for your role.');
  });

  const only = (date: string, page = SAMPLE_PROFIT_PAGE): DailyProfitDay => ({ date, payAccess: page.payAccess, cells: page.days.find((d) => d.date === date)!, records: [], reports: [], changes: [] });
  const openAt = async (date: string, page = SAMPLE_PROFIT_PAGE, reports: DailyProfitDay['reports'] = []) => {
    serve(page, SAMPLE_PROFIT_PROJECTS, { ...only(date, page), reports });
    renderProfit(<DailyProfitScreen />, `${ONE}&day=${date}`);
    const panel = await screen.findByRole('dialog');
    await within(panel).findByTestId('daily-profit-day-groups');
    return panel;
  };

  it('puts unused capacity in the fixed cost: amount with the pay right, counts without it (REQ-18)', async () => {
    expect(await openAt('2026-10-09')).toHaveTextContent('Unused capacity IDR 2,120,000 (20%)');
  });
  it('gives counts of unused capacity only to a reader without the pay right', async () => {
    const panel = await openAt('2026-10-09', SAMPLE_PROFIT_PAGE_TOTAL);
    expect(panel).toHaveTextContent('3 people and 1 machine without a field record');
    expect(panel).not.toHaveTextContent('Unused capacity');
  });

  it('explains a day that is not complete: profit so far, what waits and the expected profit', async () => {
    const panel = await openAt('2026-10-30', SAMPLE_PROFIT_PAGE, [{ id: 'r-30', status: 'submitted' }, { id: 'r-31', status: 'validated' }]);
    for (const word of ['Profit so far', 'Revenue that waits', '+IDR 24,000,000', 'Estimated cost of that work', '−IDR 2,600,000', 'Expected profit', 'This day waits for approval of its records.']) expect(panel).toHaveTextContent(word);
    expect(panel).toHaveTextContent('1 site report waits for validation.');
    expect(within(panel).getByRole('link', { name: 'Open 2 reports' })).toHaveAttribute('href', '/daily-sales?project=p-a&from=2026-10-30&to=2026-10-30');
  });

  it('takes the cost of the work that waits from the server', async () => {
    const panel = await openAt('2026-10-30', withDay('2026-10-30', { revenueValidated: null, profit: null, pendingCost: 2_750_000 }));
    expect(panel).toHaveTextContent('Estimated cost of that work−IDR 2,750,000');
  });

  it('opens a day off that only cost money: no "has revenue", a red loss, and a plain dash for the margin', async () => {
    const panel = await openAt('2026-10-25', withDay('2026-10-25', { revenueValidated: 0, variable: 10_000_000, cost: 10_000_000, profit: -10_000_000, margin: null }));
    expect(panel).toHaveTextContent('Not a working day');
    expect(panel).not.toHaveTextContent('has revenue');
    const [, , profit, margin] = within(panel).getByTestId('daily-profit-day-figures').querySelectorAll('dd');
    expect(profit).toHaveClass('text-destructive-text');
    expect(margin).not.toHaveClass('text-destructive-text');
  });

  it('explains a day without a report: no revenue, and a cost that counts in the period total', async () => {
    const panel = await openAt('2026-10-20');
    expect(panel).toHaveTextContent('Cost of this day, in the period total');
    expect(panel).toHaveTextContent('No site report of this day is approved yet.');
  });

  it('shows a cost in another currency beside the profit with its rate (REQ-40)', async () => {
    const panel = await openAt('2026-10-22');
    expect(panel).toHaveTextContent('USD 1,200');
    expect(panel).toHaveTextContent('≈ IDR 19,200,000 (using IDR 16,000 rate)');
    expect(panel).toHaveTextContent('This day is not in the best day, worst day, average and trend.');
  });

  it('shows the failed cost group and no profit (REQ-43)', async () => {
    const panel = await openAt('2026-10-15', SAMPLE_PROFIT_PAGE_FAILED);
    expect(within(panel).getByTestId('daily-profit-group-materials')).toHaveTextContent('Failed to read');
    expect(within(panel).getByTestId('daily-profit-day-figures')).toHaveTextContent('Not shown');
    await userEvent.click(within(panel).getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(h.day).toHaveBeenCalledTimes(2));
  });
});

describe('people and machines not counted (REQ-11)', () => {
  it('opens from its line, reads only then, and lists people first with a working link for each reason', async () => {
    h.role = 'Admin';
    await openOne();
    await userEvent.click(screen.getByRole('button', { name: 'Show list' }));
    const panel = await screen.findByRole('dialog');
    expect(await within(panel).findByText('Joko Susilo')).toBeInTheDocument();
    expect(address()).toContain('panel=leftOut');
    expect(within(panel).getByRole('tab', { name: /People.*2/ })).toHaveAttribute('aria-selected', 'true');
    expect(within(panel).getByRole('link', { name: /Set rate/ })).toHaveAttribute('href', '/administration/labour-cost');
    expect(within(panel).getByRole('link', { name: /Set home project/ })).toHaveAttribute('href', '/people/w-2');
    expect(within(panel).getByText('Showing 2 of 2 people')).toBeInTheDocument();
    await userEvent.type(within(panel).getByRole('searchbox'), '118');
    expect(within(panel).queryByText('Joko Susilo')).not.toBeInTheDocument();
    await userEvent.click(within(panel).getByRole('tab', { name: /Machines.*1/ }));
    expect(within(panel).getByText('Generator GN-03')).toBeInTheDocument();
    expect(within(panel).getByText('No cost and no home project')).toBeInTheDocument();
  });

  it('gives a reader who may save none of the repairs the rows without an action', async () => {
    h.role = 'Executive';
    await openOne();
    await userEvent.click(screen.getByRole('button', { name: 'Show list' }));
    const panel = await screen.findByRole('dialog');
    expect(await within(panel).findByText('Joko Susilo')).toBeInTheDocument();
    expect(within(panel).queryByRole('link', { name: /Set (rate|home project|cost)/ })).not.toBeInTheDocument();
    await userEvent.click(within(panel).getByRole('tab', { name: /Machines.*1/ }));
    expect(within(panel).queryByRole('link', { name: /Set (rate|home project|cost)/ })).not.toBeInTheDocument();
  });

  it('downloads the list that is on screen, without any amount', async () => {
    h.role = 'Admin';
    await openOne();
    await userEvent.click(screen.getByRole('button', { name: 'Show list' }));
    const panel = await screen.findByRole('dialog');
    await within(panel).findByText('Joko Susilo');
    await userEvent.type(within(panel).getByRole('searchbox'), '104');
    await userEvent.click(within(panel).getByRole('button', { name: 'Download list' }));
    await waitFor(() => expect(h.exported).toHaveLength(1));
    const { header, body } = sheet();
    expect(header).toEqual(['Person', 'Code', 'Reason', 'Field records']);
    expect(body).toEqual([['Joko Susilo', 'EMP-104', 'No rate', 6]]);
  });

  it('opens for the HR Officer without a project read: people only, no rate, and one line behind it', async () => {
    h.role = 'Engineer';
    serve(SAMPLE_PROFIT_PAGE, SAMPLE_PROFIT_PROJECTS, SAMPLE_PROFIT_DAY, {
      ...SAMPLE_LEFT_OUT_PEOPLE_ONLY, people: [{ ...SAMPLE_LEFT_OUT.people[1], reason: 'no_home' as never }],
    });
    renderProfit(<DailyProfitScreen />, '/daily-profit?panel=leftOut');
    const panel = await screen.findByRole('dialog');
    expect(await within(panel).findByText('No home project')).toBeInTheDocument();
    expect(panel).toHaveTextContent('Pay rates are not shown for your role.');
    expect(within(panel).queryByRole('tab', { name: /Machines/ })).not.toBeInTheDocument();
    expect(within(panel).queryByRole('link', { name: /Set rate/ })).not.toBeInTheDocument();
    expect(screen.getByText('Your role does not read daily profit.')).toBeInTheDocument();
    expect(h.projects).not.toHaveBeenCalled();
    expect(h.page).not.toHaveBeenCalled();
  });

  it('gives a Project Manager who keeps the machines their list, the count of people, and the page behind', async () => {
    h.role = 'Project Manager';
    serve(SAMPLE_PROFIT_PAGE_TOTAL, SAMPLE_PROFIT_PROJECTS_MANAGED, SAMPLE_PROFIT_DAY_TOTAL, { ...SAMPLE_LEFT_OUT, people: [], peopleListed: false });
    renderProfit(<DailyProfitScreen />, `${ONE}&panel=leftOut`);
    const panel = await screen.findByRole('dialog');
    expect(await within(panel).findByText('Generator GN-03')).toBeInTheDocument();
    expect(panel).toHaveTextContent('2 people. Your role sees the counts only.');
    await waitFor(() => expect(h.page).toHaveBeenCalledTimes(1));
  });

  it('gives a Project Manager the counts only', async () => {
    h.role = 'Project Manager';
    serve(SAMPLE_PROFIT_PAGE_TOTAL, SAMPLE_PROFIT_PROJECTS_MANAGED, SAMPLE_PROFIT_DAY_TOTAL, { ...SAMPLE_LEFT_OUT, people: [], machines: [], peopleListed: false, machinesListed: false });
    renderProfit(<DailyProfitScreen />, `${ONE}&panel=leftOut`);
    const panel = await screen.findByRole('dialog');
    expect(await within(panel).findByText('2 people and 1 machine not counted')).toBeInTheDocument();
    expect(panel).toHaveTextContent('Your role sees the counts only.');
    await waitFor(() => expect(h.page).toHaveBeenCalledTimes(1));
  });
});

describe('daily profit on a phone', () => {
  beforeEach(() => { vi.stubGlobal('matchMedia', vi.fn((media: string) => ({ matches: false, media, addEventListener: vi.fn(), removeEventListener: vi.fn() }))); });

  it('shows one closed total, a card for each day and no export', async () => {
    await openOne();
    const total = screen.getByTestId('daily-profit-phone-total');
    expect(total).not.toHaveAttribute('open');
    expect(total.querySelector('summary')).toHaveTextContent(/^Profit −?IDR [\d.]+[MB]/);
    expect(screen.queryByRole('button', { name: /Export/ })).not.toBeInTheDocument();
    // A long list draws its first cards, then the rest.
    expect(await screen.findByTestId('daily-profit-day-2026-10-14', {}, { timeout: 5000 })).toHaveTextContent('Revenue IDR 44,800,000');
    expect(dayRow('2026-10-14')).toHaveTextContent('Cost IDR 59,800,000');
    expect(dayRow('2026-10-14')).toHaveTextContent('Loss day');
    expect(dayRow('2026-10-30')).toHaveTextContent('Expected profit');
    await userEvent.click(total.querySelector('summary')!);
    for (const word of ['Fixed cost', 'Variable cost', 'Average daily profit', 'Best day', 'Days without a report', 'Worst day', '2 days not complete', 'Unsettled advances IDR 12,500,000', 'Not in daily profit IDR 38,000,000']) expect(total).toHaveTextContent(word);
  });

  it('filters in a sheet that names the filters in use', async () => {
    await openOne(`${ONE}&view=loss`);
    await userEvent.click(screen.getByRole('button', { name: 'Filter 2' }));
    const panel = await screen.findByRole('dialog');
    await userEvent.selectOptions(within(panel).getByRole('combobox', { name: 'View' }), 'no_report');
    expect(address()).toContain('view=no_report');
    await userEvent.click(within(panel).getByRole('button', { name: 'Clear filters' }));
    expect(address()).toBe('/daily-profit');
  });

  it('gives each project a card with profit, margin, loss days and trend', async () => {
    await openAll();
    const card = screen.getByTestId('daily-profit-project-p-b');
    for (const word of ['−IDR 21,000,000', '−7%', '9 days', 'Negative']) expect(card).toHaveTextContent(word);
  });
});
