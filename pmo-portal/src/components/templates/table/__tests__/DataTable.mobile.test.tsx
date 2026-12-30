/**
 * AC-IXD-MOBILE-W4-C1 — DataTable mobile card-reflow (SINGLE render)
 *
 * The shared DataTable single-renders EITHER the desktop `<table>` OR a stacked
 * record-card list, chosen by `useIsDesktop()` reading `(min-width: 768px)`.
 * Exactly ONE branch is in the DOM at a time — no duplication, no aria-hidden.
 *
 * Architecture (OD-W4-4):
 * - At ≥768px: only the `<table>` branch renders (the card branch is absent).
 * - At <768px: only the card `<ul role="list">` branch renders (the table branch
 *   is absent). It is the sole structure, so it MUST be fully AT-readable — and it
 *   carries NO aria-hidden (which would hide the only row data from mobile AT).
 *
 * Test strategy: jsdom has no real layout, so these tests drive the branch choice
 * by stubbing `window.matchMedia`:
 *   - the suite-wide default (test/setup.ts) is DESKTOP (`matches:true`) → table branch.
 *   - `mockViewport(false)` below stubs MOBILE → card branch, for the card tests.
 * We verify, at mobile, that the card branch renders (and the table branch does
 * NOT), the AT-reachability (cards in the a11y tree, NO aria-hidden), card anatomy
 * (<li>/<dl>/<dt>/<dd>), activation buttons, rowMenu, and the async states; and at
 * desktop that the table renders and the card branch is absent.
 *
 * Touch-target sweep (C6): Button size="sm" and size="icon" carry `.touch-target`.
 */
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DataTable, type Column } from '../DataTable';
import { Button } from '@/src/components/blocks/ActionButton';

interface Row {
  id: string;
  name: string;
  value: number;
  status: string;
}

const rows: Row[] = [
  { id: 'R-1', name: 'Alpha Corp', value: 125000, status: 'Active' },
  { id: 'R-2', name: 'Beta Ltd', value: 87400, status: 'Pending' },
];

const columns: Column<Row>[] = [
  { key: 'name', header: 'Company', cell: (r) => r.name },
  { key: 'value', header: 'Value', align: 'num', cell: (r) => r.value },
  { key: 'status', header: 'Status', cell: (r) => r.status },
];

/**
 * Stubs `window.matchMedia` so `useIsDesktop()` resolves to the given viewport.
 * `isDesktop=false` → the `(min-width:768px)` query reports `matches:false` →
 * DataTable renders the card branch. Restored by `afterEach` (unstubAllGlobals).
 */
function mockViewport(isDesktop: boolean) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn().mockImplementation((query: string) => ({
      matches: isDesktop,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  );
}

afterEach(() => vi.unstubAllGlobals());

// Helper: get the card branch DOM node (present only at mobile).
function getCardBranch() {
  return document.querySelector('[data-testid="dt-card-branch"]') as HTMLElement | null;
}

// Helper: get the table branch DOM node (present only at desktop).
function getTableBranch() {
  return document.querySelector('[data-testid="dt-table-branch"]') as HTMLElement | null;
}

it('mounts a mobile page in small frames while keeping every row and group total', () => {
  mockViewport(false);
  const frames = new Map<number, FrameRequestCallback>();
  let nextFrame = 0;
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { const id = ++nextFrame; frames.set(id, callback); return id; });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
  const many = Array.from({ length: 15 }, (_, i) => ({ id: `r${i}`, name: `Item ${i}`, value: i, status: 'Active' }));
  const { container } = render(<DataTable rows={many} columns={columns} rowKey={(r) => r.id} accessibleName="Purchases"
    groupBy={() => 'All'} groupHeader={(_label, group) => <span>Total {group.length}</span>} />);
  expect(container.querySelectorAll('[data-record-row]')).toHaveLength(3);
  expect(screen.getByText('Total 15')).toBeInTheDocument();
  expect(screen.getByRole('list', { name: 'Purchases' })).toHaveAttribute('aria-busy', 'true');
  const next = () => { const [id, callback] = [...frames.entries()][0]; frames.delete(id); act(() => callback(0)); };
  next();
  expect(container.querySelectorAll('[data-record-row]')).toHaveLength(9);
  next();
  expect(container.querySelectorAll('[data-record-row]')).toHaveLength(15);
  expect(screen.getByText('Item 14')).toBeInTheDocument();
  expect(screen.getByRole('list', { name: 'Purchases' })).not.toHaveAttribute('aria-busy');
});

