import { useState } from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { DataTable, type Column } from '../DataTable';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

interface Row { id: string; name: string }
const rows: Row[] = [{ id: 'A', name: 'Alpha' }, { id: 'B', name: 'Beta' }, { id: 'C', name: 'Gamma' }];

/** A real browser measures overflow in the first layout effect; jsdom has no layout, so give every
 *  element the metrics up front (the stub must exist BEFORE mount to exercise the first measurement). */
function stubLayout(metrics: { scrollWidth: number; clientWidth: number; scrollLeft: number }) {
  for (const key of ['scrollWidth', 'clientWidth', 'scrollLeft'] as const) {
    vi.spyOn(Element.prototype, key, 'get').mockImplementation(() => metrics[key]);
  }
  vi.stubGlobal('matchMedia', vi.fn().mockImplementation((query: string) => ({
    matches: query.includes('min-width: 768px'), media: query, onchange: null,
    addEventListener: vi.fn(), removeEventListener: vi.fn(),
    addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: vi.fn(),
  })));
  return metrics;
}

/** jsdom has no ResizeObserver and no layout: capture the observer and fire its callback by hand,
 *  exactly like a real browser fires it after the scrollport's or table's box changes. */
class TestResizeObserver {
  static instances: TestResizeObserver[] = [];
  constructor(private readonly callback: ResizeObserverCallback) {
    TestResizeObserver.instances.push(this);
  }
  observe(_target: Element) {}
  disconnect() {}
  trigger() {
    this.callback([], this as unknown as ResizeObserver);
  }
}

function mount() {
  const cell = vi.fn((r: Row) => r.name);
  const columns: Column<Row>[] = [{ key: 'name', header: 'Name', cell }];
  render(<DataTable engine="table" rows={rows} columns={columns} rowKey={(r) => r.id} rowMenu={() => [{ label: 'Edit', onClick: vi.fn() }]} />);
  return { cell };
}

