import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import {
  SAMPLE_PAGE_MIXED, SAMPLE_PAGE_NONE, SAMPLE_PAGE_ONLY_HIDDEN, SAMPLE_PAGE_SOME, SAMPLE_TOTALS_MIXED, SAMPLE_TOTALS_NONE,
  SAMPLE_TOTALS_ONLY_HIDDEN, SAMPLE_TOTALS_SOME,
} from '@/src/lib/dailySales/sampleAnswers';
import type { DailySalesPageAnswer, DailySalesTotalsAnswer } from '@/src/lib/dailySales/contract';
import { renderAt } from './dailySales.test-helpers';

/** #3953 the phone layout (pictures ds-phone and ds-mixed-phone): cards, the figure above the list, a lock where the amount stands. */
const h = vi.hoisted(() => ({
  page: undefined as unknown, totals: undefined as unknown,
  people: [] as Array<{ id: string; code: string; name: string }>,
  workOrders: [] as Array<{ id: string; wo_number: string; title: string }>,
  woCalls: [] as Array<{ query: string; offset: number }>,
}));
vi.mock('@/src/hooks/useOrgId', () => ({ useOrgId: () => 'o1' }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'o1' } }) }));
vi.mock('@/src/hooks/useCrews', () => ({ useCrews: () => ({ data: [] }) }));
vi.mock('@/src/hooks/useOrgToday', () => ({ orgDayNow: () => '2026-10-15' }));
vi.mock('@/src/lib/repositories', () => ({
  repositories: {
    dailySiteReport: { salesPage: async () => h.page, salesTotals: async () => h.totals, searchWorkOrders: async ({ query, offset }: { query: string; offset: number }) => {
        h.woCalls.push({ query, offset });
        const all = h.workOrders.filter((w) => !query || `${w.wo_number} ${w.title}`.toLowerCase().includes(query.toLowerCase()));
        return { rows: all.slice(offset, offset + 50), hasMore: offset + 50 < all.length };
      },
      getWorkOrderChoice: vi.fn(), listLinkPeople: async () => h.people, personName: vi.fn() },
    project: { searchPickerOptions: vi.fn(async () => ({ rows: [], hasMore: false })), identitiesByIds: vi.fn(async () => []) },
  },
}));
import DailySales from './DailySales';

/** The heading row of a day: its name on the left, its amounts on the right. */
const dayRow = (key: string) => screen.getByTestId(`daily-sales-day-${key}`).closest('tr, li') as HTMLElement;

const serve = (page: DailySalesPageAnswer, totals: DailySalesTotalsAnswer) => { h.page = page; h.totals = totals; };
const open = async () => {
  renderAt(<DailySales />);
  await screen.findByTestId('daily-sales-figure-validated').catch(() => screen.findByText('Not shown'));
  await screen.findAllByText(/Fabrikasi pipa baja|Bekisting kolom|Cor beton|Las sambungan pipa/);
};