it('restarts the mobile batch for a changed page without reviving its previous rows', () => {
  mockViewport(false);
  const frames = new Map<number, FrameRequestCallback>();
  let nextFrame = 0;
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { const id = ++nextFrame; frames.set(id, callback); return id; });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
  const makeRows = (prefix: string) => Array.from({ length: 8 }, (_, i) => ({ id: `${prefix}${i}`, name: `${prefix} item ${i}`, value: i, status: 'Active' }));
  const view = render(<DataTable rows={makeRows('old')} columns={columns} rowKey={(r) => r.id} />);
  expect(view.container.querySelectorAll('[data-record-row]')).toHaveLength(3);
  view.rerender(<DataTable rows={makeRows('new')} columns={columns} rowKey={(r) => r.id} />);
  expect(screen.queryByText('old item 0')).not.toBeInTheDocument();
  expect(screen.getByText('new item 0')).toBeInTheDocument();
  for (let i = 0; frames.size && i < 100; i++) { const [id, callback] = [...frames.entries()][0]; frames.delete(id); act(() => callback(0)); }
  expect(view.container.querySelectorAll('[data-record-row]')).toHaveLength(8);
  expect(screen.getByText('new item 7')).toBeInTheDocument();
  expect(screen.queryByText('old item 7')).not.toBeInTheDocument();
});