describe('DataTable render count (desktop sticky seam)', () => {
  it('AC-TBL-STICKY-001 renders the desktop body once on mount even when the first measurement finds hidden right content', () => {
    stubLayout({ scrollWidth: 500, clientWidth: 300, scrollLeft: 0 });
    const { cell } = mount();

    // The seam is still painted in that first commit...
    expect(screen.getByTestId('dt-table-branch')).toHaveAttribute('data-dt-overflowing', '');
    expect(document.querySelectorAll('[data-dt-seam]')).toHaveLength(rows.length + 1);
    // ...without a second render of the table body (one cell call per row per body render; a Profiler
    // cannot tell, since the seam strips' own pre-paint update is also a commit).
    expect(cell).toHaveBeenCalledTimes(rows.length);
  });

  it('AC-TBL-STICKY-001 does not re-render the body when scrolling reaches either edge', () => {
    const metrics = stubLayout({ scrollWidth: 500, clientWidth: 300, scrollLeft: 0 });
    const { cell } = mount();
    cell.mockClear();
    const scrollport = screen.getByTestId('dt-table-branch');

    metrics.scrollLeft = 200;
    fireEvent.scroll(scrollport);
    expect(scrollport).not.toHaveAttribute('data-dt-overflowing');

    metrics.scrollLeft = 0;
    act(() => { fireEvent.scroll(scrollport); });
    expect(scrollport).toHaveAttribute('data-dt-overflowing', '');
    expect(cell).not.toHaveBeenCalled();
  });

  it('AC-TBL-STICKY-001 tracks a scrollport resize: seam appears when the viewport narrows and disappears when it widens, without re-rendering the body', () => {
    TestResizeObserver.instances = [];
    vi.stubGlobal('ResizeObserver', TestResizeObserver);
    const metrics = stubLayout({ scrollWidth: 300, clientWidth: 300, scrollLeft: 0 });
    const { cell } = mount();
    const scrollport = screen.getByTestId('dt-table-branch');
    expect(scrollport).not.toHaveAttribute('data-dt-overflowing');
    expect(document.querySelectorAll('[data-dt-seam]')).toHaveLength(0);

    act(() => { TestResizeObserver.instances[0].trigger(); }); // still fits: no change
    expect(scrollport).not.toHaveAttribute('data-dt-overflowing');
    expect(document.querySelectorAll('[data-dt-seam]')).toHaveLength(0);

    metrics.clientWidth = 200; // viewport narrows below the table width
    act(() => { TestResizeObserver.instances[0].trigger(); });
    expect(scrollport).toHaveAttribute('data-dt-overflowing', '');
    expect(document.querySelectorAll('[data-dt-seam]')).toHaveLength(rows.length + 1);
    // A resize alone must not re-render the table body — the seam store updates only the strips.
    expect(cell).toHaveBeenCalledTimes(rows.length);

    metrics.clientWidth = 300; // viewport widens back: overflow is gone again
    act(() => { TestResizeObserver.instances[0].trigger(); });
    expect(scrollport).not.toHaveAttribute('data-dt-overflowing');
    expect(document.querySelectorAll('[data-dt-seam]')).toHaveLength(0);
    expect(cell).toHaveBeenCalledTimes(rows.length);
  });

  it('AC-TBL-STICKY-001 tracks the rows: the seam appears when they widen the table past the scrollport and disappears when a smaller page fits; the shrink repaints nothing and the flips add no body render', () => {
    TestResizeObserver.instances = [];
    vi.stubGlobal('ResizeObserver', TestResizeObserver);
    const metrics = stubLayout({ scrollWidth: 300, clientWidth: 300, scrollLeft: 0 });
    const cell = vi.fn((r: Row) => r.name);
    const columns: Column<Row>[] = [{ key: 'name', header: 'Name', cell }];
    const rowMenu = () => [{ label: 'Edit', onClick: vi.fn() }];
    const { rerender } = render(
      <DataTable engine="table" rows={rows} columns={columns} rowKey={(r) => r.id} rowMenu={rowMenu} />,
    );
    const scrollport = screen.getByTestId('dt-table-branch');
    expect(scrollport).not.toHaveAttribute('data-dt-overflowing');
    expect(cell).toHaveBeenCalledTimes(rows.length);

    metrics.scrollWidth = 500; // wider rows land (simulated by the layout metrics)
    act(() => { TestResizeObserver.instances[0].trigger(); });
    expect(scrollport).toHaveAttribute('data-dt-overflowing', '');
    expect(document.querySelectorAll('[data-dt-seam]')).toHaveLength(rows.length + 1);
    expect(cell).toHaveBeenCalledTimes(rows.length); // a measurement flip alone re-renders no body row

    metrics.scrollWidth = 300; // next page shrinks to one UNCHANGED row (the same object) that fits
    rerender(<DataTable engine="table" rows={[rows[0]!]} columns={columns} rowKey={(r) => r.id} rowMenu={rowMenu} />);
    // The shrink removes two rows and repaints NONE of them (#2102 row memo: untouched data)…
    expect(screen.getByText('Alpha')).toBeInTheDocument();
    expect(screen.queryByText('Beta')).not.toBeInTheDocument();
    expect(cell).toHaveBeenCalledTimes(rows.length);
    act(() => { TestResizeObserver.instances[0].trigger(); });
    expect(scrollport).not.toHaveAttribute('data-dt-overflowing');
    expect(document.querySelectorAll('[data-dt-seam]')).toHaveLength(0);
    // ...and the seam flip adds nothing.
    expect(cell).toHaveBeenCalledTimes(rows.length);
  });

  it('#2102 row memo: a list shrink paints the surviving row without re-running its cell', () => {
    stubLayout({ scrollWidth: 300, clientWidth: 300, scrollLeft: 0 });
    const cell = vi.fn((r: Row) => r.name);
    const columns: Column<Row>[] = [{ key: 'name', header: 'Name', cell }];
    const { rerender } = render(<DataTable engine="table" rows={rows} columns={columns} rowKey={(r) => r.id} />);
    expect(screen.getAllByRole('row')).toHaveLength(rows.length + 1); // header + 3
    expect(cell).toHaveBeenCalledTimes(rows.length);

    // The surviving row is the SAME object, so the shrink removes two rows and repaints none.
    rerender(<DataTable engine="table" rows={[rows[0]!]} columns={columns} rowKey={(r) => r.id} />);
    expect(screen.getAllByRole('row')).toHaveLength(2); // header + the survivor
    expect(screen.getByText('Alpha')).toBeInTheDocument();
    expect(screen.queryByText('Beta')).not.toBeInTheDocument();
    expect(cell).toHaveBeenCalledTimes(rows.length);
  });
});

it('speed: fitting tables without actions do not allocate resize observers', () => {
  stubLayout({ scrollWidth: 300, clientWidth: 300, scrollLeft: 0 });
  TestResizeObserver.instances = [];
  vi.stubGlobal('ResizeObserver', TestResizeObserver);
  const columns: Column<Row>[] = [{ key: 'name', header: 'Name', cell: r => r.name }];
  render(<><DataTable engine="table" rows={rows} columns={columns} rowKey={r => r.id} /><DataTable engine="table" rows={rows} columns={columns} rowKey={r => r.id} /></>);
  expect(TestResizeObserver.instances).toHaveLength(0);
});

it('speed: an overflow-store tick leaves table row callbacks untouched', () => {
  const metrics = stubLayout({ scrollWidth: 300, clientWidth: 300, scrollLeft: 0 });
  TestResizeObserver.instances = [];
  vi.stubGlobal('ResizeObserver', TestResizeObserver);
  const rowLabel = vi.fn((r: Row) => r.name);
  const columns: Column<Row>[] = [{ key: 'name', header: 'Name', cell: r => r.name }];
  render(<DataTable engine="table" rows={rows} columns={columns} rowKey={r => r.id} rowLabel={rowLabel} rowMenu={() => [{ label: 'Edit', onClick: vi.fn() }]} />);
  rowLabel.mockClear();
  metrics.clientWidth = 200;
  act(() => TestResizeObserver.instances[0].trigger());
  expect(screen.getByTestId('dt-table-branch')).toHaveAttribute('data-dt-overflowing');
  expect(rowLabel).not.toHaveBeenCalled();
});

