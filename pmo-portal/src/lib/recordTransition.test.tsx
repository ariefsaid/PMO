/**
 * #2148: opening a record from a list moves the row's name into the record title, and Back returns it.
 * jsdom has no View Transitions, so each test installs (or leaves out) a stand-in for the browser's call.
 */
import { readFileSync } from 'node:fs';
import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createBrowserRouter, MemoryRouter, Outlet, UNSAFE_ViewTransitionContext } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { RecordTransitionName, RecordTransitionDirection } from '@/src/components/blocks/RecordTransitionName';
import { projectTableColumns } from '@/pages/projects/projectTableColumns';
import { salesInvoiceColumns } from '@/pages/sales-invoices/salesInvoiceColumns';
import { DataTable } from '@/src/components/templates/table';
import type { ProjectWithRefs } from '@/src/lib/db/projects';
import type { SalesInvoiceRow } from '@/src/lib/db/revenue';
import { figureAgreementFixture } from '@/src/test/fixtures/figureAgreement';
import { RecordHeader } from '@/src/components/templates/RecordHeader';
import { useListReturn, useReturnNavigate } from '@/src/hooks/useListReturn';
import { useRecordContext } from '@/src/hooks/useRecordContext';
import { recordTransitionOptions, registerRecordPages } from './recordTransition';

const ROWS = Array.from({ length: 300 }, (_, index) => `c${index}`);

function CompaniesList() {
  const { openRecord } = useListReturn({ list: 'companies', contentReady: true });
  return <ul>{ROWS.map((id) => (
    <li key={id}><button type="button" onClick={() => openRecord(`/companies/${id}`)}>
      <RecordTransitionName record={`/companies/${id}`}><span data-testid={`row-${id}`}>Company {id}</span></RecordTransitionName>
    </button></li>
  ))}</ul>;
}
function CompanyRecord() {
  const { returnToList } = useListReturn({ list: 'companies' });
  return <><RecordHeader recordPath="/companies/c7" name="Company c7" status={null} /><button type="button" onClick={() => returnToList()}>Back to list</button></>;
}
function InvoiceList() {
  const { openRecord } = useRecordContext('/sales-invoices');
  return <button type="button" onClick={() => openRecord('i1')}><RecordTransitionName record="/sales-invoices/i1"><span>INV-1</span></RecordTransitionName></button>;
}
function InvoiceRecord() {
  const { closeRecord } = useRecordContext('/sales-invoices', 'i1');
  const breadcrumb = useReturnNavigate();
  return <><RecordHeader recordPath="/sales-invoices/i1" name="Invoice INV-1" status={null} /><button type="button" onClick={closeRecord}>Back to list</button><button type="button" onClick={() => breadcrumb('/finance/receivables')}>Receivables</button></>;
}

/** Every element that carries a transition name right now: its text and the name. */
const named = () => [...document.querySelectorAll<HTMLElement>('[style]')]
  .filter((element) => element.style.getPropertyValue('view-transition-name') || (element.style as unknown as Record<string, string>).viewTransitionName)
  .map((element) => `${element.textContent}=${element.style.getPropertyValue('view-transition-name') || (element.style as unknown as Record<string, string>).viewTransitionName}`);

interface Shot { before: string[]; after: string[]; direction: string | undefined }
let shots: Shot[];
let finish: Array<() => void>;
const setReducedMotion = (reduced: boolean) => vi.stubGlobal('matchMedia', (query: string) => ({
  matches: reduced && query.includes('prefers-reduced-motion'), media: query, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {},
}));

function installViewTransitions() {
  const start = vi.fn((update: () => void | Promise<void>) => {
    const shot: Shot = { before: named(), after: [], direction: document.documentElement.dataset.recordTransition };
    shots.push(shot);
    const updated = Promise.resolve(update()).then(() => { shot.after = named(); });
    const finished = updated.then(() => new Promise<void>((resolve) => { finish.push(resolve); }));
    return { ready: updated, updateCallbackDone: updated, finished, skipTransition: vi.fn() };
  });
  Object.defineProperty(document, 'startViewTransition', { configurable: true, value: start });
  return start;
}