describe('DataTable — mobile card-reflow (AC-IXD-MOBILE-W4-C1)', () => {
  // ── Branch selection: single render ─────────────────────────────────────────

  it('at mobile (<768px) renders the card branch and NOT the table branch', () => {
    mockViewport(false);
    render(<DataTable rows={rows} columns={columns} rowKey={(r) => r.id} />);
    expect(getCardBranch()).toBeInTheDocument();
    expect(getTableBranch()).not.toBeInTheDocument();
    // No <table> in the DOM at mobile.
    expect(document.querySelector('table')).toBeNull();
  });

  it('at desktop (≥768px) renders the table branch and NOT the card branch', () => {
    mockViewport(true);
    render(<DataTable rows={rows} columns={columns} rowKey={(r) => r.id} />);
    expect(getTableBranch()).toBeInTheDocument();
    expect(getCardBranch()).not.toBeInTheDocument();
  });

  it('marks each record card for the chrome-only word gate, and never the chrome rows', () => {
    mockViewport(false);
    render(<DataTable rows={rows} columns={columns} rowKey={(r) => r.id} />);
    const items = Array.from(getCardBranch()!.querySelectorAll(':scope > li'));
    const marked = items.filter((li) => li.hasAttribute('data-record-row'));
    // One marker per record — the marker reads it as record data.
    expect(marked).toHaveLength(rows.length);
    expect(marked.map((li) => li.textContent)).toEqual([
      expect.stringContaining('Alpha Corp'),
      expect.stringContaining('Beta Ltd'),
    ]);
  });

  it('lays a card out in two columns, each label over its value', () => {
    mockViewport(false);
    render(<DataTable<Row> rows={rows} columns={columns} rowKey={(r) => r.id} />);
    const card = screen.getAllByRole('listitem')[0];
    const list = card.querySelector('dl') as HTMLElement;
    expect(list.className).toContain('grid-cols-2');
    const label = within(card).getByText('Status');
    expect(label.tagName).toBe('DT');
    expect(label.nextElementSibling?.tagName).toBe('DD');
    expect(label.parentElement?.tagName).toBe('DIV');
  });
  it('a column whose cell renders nothing for a row is left out of THAT card (no orphan label), kept on the others', () => {    mockViewport(false);
    const sparse: Column<Row>[] = [
      ...columns,
      { key: 'note', header: 'Note', cell: (r) => (r.id === 'R-1' ? 'kept' : null) },
    ];
    render(<DataTable rows={rows} columns={sparse} rowKey={(r) => r.id} />);
    const [first, second] = Array.from(getCardBranch()!.querySelectorAll(':scope > li'));
    expect(Array.from(first.querySelectorAll('dt')).map((dt) => dt.textContent)).toContain('Note');
    expect(first.textContent).toContain('kept');
    expect(Array.from(second.querySelectorAll('dt')).map((dt) => dt.textContent)).not.toContain('Note');
    expect(second.querySelectorAll('dt')).toHaveLength(second.querySelectorAll('dd').length);
  });

  it('#3178: a field empty for THAT row (the "—" marker, blank text) shows no label on its card; desktop keeps the column', () => {
    const sparse: Column<Row>[] = [
      ...columns,
      { key: 'area', header: 'Area', cell: (r) => (r.id === 'R-1' ? 'North terminal' : '—') },
    ];
    mockViewport(false);
    const { unmount } = render(<DataTable rows={rows} columns={sparse} rowKey={(r) => r.id} />);
    const [first, second] = Array.from(getCardBranch()!.querySelectorAll(':scope > li'));
    expect(first.textContent).toContain('Area');
    expect(second.textContent).not.toContain('Area');
    unmount();
    mockViewport(true);
    render(<DataTable rows={rows} columns={sparse} rowKey={(r) => r.id} />);
    expect(screen.getByRole('columnheader', { name: 'Area' })).toBeInTheDocument();
  });

  // ── AT reachability (no aria-hidden, single copy) ───────────────────────────

  it('AC-IXD-MOBILE-W4-A11Y: the card branch is in the a11y tree with NO aria-hidden (mobile AT must read cards)', () => {
    mockViewport(false);
    render(<DataTable rows={rows} columns={columns} rowKey={(r) => r.id} />);
    const cardBranch = getCardBranch()!;
    expect(cardBranch).toBeInTheDocument();
    // CRITICAL: at mobile the card branch is the ONLY structure rendered. If it
    // carried aria-hidden="true", a mobile screen-reader user would get ZERO row
    // data. Single-render means no aria-hidden is needed on either branch.
    expect(cardBranch).not.toHaveAttribute('aria-hidden');
    expect(cardBranch).toHaveAttribute('role', 'list');
  });

  it('AC-IXD-MOBILE-W4-A11Y: card row data is AT-reachable via role/accessible-name (single, unambiguous match)', () => {
    mockViewport(false);
    render(
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(r) => r.id}
        onActivate={vi.fn()}
        rowLabel={(r) => `Open ${r.name}`}
      />,
    );
    // One listitem per row — discoverable in the global a11y tree (no scoping needed,
    // the table branch is absent so there is no second copy).
    expect(screen.getAllByRole('listitem')).toHaveLength(rows.length);
    // The activation buttons are AT-reachable by name — a SINGLE match each now that
    // the table branch is not in the DOM.
    expect(screen.getByRole('button', { name: 'Open Alpha Corp' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open Beta Ltd' })).toBeInTheDocument();
  });

  // ── Card anatomy ─────────────────────────────────────────────────────────

  it('each row produces an <li> in the card branch (one per row)', () => {
    mockViewport(false);
    render(<DataTable rows={rows} columns={columns} rowKey={(r) => r.id} />);
    expect(getCardBranch()!.querySelectorAll('li')).toHaveLength(rows.length);
  });

  it('the first column value appears in each card', () => {
    mockViewport(false);
    render(<DataTable rows={rows} columns={columns} rowKey={(r) => r.id} />);
    expect(screen.getByText('Alpha Corp')).toBeInTheDocument();
    expect(screen.getByText('Beta Ltd')).toBeInTheDocument();
  });

  it('remaining columns render as <dt>/<dd> pairs in the card <dl>', () => {
    mockViewport(false);
    render(<DataTable rows={rows} columns={columns} rowKey={(r) => r.id} />);
    const cardBranch = getCardBranch()!;
    const dtTexts = Array.from(cardBranch.querySelectorAll('dt')).map((dt) => dt.textContent);
    expect(dtTexts).toContain('Value');
    expect(dtTexts).toContain('Status');
    expect(cardBranch.textContent).toContain('125000');
    expect(cardBranch.textContent).toContain('Active');
  });

  it('shows field names beside each value in every phone card', () => {
    mockViewport(false);
    render(<DataTable rows={rows} columns={columns} rowKey={(r) => r.id} />);
    const cardBranch = getCardBranch()!;
    expect(within(cardBranch).queryByTestId('dt-mobile-column-legend')).not.toBeInTheDocument();
    const cards = Array.from(cardBranch.querySelectorAll('[data-record-row]'));
    expect(cards).toHaveLength(rows.length);
    for (const card of cards) {
      const labels = Array.from(card.querySelectorAll('dt'));
      expect(labels.map((label) => label.textContent)).toContain('Value');
      expect(labels.map((label) => label.textContent)).toContain('Status');
      expect(labels.every((label) => !label.classList.contains('hidden'))).toBe(true);
    }
    const firstCard = cards[0] as HTMLElement;
    const valueLabel = Array.from(firstCard.querySelectorAll('dt')).find((label) => label.textContent === 'Value');
    const statusLabel = Array.from(firstCard.querySelectorAll('dt')).find((label) => label.textContent === 'Status');
    expect(valueLabel?.nextElementSibling).toHaveTextContent('125000');
    expect(statusLabel?.nextElementSibling).toHaveTextContent('Active');
    expect(cardBranch.textContent).toContain('125000');
    expect(cardBranch.textContent).toContain('Active');
  });

  // ── Activation (rowLabel + onActivate) ───────────────────────────────────

  it('when rowLabel+onActivate supplied, the card title is a <button> with the aria-label', () => {
    mockViewport(false);
    render(
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(r) => r.id}
        onActivate={vi.fn()}
        rowLabel={(r) => `Open ${r.name}`}
      />,
    );
    const btn = screen.getByRole('button', { name: 'Open Alpha Corp' });
    expect(btn.className).toContain('focus-visible:outline-offset-2');
    expect(btn.className).toContain('focus-visible:outline-ring');
    expect((btn as HTMLButtonElement).tabIndex).not.toBe(-1);
  });

  it('#2130: a card that opens a record shows a colour press; a card that opens nothing does not', () => {
    mockViewport(false);
    const { rerender } = render(<DataTable columns={columns} rows={rows} rowKey={(r) => r.id} rowLabel={(r) => r.name} onActivate={vi.fn()} />);
    expect(within(getCardBranch()!).getAllByRole('listitem')[0]).toHaveClass('active:bg-surface-pressed');
    rerender(<DataTable columns={columns} rows={rows} rowKey={(r) => r.id} />);
    expect(within(getCardBranch()!).getAllByRole('listitem')[0]).not.toHaveClass('active:bg-surface-pressed');
  });

  it('clicking the card activation button fires onActivate with the row', async () => {
    mockViewport(false);
    const onActivate = vi.fn();
    render(
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(r) => r.id}
        onActivate={onActivate}
        rowLabel={(r) => `Open ${r.name}`}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Open Alpha Corp' }));
    expect(onActivate).toHaveBeenCalledTimes(1);
    expect(onActivate).toHaveBeenCalledWith(rows[0]);
  });

  // ── Whole-card tap area (#3403) — the card is the phone parity of the desktop's whole-row click ──

  it('#3403 a tap on the card body (away from the title and any control) activates the row', async () => {
    mockViewport(false);
    const onActivate = vi.fn();
    render(
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(r) => r.id}
        onActivate={onActivate}
        rowLabel={(r) => `Open ${r.name}`}
      />,
    );
    // A plain field value in the card's dl — the area a person means by "the middle of the card".
    await userEvent.click(screen.getByText('125000'));
    expect(onActivate).toHaveBeenCalledTimes(1);
    expect(onActivate).toHaveBeenCalledWith(rows[0]);
  });

  it('#3403 a click on a link or button inside the card body never activates the row', async () => {
    mockViewport(false);
    const onActivate = vi.fn();
    const linked: Column<Row>[] = [
      ...columns,
      { key: 'wo', header: 'Work order', cell: (r) => <a href={`#${r.id}`} onClick={(e) => e.preventDefault()}>{`WO-${r.id}`}</a> },
      { key: 'act', header: 'Act', cell: (r) => <button type="button">{`Act ${r.id}`}</button> },
    ];
    render(
      <DataTable
        rows={rows}
        columns={linked}
        rowKey={(r) => r.id}
        onActivate={onActivate}
        rowLabel={(r) => `Open ${r.name}`}
      />,
    );
    await userEvent.click(screen.getByText('WO-R-1'));
    await userEvent.click(screen.getByText('Act R-1'));
    expect(onActivate).not.toHaveBeenCalled();
  });

  it('#3403 a card without onActivate never activates from a body tap', async () => {
    mockViewport(false);
    render(<DataTable rows={rows} columns={columns} rowKey={(r) => r.id} />);
    // No crash and no handler: the plain field value is inert text.
    await userEvent.click(screen.getByText('125000'));
  });

  // ── cardFootColumn (#3403): a column the card carries as a bounded line at its foot ──

  it('#3403 cardFootColumn moves that column out of the dl into a line at the card foot', () => {
    mockViewport(false);
    const cols: Column<Row>[] = [...columns, { key: 'wo', header: 'Work order', cell: (r) => `WO for ${r.name}` }];
    render(<DataTable rows={rows} columns={cols} rowKey={(r) => r.id} cardFootColumn="wo" />);
    const [first, second] = Array.from(getCardBranch()!.querySelectorAll('[data-record-row]'));
    for (const card of [first, second]) {
      const foot = card.querySelector('[data-card-foot="wo"]') as HTMLElement;
      expect(foot).not.toBeNull();
      // Off the label/value grid: the dl carries no Work order row any more.
      expect(Array.from(card.querySelectorAll('dt')).map((dt) => dt.textContent)).not.toContain('Work order');
      // The foot line is the card body's last element, after the dl.
      expect(card.querySelector('dl')!.nextElementSibling).toBe(foot);
      expect(foot.textContent).toContain(card === first ? 'WO for Alpha Corp' : 'WO for Beta Ltd');
      // Visually bounded: a separating rule above the line.
      expect(foot.className).toContain('border-t');
    }
  });

  it('#3403 a cardFootColumn cell that renders nothing for a row leaves no foot line on THAT card', () => {
    mockViewport(false);
    const cols: Column<Row>[] = [
      ...columns,
      { key: 'wo', header: 'Work order', cell: (r) => (r.id === 'R-2' ? 'WO for Beta Ltd' : null) },
    ];
    render(<DataTable rows={rows} columns={cols} rowKey={(r) => r.id} cardFootColumn="wo" />);
    const [first, second] = Array.from(getCardBranch()!.querySelectorAll('[data-record-row]'));
    expect(first.querySelector('[data-card-foot="wo"]')).toBeNull();
    expect(first.querySelector('dl')!.nextElementSibling).toBeNull();
    expect(second.querySelector('[data-card-foot="wo"]')).not.toBeNull();
  });

  // ── rowMenu in card ──────────────────────────────────────────────────────

  it('the rowMenu ⋯ trigger appears in each card (one per row)', () => {
    mockViewport(false);
    render(
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(r) => r.id}
        rowMenu={() => [{ label: 'Edit', onClick: vi.fn() }]}
      />,
    );
    expect(screen.getAllByRole('button', { name: /row actions/i })).toHaveLength(rows.length);
  });

  it('the rowMenu ⋯ trigger in the card carries the touch-target class', () => {
    mockViewport(false);
    render(
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(r) => r.id}
        rowMenu={() => [{ label: 'Edit', onClick: vi.fn() }]}
      />,
    );
    expect(screen.getAllByRole('button', { name: /row actions/i })[0].className).toContain(
      'touch-target',
    );
  });

  it('the rowMenu opens from the card branch trigger and menu items fire their callbacks', async () => {
    mockViewport(false);
    const onEdit = vi.fn();
    render(
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(r) => r.id}
        rowMenu={() => [{ label: 'Edit item', onClick: onEdit }]}
      />,
    );
    await userEvent.click(screen.getAllByRole('button', { name: /row actions/i })[0]);
    const menuItem = await screen.findByRole('menuitem', { name: 'Edit item' });
    await userEvent.click(menuItem);
    expect(onEdit).toHaveBeenCalled();
  });

  // ── Async states (ListState delegation) ──────────────────────────────────

  it('state="loading" renders the loading ListState inside the card branch', () => {
    mockViewport(false);
    render(<DataTable rows={[]} columns={columns} rowKey={(r) => r.id} state="loading" />);
    expect(screen.getByTestId('liststate-loading')).toBeInTheDocument();
  });

  it('state="empty" renders the empty ListState inside the card branch', () => {
    mockViewport(false);
    render(
      <DataTable
        rows={[]}
        columns={columns}
        rowKey={(r) => r.id}
        state="empty"
        emptyTitle="Nothing here"
      />,
    );
    expect(screen.getByText('Nothing here')).toBeInTheDocument();
  });

  it('state="error" renders the error ListState inside the card branch', async () => {
    mockViewport(false);
    const onRetry = vi.fn();
    render(
      <DataTable
        rows={[]}
        columns={columns}
        rowKey={(r) => r.id}
        state="error"
        errorTitle="Load failed"
        onRetry={onRetry}
      />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Load failed');
    await userEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(onRetry).toHaveBeenCalled();
  });

  // ── No data dropped ──────────────────────────────────────────────────────

  it('every non-title column has a <dt> label in the card (no data dropped)', () => {
    mockViewport(false);
    render(<DataTable rows={rows} columns={columns} rowKey={(r) => r.id} />);
    // columns: Company (title), Value, Status → 2 dt per card × 2 rows = 4
    expect(getCardBranch()!.querySelectorAll('dt')).toHaveLength(4);
  });

  // ── Touch-target sweep (C6) ──────────────────────────────────────────────

  it('Button size="sm" carries the touch-target class for coarse-pointer hit-area expansion (C6)', () => {
    render(<Button size="sm">Save</Button>);
    expect(screen.getByRole('button', { name: 'Save' }).className).toContain('touch-target');
  });

  it('Button iconOnly (size="icon") carries the touch-target class (C6)', () => {
    render(<Button iconOnly aria-label="Close" />);
    expect(screen.getByRole('button', { name: 'Close' }).className).toContain('touch-target');
  });
});