it('speed: a resize burst reads table geometry once in the next frame', () => {
  stubLayout({ scrollWidth: 300, clientWidth: 300, scrollLeft: 0 });
  const callbacks: FrameRequestCallback[] = [];
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { callbacks.push(cb); return callbacks.length; });
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  const columns: Column<Row>[] = [{ key: 'name', header: 'Name', cell: r => r.name }];
  render(<DataTable engine="table" rows={rows} columns={columns} rowKey={r => r.id} />);
  const width = vi.spyOn(Element.prototype, 'scrollWidth', 'get');
  width.mockClear();
  fireEvent(window, new Event('resize'));
  fireEvent(window, new Event('resize'));
  fireEvent(window, new Event('resize'));
  act(() => callbacks.forEach(cb => cb(0)));
  expect(width).toHaveBeenCalledTimes(1);
});

it('resizing a column wider marks the table overflowing on a table that initially fits', () => {
  const metrics = stubLayout({ scrollWidth: 300, clientWidth: 300, scrollLeft: 0 });
  const columns: Column<Row>[] = [{ key: 'name', header: 'Name', cell: r => r.name, size: 200, maxSize: 600 }];
  render(<DataTable engine="table" rows={rows} columns={columns} rowKey={r => r.id} />);
  expect(screen.getByTestId('dt-table-branch')).not.toHaveAttribute('data-dt-overflowing');
  metrics.scrollWidth = 600;
  fireEvent.keyDown(screen.getByRole('separator', { name: 'Resize Name column' }), { key: 'End' });
  expect(screen.getByTestId('dt-table-branch')).toHaveAttribute('data-dt-overflowing');
});

it('showing a column marks the table overflowing without changing the rows', () => {
  const metrics = stubLayout({ scrollWidth: 300, clientWidth: 300, scrollLeft: 0 });
  const columns: Column<Row>[] = [{ key: 'name', header: 'Name', cell: r => r.name }];
  const page = render(<DataTable engine="table" rows={rows} columns={columns} rowKey={r => r.id} />);
  metrics.scrollWidth = 600;
  page.rerender(<DataTable engine="table" rows={rows} columns={[...columns, { key: 'extra', header: 'Extra', cell: r => r.id }]} rowKey={r => r.id} />);
  expect(screen.getByTestId('dt-table-branch')).toHaveAttribute('data-dt-overflowing');
});

it('opening a side panel marks tables overflowing using one shared page observer', () => {
  const metrics = stubLayout({ scrollWidth: 300, clientWidth: 300, scrollLeft: 0 });
  const callbacks: FrameRequestCallback[] = [];
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { callbacks.push(cb); return callbacks.length; });
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  const observers: { callback: ResizeObserverCallback; targets: Element[] }[] = [];
  vi.stubGlobal('ResizeObserver', class {
    targets: Element[] = [];
    constructor(callback: ResizeObserverCallback) { observers.push({ callback, targets: this.targets }); }
    observe(target: Element) { this.targets.push(target); }
    disconnect() {}
  });
  const columns: Column<Row>[] = [{ key: 'name', header: 'Name', cell: r => r.name }];
  render(<main><DataTable engine="table" rows={rows} columns={columns} rowKey={r => r.id} /><DataTable engine="table" rows={rows} columns={columns} rowKey={r => r.id} /></main>);
  expect(observers).toHaveLength(1);
  expect(observers[0].targets).toEqual([screen.getByRole('main')]);
  metrics.clientWidth = 200;
  act(() => observers[0].callback([{ target: screen.getByRole('main'), contentRect: { width: 200 } } as unknown as ResizeObserverEntry], {} as ResizeObserver));
  act(() => callbacks.forEach(cb => cb(0)));
  expect(screen.getAllByTestId('dt-table-branch').filter((el) => el.hasAttribute('data-dt-overflowing'))).toHaveLength(2);
});

it('sorting an observed table keeps its resize observer', () => {
  stubLayout({ scrollWidth: 500, clientWidth: 300, scrollLeft: 0 });
  TestResizeObserver.instances = [];
  vi.stubGlobal('ResizeObserver', TestResizeObserver);
  const columns: Column<Row>[] = [{ key: 'name', header: 'Name', cell: r => r.name, sortKey: 'name' }];
  function Sortable() {
    const [sorted, setSorted] = useState(rows);
    return <DataTable engine="table" rows={sorted} columns={columns} rowKey={r => r.id} onSort={() => setSorted([...sorted].reverse())} rowMenu={() => [{ label: 'Edit', onClick: vi.fn() }]} />;
  }
  render(<Sortable />);
  const count = TestResizeObserver.instances.length;
  fireEvent.click(screen.getByRole('button', { name: 'Name' }));
  expect(TestResizeObserver.instances).toHaveLength(count);
});
