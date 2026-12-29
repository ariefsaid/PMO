import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, useLocation } from 'react-router';
import i18next from 'i18next';
import idFinanceHub from '../../../public/locales/id/financeHub.json';
import { getActiveLocale, setActiveLocale } from '@/src/lib/locale/activeLocale';
import type { FinancePosition } from '@/src/lib/finance/financePosition';
import { FinanceAttention } from './FinanceAttention';

function CurrentLocation() {
  const location = useLocation();
  return <output aria-label="Current location">{`${location.pathname}${location.search}`}</output>;
}

const emptyPosition: FinancePosition = {
  receivablesCount: 0,
  receivablesUnknownCount: 0,
  overdue: [],
  overdueTotals: {},
  overdueUnknownCount: 0,
  drafts: { canApprove: [], awaitingOther: [], all: [] },
  toSend: [],
  unappliedPayments: [],
  unappliedTotals: {},
  payables: [],
  payablesTotals: {},
  payablesUnknownCount: 0,
  receivablesAgeing: {},
  payablesAgeing: {},
};

function invoice(id: string) {
  return {
    id,
    org_id: 'org-1',
    project_id: null,
    customer_id: null,
    customer_name: `Client ${id}`,
    si_number: `INV-${id}`,
    invoice_date: '2026-06-15',
    amount: 1_110_000,
    currency: 'IDR',
    tax_treatment: 'inclusive',
    tax_amount: 110_000,
    erp_outstanding_amount: 625_000,
    status: 'Unpaid',
    erp_docstatus: 1,
    erp_modified: null,
    erp_amended_from: null,
    erp_cancelled_at: null,
    created_at: '2026-06-15T00:00:00Z',
    author_user_id: null,
    author_user_ids: [],
    erp_payment_terms_days: 0,
    erp_due_date: '2026-07-15',
    received_date: null,
    efaktur_number: null,
    efaktur_date: null,
  } as unknown as FinancePosition['overdue'][number]['invoice'];
}

function mount(position: FinancePosition, onRetry = vi.fn()) {
  render(
    <MemoryRouter>
      <FinanceAttention
        position={position}
        scope="all"
        canAct
        isPending={false}
        isError={false}
        onRetry={onRetry}
        withLayout={(path) => path}
        orgCurrency="IDR"
      />
      <CurrentLocation />
    </MemoryRouter>,
  );
  return onRetry;
}

function route() {
  return screen.getByLabelText('Current location').textContent;
}

afterEach(cleanup);