describe('DataTable accessible structure name', () => {
  it('names the active mobile list and follows a breakpoint change without duplicate content or stale names', () => {
    let matches = true;
    const listeners = new Set<(event: MediaQueryListEvent) => void>();
    const mediaQueryList = {
      get matches() { return matches; },
      media: '(min-width: 768px)',
      onchange: null,
      addEventListener: vi.fn((_type: string, listener: (event: MediaQueryListEvent) => void) => {
        listeners.add(listener);
      }),
      removeEventListener: vi.fn((_type: string, listener: (event: MediaQueryListEvent) => void) => {
        listeners.delete(listener);
      }),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    } as unknown as MediaQueryList;
    vi.stubGlobal('matchMedia', vi.fn().mockReturnValue(mediaQueryList));

    const { rerender } = render(
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(row) => row.id}
        accessibleName="Perbandingan laba rugi"
      />,
    );
    expect(screen.getByRole('table', { name: 'Perbandingan laba rugi' })).toBeInTheDocument();

    act(() => {
      matches = false;
      listeners.forEach((listener) => listener({ matches, media: mediaQueryList.media } as MediaQueryListEvent));
    });
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    const mobileList = screen.getByRole('list', { name: 'Perbandingan laba rugi' });
    expect(mobileList).toHaveAttribute('data-testid', 'dt-card-branch');
    expect(mobileList.querySelector('dt')).toHaveClass('text-label');
    expect(mobileList.querySelectorAll(':scope > li')).toHaveLength(rows.length);
    expect(screen.getAllByText('Alpha Corp')).toHaveLength(1);
    expect(screen.getAllByText('Beta Ltd')).toHaveLength(1);

    act(() => {
      matches = true;
      listeners.forEach((listener) => listener({ matches, media: mediaQueryList.media } as MediaQueryListEvent));
    });
    expect(screen.getByRole('table', { name: 'Perbandingan laba rugi' })).toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
    expect(screen.getAllByText('Alpha Corp')).toHaveLength(1);
    expect(screen.getAllByText('Beta Ltd')).toHaveLength(1);

    rerender(
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(row) => row.id}
        accessibleName="Updated comparison"
      />,
    );
    expect(screen.queryByRole('table', { name: 'Perbandingan laba rugi' })).not.toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Updated comparison' })).toBeInTheDocument();

    rerender(<DataTable rows={rows} columns={columns} rowKey={(row) => row.id} />);
    expect(screen.getByRole('table')).not.toHaveAttribute('aria-label');
    expect(screen.queryByRole('table', { name: 'Updated comparison' })).not.toBeInTheDocument();
  });

  it('keeps an explicitly undefined name off the original mobile list', () => {
    mockViewport(false);
    render(
      <DataTable rows={rows} columns={columns} rowKey={(row) => row.id} accessibleName={undefined} />,
    );
    expect(screen.getByRole('list')).not.toHaveAttribute('aria-label');
    expect(screen.getAllByRole('listitem')).toHaveLength(rows.length);
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });
});