beforeEach(() => {
  h.people = []; h.workOrders = []; h.woCalls.length = 0;
  vi.stubGlobal('matchMedia', vi.fn((media: string) => ({ matches: false, media, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  serve(SAMPLE_PAGE_SOME, SAMPLE_TOTALS_SOME);
});

describe('daily sales on a phone', () => {
  it('draws a card for each line, with the amount of the line on it', async () => {
    await open();
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.getAllByText('Fabrikasi pipa baja').length).toBeGreaterThan(0);
    expect(screen.getAllByText('IDR 25,500,000').length).toBeGreaterThan(0);
  });

  it('puts the figures above the list, and an Export that names its rows', async () => {
    await open();
    expect(screen.getByTestId('daily-sales-figure-validated')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export 214 rows' })).toBeInTheDocument();
  });

  it('ds-mixed-phone: a lock stands where the amount stands, and the day heading says "Your projects only"', async () => {
    serve(SAMPLE_PAGE_MIXED, SAMPLE_TOTALS_MIXED);
    await open();
    const card = screen.getAllByText('Bekisting kolom')[0].closest('li, article, div[role="listitem"], tr') as HTMLElement;
    expect(within(card).getByTestId('money-hidden')).toHaveTextContent('Not shown');
    expect(within(card).queryByText(/IDR|No rate/)).toBeNull();
    expect(dayRow('2026-10-31')).toHaveTextContent('Your projects only');
    expect(screen.getByTestId('daily-sales-figure-validated')).toHaveTextContent('Validated, your projects');
    expect(screen.getByTestId('daily-sales-figure-validated')).toHaveTextContent('137 of 186 lines');
    // The project stands under the line, as the picture has it.
    expect(within(card).getByText('Jembatan Selatan')).toBeInTheDocument();
  });

  it('ds-mixed-phone: a filter on projects the person does not manage shows locks instead of figures', async () => {
    serve(SAMPLE_PAGE_ONLY_HIDDEN, SAMPLE_TOTALS_ONLY_HIDDEN);
    await open();
    expect(screen.getByTestId('daily-sales-figure-validated')).toHaveTextContent('Not shown');
    expect(screen.getByTestId('daily-sales-figure-validated')).not.toHaveTextContent(/IDR/);
  });

  it('a person who sees no money gets no money line on any card (INV-4)', async () => {
    serve(SAMPLE_PAGE_NONE, SAMPLE_TOTALS_NONE);
    renderAt(<DailySales />);
    await screen.findAllByText('Fabrikasi pipa baja');
    expect(screen.queryByText(/IDR|No rate/)).toBeNull();
    expect(screen.queryByTestId('money-hidden')).toBeNull();
    expect(screen.getByTestId('daily-sales-no-money')).toBeInTheDocument();
  });
});

describe('daily sales on a phone: the total, the findings, the export and the filter sheet (ds-phone)', () => {
  it('closed, the total shows "Validated" and its amount only, and the findings wait inside it', async () => {
    await open();
    const total = screen.getByTestId('daily-sales-phone-total');
    const toggle = within(total).getByRole('button', { name: /^Validated/ });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).toHaveTextContent(/Validated\s*IDR/);
    expect(toggle).not.toHaveTextContent('In process');
    // The findings are not under the title, and not visible while the total is closed.
    expect(screen.getByTestId('daily-sales-findings')).not.toBeVisible();
    expect(screen.getByTestId('list-page-header')).not.toContainElement(screen.getByTestId('daily-sales-findings'));
  });

  it('opened, the total lists both figures, then the two findings one to a line', async () => {
    await open();
    await userEvent.click(within(screen.getByTestId('daily-sales-phone-total')).getByRole('button', { name: /^Validated/ }));
    const region = screen.getByRole('region', { name: 'Totals' });
    expect(region).toBeVisible();
    const text = region.textContent ?? '';
    expect(text.indexOf('Validated')).toBeLessThan(text.indexOf('In process'));
    expect(text.indexOf('In process')).toBeLessThan(text.indexOf('11 lines not checked'));
    expect(text.indexOf('11 lines not checked')).toBeLessThan(text.indexOf('3 lines without a rate'));
    const findings = screen.getByTestId('daily-sales-findings');
    expect(findings).toHaveClass('flex-col');
    expect(within(findings).getAllByRole('button')).toHaveLength(2);
  });

  it('the Export beside the title is the icon only, with its words spoken', async () => {
    await open();
    const exportButton = screen.getByRole('button', { name: 'Export 214 rows' });
    expect(exportButton.textContent?.trim()).toBe('');
    expect(exportButton.querySelector('svg')).not.toBeNull();
  });

  it('the filter button opens a sheet with Project, Work order, Foreman, Crew and Status, then Clear filters and "Show 214 rows"', async () => {
    await open();
    expect(screen.getByTestId('daily-sales-phone-filter')).toHaveTextContent(/^Filter$/);
    await userEvent.click(screen.getByTestId('daily-sales-phone-filter'));
    const sheet = await screen.findByTestId('daily-sales-filter-sheet');
    for (const name of ['Project', 'Work order', 'Foreman', 'Crew', 'Status']) expect(within(sheet).getAllByText(name).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'Clear filters' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Show 214 rows' })).toBeInTheDocument();
  });

  it('a status chosen in the sheet goes to the address and counts on the button', async () => {
    renderAt(<DailySales />, '/daily-sales?status=returned');
    await screen.findAllByText(/Fabrikasi pipa baja|Las sambungan pipa/);
    expect(screen.getByTestId('daily-sales-phone-filter')).toHaveTextContent('Filter 1');
    await userEvent.click(screen.getByTestId('daily-sales-phone-filter'));
    expect(await screen.findByRole('button', { name: 'Clear filters' })).toBeEnabled();
  });
});

describe('daily sales on a phone: the pickers of the sheet find a name past the first page', () => {
  const pick = async (label: string) => {
    await userEvent.click(screen.getByTestId('daily-sales-phone-filter'));
    const sheet = await screen.findByTestId('daily-sales-filter-sheet');
    await userEvent.click(within(sheet).getByRole('combobox', { name: label }));
  };

  it('Foreman: more than 50 people, the list says so with "Show more", and a typed name outside the first 50 is found', async () => {
    h.people = Array.from({ length: 120 }, (_, i) => ({ id: `f${i}`, code: `P${i}`, name: `Person ${String(i + 1).padStart(3, '0')}` }));
    await open();
    await pick('Foreman');
    expect(await screen.findByText('Person 001')).toBeInTheDocument();
    expect(screen.queryByText('Person 117')).toBeNull();
    expect(screen.getByRole('button', { name: 'Show more' })).toBeInTheDocument();
    await userEvent.type(screen.getByPlaceholderText(/search/i), 'Person 117');
    expect(await screen.findByText('Person 117', {}, { timeout: 3000 })).toBeInTheDocument();
    expect(screen.queryByText('Person 001')).toBeNull();
  });

  it('Work order: more than one page, "Show more" brings the next page, and a typed number outside the first page is found', async () => {
    h.workOrders = Array.from({ length: 120 }, (_, i) => ({ id: `w${i}`, wo_number: `WO-${String(i + 1).padStart(4, '0')}`, title: 'Pipe line' }));
    renderAt(<DailySales />, '/daily-sales?project=p-a');
    await screen.findAllByText(/Fabrikasi pipa baja|Las sambungan pipa/);
    await pick('Work order');
    expect(await screen.findByText('WO-0001 · Pipe line')).toBeInTheDocument();
    expect(screen.queryByText('WO-0101 · Pipe line')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Show more' }));
    expect(await screen.findByText('WO-0051 · Pipe line')).toBeInTheDocument();
    expect(h.woCalls.some((c) => c.offset === 50)).toBe(true);
    await userEvent.type(screen.getByPlaceholderText(/search/i), 'WO-0117');
    expect(await screen.findByText('WO-0117 · Pipe line', {}, { timeout: 3000 })).toBeInTheDocument();
    expect(h.woCalls.some((c) => c.query === 'WO-0117')).toBe(true);
  });
});

describe('daily sales on a phone: every filter on can be seen and removed in the sheet', () => {
  it('"lines without a rate" and "your projects only" stand as chips at the top of the sheet, removable one by one, and count in the button', async () => {
    renderAt(<DailySales />, '/daily-sales?no_rate=1&money_only=1');
    await screen.findAllByText(/Fabrikasi pipa baja|Las sambungan pipa/);
    expect(screen.getByTestId('daily-sales-phone-filter')).toHaveTextContent('Filter 2');
    await userEvent.click(screen.getByTestId('daily-sales-phone-filter'));
    const chips = await screen.findByTestId('daily-sales-sheet-chips');
    expect(within(chips).getAllByRole('button')).toHaveLength(2);
    await userEvent.click(within(chips).getByRole('button', { name: /lines without a rate/ }));
    expect(screen.getByTestId('location').textContent).not.toContain('no_rate');
    expect(screen.getByTestId('location').textContent).toContain('money_only=1');
    await userEvent.click(within(screen.getByTestId('daily-sales-sheet-chips')).getByRole('button', { name: /Your projects only/ }));
    expect(screen.getByTestId('location').textContent).not.toContain('money_only');
    expect(screen.getByTestId('daily-sales-phone-filter')).toHaveTextContent(/^Filter$/);
  });

  it('a work order with no project in the address stays in the sheet with its name and can be cleared', async () => {
    const { repositories } = await import('@/src/lib/repositories');
    const spy = vi.spyOn(repositories.dailySiteReport, 'getWorkOrderChoice').mockResolvedValue({ id: 'w1', wo_number: 'WO-7', title: 'Pipe line' } as never);
    try {
      renderAt(<DailySales />, '/daily-sales?wo=w1');
      await screen.findAllByText(/Fabrikasi pipa baja|Las sambungan pipa/);
      await userEvent.click(screen.getByTestId('daily-sales-phone-filter'));
      const sheet = await screen.findByTestId('daily-sales-filter-sheet');
      expect(await within(sheet).findByText('WO-7 · Pipe line')).toBeInTheDocument();
      expect(spy).toHaveBeenCalledWith(null, 'w1');
      await userEvent.click(within(sheet).getByRole('button', { name: /clear/i }));
      expect(screen.getByTestId('location').textContent).not.toContain('wo=');
    } finally { spy.mockRestore(); }
  });
});
