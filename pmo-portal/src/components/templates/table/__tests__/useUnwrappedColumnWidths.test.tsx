import React, { useRef } from 'react';
import { act, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useUnwrappedColumnWidths } from '../useUnwrappedColumnWidths';

const columns = [{ key: 'amount', unwrapped: true }];

function MeasuredTable() {
  const ref = useRef<HTMLDivElement>(null);
  const widths = useUnwrappedColumnWidths(ref, columns, null, null);
  return <>
    <output data-testid="width">{widths.least.amount ?? 0}</output>
    <div ref={ref}><table><tbody>
      <tr><td style={{ padding: 0 }}>First</td></tr>
      <tr><td style={{ padding: 0 }}>Second</td></tr>
    </tbody></table></div>
  </>;
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('coalesces separate mutations before a frame into one measurement', async () => {
  const frames = new Map<number, FrameRequestCallback>();
  let nextFrame = 0;
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    const id = ++nextFrame;
    frames.set(id, callback);
    return id;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => { frames.delete(id); });
  const rects = vi.fn(() => [{ left: 0, right: 180, top: 0 }]);
  vi.spyOn(document, 'createRange').mockImplementation(() => ({ selectNodeContents() {}, getClientRects: rects }) as unknown as Range);
  const styles = vi.spyOn(window, 'getComputedStyle');
  const { container, unmount } = render(<MeasuredTable />);
  const flushFrame = () => {
    const callbacks = [...frames.values()];
    frames.clear();
    callbacks.forEach((callback) => callback(0));
  };
  act(flushFrame);
  rects.mockClear();
  styles.mockClear();
  const cell = container.querySelector('td')!;
  for (const value of ['One', 'Two', 'Three']) {
    await act(async () => { cell.textContent = value; await Promise.resolve(); });
  }
  expect(rects).not.toHaveBeenCalled();
  expect(frames.size).toBe(1);
  act(flushFrame);
  expect(rects).toHaveBeenCalledTimes(2);
  expect(styles).toHaveBeenCalledTimes(1);
  expect(screen.getByTestId('width')).toHaveTextContent('180');
  await act(async () => { cell.textContent = 'Pending'; await Promise.resolve(); });
  expect(frames.size).toBe(1);
  unmount();
  expect(frames.size).toBe(0);
});

it('counts a progress bar inside a flex cell at its minimum plus its percentage', async () => {
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
    return this.dataset.w ? Number(this.dataset.w) : 0;
  });
  function BarTable() {
    const ref = useRef<HTMLDivElement>(null);
    const widths = useUnwrappedColumnWidths(ref, columns, null, null);
    return <>
      <output data-testid="width">{widths.least.amount ?? 0}</output>
      <div ref={ref}><table><tbody><tr><td style={{ padding: 0, paddingLeft: 12, paddingRight: 12 }}>
        {/* The browser reports an inline-flex child of a flex box as "flex", as wide as the column. */}
        <span style={{ display: 'flex', columnGap: 6 }} data-w="70"><span data-slot="progress" style={{ minWidth: 48 }} /><span data-w="40">78%</span></span>
      </td></tr></tbody></table></div>
    </>;
  }
  render(<BarTable />);
  // 48 bar + 6 gap + 40 percentage + 24 padding
  await vi.waitFor(() => expect(screen.getByTestId('width')).toHaveTextContent('118'));
});

it('counts a one-line badge with its padding and dot, in a text column too', async () => {
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
    return this.dataset.w ? Number(this.dataset.w) : 0;
  });
  const textColumns = [{ key: 'name', unwrapped: false }, { key: 'stage', unwrapped: false }];
  function BadgeTable() {
    const ref = useRef<HTMLDivElement>(null);
    const widths = useUnwrappedColumnWidths(ref, textColumns, null, null);
    return <>
      <output data-testid="width">{widths.least.stage ?? 0}</output>
      <div ref={ref}><table><tbody><tr><td>Name</td><td style={{ padding: 0, paddingLeft: 8, paddingRight: 8 }}>
        <span data-slot="status-badge" data-w="110" style={{ whiteSpace: 'nowrap' }}>Supplier invoice</span>
      </td></tr></tbody></table></div>
    </>;
  }
  render(<BadgeTable />);
  // 110 badge + 16 padding + 1 for part pixels
  await vi.waitFor(() => expect(screen.getByTestId('width')).toHaveTextContent('127'));
});

it('measures a one-line text that is cut with an ellipsis once, not as two lines', async () => {
  // A browser reports a cut text as two boxes: the whole text and the part that shows.
  vi.spyOn(document, 'createRange').mockImplementation(() => ({
    selectNodeContents() {},
    getClientRects: () => [{ left: 0, right: 153, width: 153, top: 0 }, { left: 0, right: 129, width: 129, top: 0 }],
  }) as unknown as Range);
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(129);
  const names = [{ key: 'name', unwrapped: false }];
  function CodeTable() {
    const ref = useRef<HTMLDivElement>(null);
    const widths = useUnwrappedColumnWidths(ref, names, null, null);
    return <>
      <output data-testid="width">{widths.least.name ?? 0}</output>
      <div ref={ref}><table><tbody><tr><td style={{ padding: 0 }}>
        <span style={{ display: 'inline-block', whiteSpace: 'nowrap' }}>CLIENT-1798007813971</span>
      </td></tr></tbody></table></div>
    </>;
  }
  render(<CodeTable />);
  await vi.waitFor(() => expect(screen.getByTestId('width')).not.toHaveTextContent(/^0$/));
  expect(screen.getByTestId('width')).toHaveTextContent(/^153$/);
});

it('counts the longest part between hyphens as the longest word, because a line can break after a hyphen', async () => {
  vi.spyOn(document, 'createRange').mockImplementation(() => ({
    selectNodeContents() {},
    getClientRects: () => [{ left: 0, right: 200, width: 200, top: 0 }],
  }) as unknown as Range);
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(200);
  const names = [{ key: 'name', unwrapped: false }];
  function NameTable() {
    const ref = useRef<HTMLDivElement>(null);
    const widths = useUnwrappedColumnWidths(ref, names, null, null);
    return <>
      <output data-testid="width">{widths.word.name ?? 0}</output>
      <div ref={ref}><table><tbody><tr><td style={{ padding: 0 }}>aaaa-bbbb-cccc-dddd-</td></tr></tbody></table></div>
    </>;
  }
  render(<NameTable />);
  // 5 of 20 letters, with 10 percent spare: 55 px of the 200.
  await vi.waitFor(() => expect(screen.getByTestId('width')).toHaveTextContent(/^5[56]$/));
});