// Phone checkbox card: the 44px phone floor must grow the HIT AREA only. The global phone rule
// (index.css) stretches every `main button` to 44x44 unless it carries `.touch-target-overlay`,
// which drew each row's 16px checkbox as an empty 44px square beside the title.
describe('mobile card selection checkbox', () => {
  const selection = { selectedIds: new Set<string>(), onChange: vi.fn(), rowLabel: (r: Row) => `Select ${r.name}` };

  it('keeps the row checkbox and select-all at their own size (hit area only is enlarged)', () => {
    mockViewport(false);
    render(<DataTable<Row> columns={columns} rows={rows} rowKey={(r) => r.id} selection={selection} />);
    const rowBox = screen.getByRole('checkbox', { name: 'Select Alpha Corp' });
    const allBox = screen.getByRole('checkbox', { name: /select all rows/i });
    for (const box of [rowBox, allBox]) {
      expect(box).toHaveClass('touch-target', 'touch-target-overlay');
    }
  });
});

// #2061: a list card is two lines: name and status, then customer, value and progress.
describe('two-line phone card (cardLines)', () => {
  const lines = (r: Row) => ({
    name: r.name,
    status: <span>{r.status}</span>,
    customer: { label: 'Customer', content: r.id === 'R-1' ? 'Harbour Authority' : null },
    value: { label: 'Value', content: r.id === 'R-1' ? '$125,000' : '—' },
    progress: { label: 'Progress', content: '45% done' },
  });
  const show = (props: Partial<React.ComponentProps<typeof DataTable<Row>>> = {}) => {
    mockViewport(false);
    render(<DataTable<Row> {...{ rows, columns, rowKey: (r: Row) => r.id, cardLines: lines, ...props } as React.ComponentProps<typeof DataTable<Row>>} />);
    return Array.from(getCardBranch()!.querySelectorAll<HTMLElement>('[data-record-row]'));
  };
  const line = (card: HTMLElement, n: 1 | 2) => card.querySelector<HTMLElement>(`[data-card-line="${n}"]`)!;

  it('draws the name and the status on line one, then customer, value and progress in that order on line two', () => {
    const [first] = show();
    expect(line(first, 1)).toHaveTextContent('Alpha Corp');
    expect(line(first, 1)).toHaveTextContent('Active');
    expect(Array.from(line(first, 2).querySelectorAll('dd')).map((dd) => dd.textContent)).toEqual(['Harbour Authority', '$125,000', '45% done']);
    // The columns are not listed again as label and value pairs.
    expect(first.querySelectorAll('dl')).toHaveLength(1);
  });

  it('valueFirst puts the value at the end of the name line, the progress at the end of line two, and the status on a third line', () => {
    const [first] = show({ cardLines: (r) => ({ ...lines(r), valueFirst: true }) });
    expect(line(first, 1)).toHaveTextContent('$125,000');
    expect(line(first, 1)).not.toHaveTextContent('Active');
    expect(Array.from(line(first, 2).querySelectorAll('dd')).map((dd) => dd.textContent)).toEqual(['Harbour Authority', '45% done']);
    expect(first.querySelector('[data-card-line="3"]')).toHaveTextContent('Active');
  });

  it('names each fact for a screen reader only', () => {
    const [first] = show();
    const labels = Array.from(line(first, 2).querySelectorAll('dt'));
    expect(labels.map((dt) => dt.textContent)).toEqual(['Customer', 'Value', 'Progress']);
    for (const dt of labels) expect(dt).toHaveClass('sr-only');
  });

  it('leaves out a fact the row does not have, and the whole second line when it has none', () => {
    const [, second] = show();
    expect(Array.from(line(second, 2).querySelectorAll('dt')).map((dt) => dt.textContent)).toEqual(['Progress']);
    cleanup();
    const [bare] = show({ cardLines: (r) => ({ name: r.name }) });
    expect(line(bare, 2)).toBeNull();
  });

  it('keeps the open control, the selection and the row menu, each with its own hit area', async () => {
    const onActivate = vi.fn();
    const onChange = vi.fn();
    const onEdit = vi.fn();
    const [first] = show({
      onActivate, rowLabel: (r) => `Open ${r.name}`, rowMenu: () => [{ label: 'Edit', onClick: onEdit }],
      selection: { selectedIds: new Set<string>(), onChange, rowLabel: (r) => `Select ${r.name}` },
    });
    await userEvent.click(within(first).getByRole('checkbox', { name: 'Select Alpha Corp' }));
    expect(onChange).toHaveBeenCalledTimes(1);
    await userEvent.click(within(first).getByRole('button', { name: /row actions/i }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Edit' }));
    expect(onEdit).toHaveBeenCalledTimes(1);
    expect(onActivate).not.toHaveBeenCalled();
    await userEvent.click(within(first).getByRole('button', { name: 'Open Alpha Corp' }));
    await userEvent.click(within(first).getByText('$125,000'));
    expect(onActivate).toHaveBeenCalledTimes(2);
  });

  it('keeps a row note under the two lines, and the open detail block', () => {
    const [first] = show({ cardLines: (r) => ({ ...lines(r), note: 'Ask a reviewer' }), rowDetail: () => <div>Task tree</div>, rowExpander: () => <button type="button">Show tasks</button> });
    expect(first).toHaveTextContent('Ask a reviewer');
    expect(first).toHaveTextContent('Task tree');
    expect(within(first).getByRole('button', { name: 'Show tasks' })).toBeInTheDocument();
  });
});