function renderAt(path: string) {
  window.history.replaceState(null, '', path);
  const router = createBrowserRouter([{
    element: <><RecordTransitionDirection /><Outlet /></>,
    children: [
      { path: '/companies', element: <CompaniesList /> },
      { path: '/companies/:id', element: <CompanyRecord /> },
      { path: '/finance/receivables', element: <InvoiceList /> },
      { path: '/sales-invoices/:id', element: <InvoiceRecord /> },
    ],
  }]);
  render(<RouterProvider router={router} />);
  return router;
}
const settle = async (count: number) => {
  await waitFor(() => expect(finish).toHaveLength(count));
  await act(async () => { finish[count - 1](); });
};

beforeEach(() => {
  shots = [];
  finish = [];
  sessionStorage.clear();
  setReducedMotion(false);
  registerRecordPages({ isLoaded: () => true, preload: () => {} });
});
afterEach(() => {
  Reflect.deleteProperty(document, 'startViewTransition');
  registerRecordPages(null);
  vi.unstubAllGlobals();
});

describe('record transition', () => {
  it('AC-1, AC-5: names only the clicked row, then only the record title, and nothing afterwards', async () => {
    installViewTransitions();
    renderAt('/companies');
    expect(named()).toEqual([]);
    fireEvent.click(screen.getByTestId('row-c7'));
    await screen.findByRole('heading', { name: 'Company c7' });
    await settle(1);
    expect(shots).toEqual([{ before: ['Company c7=record-companies-c7'], after: ['Company c7=record-companies-c7'], direction: 'open' }]);
    expect(named()).toEqual([]);
    expect(document.documentElement.dataset.recordTransition).toBeUndefined();
  });

  it.each([
    ['the browser Back', () => act(() => { window.history.back(); })],
    ['the page Back button', () => { fireEvent.click(screen.getByRole('button', { name: 'Back to list' })); }],
  ])('AC-2: %s returns the name to its row', async (_name, goBack) => {
    installViewTransitions();
    renderAt('/companies');
    fireEvent.click(screen.getByTestId('row-c7'));
    await settle(1);
    goBack();
    await screen.findByTestId('row-c7');
    await settle(2);
    expect(shots[1]).toEqual({ before: ['Company c7=record-companies-c7'], after: ['Company c7=record-companies-c7'], direction: 'return' });
  });

  it.each(['Back to list', 'Receivables'])('opens a sales invoice and returns with "%s" the same way', async (back) => {
    installViewTransitions();
    renderAt('/finance/receivables');
    fireEvent.click(screen.getByText('INV-1'));
    await settle(1);
    fireEvent.click(await screen.findByRole('button', { name: back }));
    await settle(2);
    expect(shots.map((shot) => [shot.before, shot.after, shot.direction])).toEqual([
      [['INV-1=record-sales-invoices-i1'], ['Invoice INV-1=record-sales-invoices-i1'], 'open'],
      [['Invoice INV-1=record-sales-invoices-i1'], ['INV-1=record-sales-invoices-i1'], 'return'],
    ]);
  });

  it('AC-3: reduced motion opens the record with no transition', async () => {
    const start = installViewTransitions();
    setReducedMotion(true);
    renderAt('/companies');
    fireEvent.click(screen.getByTestId('row-c7'));
    await screen.findByRole('heading', { name: 'Company c7' });
    expect(start).not.toHaveBeenCalled();
  });

  it('AC-4: a browser without View Transitions opens the record and logs nothing', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    renderAt('/companies');
    fireEvent.click(screen.getByTestId('row-c7'));
    await screen.findByRole('heading', { name: 'Company c7' });
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('does not hold the screen for a record page whose code is not here yet', async () => {
    const start = installViewTransitions();
    registerRecordPages({ isLoaded: () => false, preload: () => {} });
    renderAt('/companies');
    fireEvent.click(screen.getByTestId('row-c7'));
    await screen.findByRole('heading', { name: 'Company c7' });
    expect(start).not.toHaveBeenCalled();
  });

  it('fetches the record page code once the list is on the screen, and only where it can be used', async () => {
    installViewTransitions();
    const preload = vi.fn();
    registerRecordPages({ isLoaded: () => false, preload });
    renderAt('/companies');
    await waitFor(() => expect(preload).toHaveBeenCalledExactlyOnceWith('/companies/record'), { timeout: 4000 });
  });

  it('covers projects, sales invoices and companies only, between a record and its own list', () => {
    installViewTransitions();
    const on = { viewTransition: true, flushSync: true };
    expect(recordTransitionOptions('/projects', '/projects/p1')).toEqual(on);
    expect(recordTransitionOptions('/projects/p1/budget', '/projects?view=table')).toEqual(on);
    expect(recordTransitionOptions('/finance/receivables', '/sales-invoices/i1?status=Paid')).toEqual(on);
    expect(recordTransitionOptions('/companies/c1', '/companies')).toEqual(on);
    for (const [from, to] of [
      ['/projects', '/projects/new'], ['/projects', '/projects/work-in-hand'], ['/sales', '/projects/p1'], ['/procurement', '/procurement/r1'],
      ['/projects/p1', '/companies'], ['/projects/p1', '/projects/p1/budget'], ['/contacts', '/contacts/a'],
    ]) expect(recordTransitionOptions(from, to), `${from} to ${to}`).toEqual({});
  });
});

describe('the lists wire the name on the clicked row', () => {
  const t = ((_key: string, fallback?: string) => fallback ?? _key) as never;
  const place = (pathname: string) => ({ pathname, search: '', hash: '', state: null, key: 'k' });
  /** Both rows on the screen while the router moves between the list and the record. */
  const during = (list: string, record: string, cells: React.ReactNode) => render(<MemoryRouter>
    <UNSAFE_ViewTransitionContext.Provider value={{ isTransitioning: true, flushSync: true, currentLocation: place(list), nextLocation: place(record) }}>{cells}</UNSAFE_ViewTransitionContext.Provider>
  </MemoryRouter>);

  it('projects', () => {
    const rows = ['a', 'b'].map((id) => ({ ...figureAgreementFixture.projects.primary, id, name: `Project ${id}`, short_name: null }) as unknown as ProjectWithRefs);
    const { tableColumns } = projectTableColumns({
      filtered: rows, deliverySummary: {}, deliveryPending: false, deliveryError: false, projectMoney: {}, moneyPending: false, moneyError: false,
      canViewMoney: true, viewerId: null, isAtRiskActual: () => false, onOpen: vi.fn(), t,
    });
    during('/projects', '/projects/b', <DataTable rows={rows} columns={tableColumns} rowKey={(row) => row.id} />);
    expect(named()).toEqual(['Project b=record-projects-b']);
  });

  it('sales invoices', () => {
    const rows = ['a', 'b'].map((id) => ({ id, customer_name: 'Client', si_number: `INV-${id}`, currency: 'IDR', status: 'Unpaid' }) as SalesInvoiceRow);
    const { displayColumns } = salesInvoiceColumns({
      t, all: rows, embedded: true, native: false, location: place('/finance/receivables'), orgCurrency: 'IDR', sharedTaxBasis: null,
      projectOptionsById: new Map(), projectsById: new Map(), profilesById: new Map(), invoiceStatus: () => ({ variant: 'neutral' as never, partlySettled: false, label: 'Unpaid' }),
    });
    const number = displayColumns.find((column) => column.key === 'si_number')!;
    during('/finance/receivables', '/sales-invoices/b', rows.map((row) => <div key={row.id}>{number.cell(row)}</div>));
    expect(named()).toEqual(['INV-b=record-sales-invoices-b']);
  });
});

describe('record transition styles', () => {
  const css = readFileSync('index.css', 'utf8');
  const block = css.slice(css.indexOf('Record transition (#2148)'));

  it('uses the house tokens, with a shorter return', () => {
    expect(block).toMatch(/\[data-record-transition\]::view-transition-group\(\*\)[^}]*animation-duration: var\(--motion-drawer-in\)/);
    expect(block).toMatch(/\[data-record-transition=return\]::view-transition-group\(\*\)[^}]*animation-duration: var\(--motion-drawer-out\)/);
  });

  it('AC-3: reduced motion switches every transition part off, a browser Back included', () => {
    expect(block).toMatch(/@media \(prefers-reduced-motion: reduce\) \{\s*::view-transition-group\(\*\), ::view-transition-image-pair\(\*\), ::view-transition-old\(\*\), ::view-transition-new\(\*\) \{ animation: none !important; \}/);
  });
});