describe('Finance attention floor controls', () => {
  it('floor: overdue invoice row opens that invoice drawer', () => {
    const position: FinancePosition = {
      ...emptyPosition,
      overdue: [{ invoice: invoice('104'), daysOverdue: 104, outstanding: 625_000 }],
      overdueTotals: { IDR: 625_000 },
      receivablesCount: 1,
    };
    mount(position);
    fireEvent.click(screen.getByRole('link', { name: 'Open Client 104 invoice INV-104' }));
    expect(route()).toBe('/finance/receivables?open=104');
  });

  it('draws each overdue invoice on one table row, with only the worst days in red', () => {
    // Intended layout change (#3358): the three-line stack is now one row of columns, as in the approved picture.
    mount({ ...emptyPosition, overdue: [{ invoice: invoice('104'), daysOverdue: 104, outstanding: 625_000 }, { invoice: invoice('20'), daysOverdue: 20, outstanding: 125_000 }], overdueTotals: { IDR: 750_000 }, receivablesCount: 2 });
    for (const name of ['Client · invoice', 'Project', 'Due', 'Overdue', 'Outstanding', 'Invoice total']) expect(screen.getByRole('columnheader', { name })).toBeInTheDocument();
    expect(screen.getByText(/104 days/)).toHaveClass('text-destructive-text');
    expect(screen.getByText(/20 days/)).not.toHaveClass('text-destructive-text');
  });

  it.each([['desktop', false], ['phone', true]])('#3256 in Indonesian on %s, an invoice read without its tax shows its balance and no NaN in text or title', async (_width, narrow) => {
    // The phone card carries the gross in a title; the desktop table carries it in a column.
    vi.stubGlobal('matchMedia', (media: string) => ({ matches: narrow === media.includes('max-width'), media, addEventListener() {}, removeEventListener() {} }));
    const previous = getActiveLocale();
    i18next.addResourceBundle('id', 'financeHub', idFinanceHub, true, true);
    await act(async () => { await i18next.changeLanguage('id'); });
    setActiveLocale({ locale: 'id', numberLocale: 'id-ID', timezone: 'UTC' });
    try {
      const withoutTax = { ...invoice('104'), tax_amount: undefined, tax_treatment: undefined } as unknown as ReturnType<typeof invoice>;
      const known = { ...invoice('20'), tax_treatment: 'exclusive' };
      mount({ ...emptyPosition, overdue: [{ invoice: withoutTax, daysOverdue: 104, outstanding: 62_500_000 }, { invoice: known, daysOverdue: 20, outstanding: 12_500_000 }], overdueTotals: { IDR: 75_000_000 }, receivablesCount: 2 });
      const titles = [...document.querySelectorAll('[title]')].map((node) => node.getAttribute('title') ?? '');
      expect(document.body.textContent).toMatch(/Rp\s?625/);
      // The invoice with its tax still states its gross, so the test reads the place the fault was in.
      const grossPlaces = narrow ? titles : [document.body.textContent ?? ''];
      expect(grossPlaces.some((text) => (narrow ? /dari Rp\s?1\.220\.000/ : /Rp\s?1\.220\.000/).test(text))).toBe(true);
      expect(document.body.textContent).not.toContain('NaN');
      expect(titles.filter((title) => title.includes('NaN'))).toEqual([]);
    } finally {
      cleanup();
      vi.unstubAllGlobals();
      setActiveLocale(previous);
      await act(async () => { await i18next.changeLanguage('en'); });
    }
  });

  it('floor: Show all overdue opens the overdue invoice list', () => {
    const position: FinancePosition = {
      ...emptyPosition,
      overdue: Array.from({ length: 6 }, (_, index) => ({ invoice: invoice(String(index + 1)), daysOverdue: 30, outstanding: 10_000 })),
      overdueTotals: { IDR: 60_000 },
      receivablesCount: 6,
    };
    mount(position);
    fireEvent.click(screen.getByRole('link', { name: 'Show all 6 overdue' }));
    expect(route()).toBe('/finance/receivables?overdue=true');
  });

  it('floor: second approver Review opens the second approval queue', () => {
    const position: FinancePosition = {
      ...emptyPosition,
      drafts: { canApprove: [], awaitingOther: [{ id: 'draft-2' } as never], all: [{ id: 'draft-2' } as never] },
    };
    mount(position);
    fireEvent.click(screen.getByRole('link', { name: 'Review' }));
    expect(route()).toBe('/finance/receivables?todo=second');
  });

  it('floor: Open payables opens the unpaid supplier invoice list', () => {
    const position: FinancePosition = {
      ...emptyPosition,
      payables: [{ procurement: { id: 'proc-1', vendor_id: 'supplier-1', vendor: { name: 'Supplier A' } } as never, ageDays: 40, amount: 100_000 }],
      payablesTotals: { IDR: 100_000 },
    };
    mount(position);
    fireEvent.click(screen.getByRole('link', { name: 'Open payables' }));
    expect(route()).toBe('/finance/payables');
  });

  it('floor: attention Retry requests the finance data again', () => {
    const retry = vi.fn();
    render(
      <MemoryRouter>
        <FinanceAttention position={emptyPosition} scope="all" canAct isPending={false} isError onRetry={retry} withLayout={(path) => path} />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(retry).toHaveBeenCalledOnce();
  });

  describe('the projects read behind the overdue rows (#3630)', () => {
    const inProject = { ...invoice('104'), project_id: 'p-1' } as ReturnType<typeof invoice>;
    const position: FinancePosition = { ...emptyPosition, overdue: [{ invoice: inProject, daysOverdue: 104, outstanding: 625_000 }], overdueTotals: { IDR: 625_000 }, receivablesCount: 1 };
    const mountWith = (projectsRead: React.ComponentProps<typeof FinanceAttention>['projectsRead'], retry = vi.fn()) => {
      render(<MemoryRouter><FinanceAttention position={position} scope="all" canAct isPending={false} isError={false} onRetry={retry} withLayout={(path) => path} orgCurrency="IDR" projectsRead={projectsRead} /></MemoryRouter>);
      return retry;
    };

    it('held: the project is loading, not unavailable', () => {
      mountWith({ isPending: true, isError: false, refetch: vi.fn() });
      expect(screen.getByRole('cell', { name: 'Loading…' })).toBeInTheDocument();
      expect(screen.queryByText('Project unavailable')).toBeNull();
      expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
    });

    it('failed: the list keeps its rows, names the failure, and Retry reads the projects only', () => {
      const refetch = vi.fn();
      const retry = mountWith({ isPending: false, isError: true, refetch });
      expect(screen.getByRole('link', { name: 'Open Client 104 invoice INV-104' })).toBeInTheDocument();
      expect(screen.queryByText('Project unavailable')).toBeNull();
      expect(screen.getByText('Projects could not be loaded.')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
      expect(refetch).toHaveBeenCalledOnce();
      expect(retry).not.toHaveBeenCalled();
    });

    it('answered: a project the reader cannot see is still "Project unavailable"', () => {
      mountWith({ isPending: false, isError: false, refetch: vi.fn() });
      expect(screen.getAllByText('Project unavailable').length).toBeGreaterThan(0);
    });
  });
});
