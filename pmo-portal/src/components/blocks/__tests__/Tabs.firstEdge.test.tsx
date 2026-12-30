import { describe, it, expect, vi } from 'vitest';
import { useState } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import userEvent from '@testing-library/user-event';
import { act, render, screen } from '@testing-library/react';
import { Tabs } from '../Tabs';

const items = [
  { value: 'a', label: 'Alpha' },
  { value: 'b', label: 'Beta' },
];

describe('Tabs first-tab left edge', () => {

  it('brings the last tab into view when the user reaches it by keyboard', async () => {
    const scrollBy = vi.fn();
    const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return { left: 0, right: this.getAttribute('role') === 'tab' ? 480 : 390 } as DOMRect;
    });
    const previous = HTMLElement.prototype.scrollBy;
    HTMLElement.prototype.scrollBy = scrollBy;
    function Harness() {
      const [value, setValue] = useState('a');
      return <Tabs items={[...items, { value: 'rate', label: 'Attendance rate' }]} value={value} onChange={setValue} ariaLabel="Views" idBase="reach" />;
    }
    try {
      render(<Harness />);
      screen.getByRole('tab', { name: 'Alpha' }).focus();
      await userEvent.keyboard('{End}');
      expect(screen.getByRole('tab', { name: 'Attendance rate' })).toHaveAttribute('aria-selected', 'true');
      expect(scrollBy).toHaveBeenCalledWith({ left: 90, behavior: expect.any(String) });
    } finally {
      rect.mockRestore();
      HTMLElement.prototype.scrollBy = previous;
    }
  });

  it('puts a linked off-screen tab in place before the first paint, and glides only when the tab changes (#3495)', async () => {
    const scrollBy = vi.fn();
    const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return { left: 0, right: this.getAttribute('role') === 'tab' ? 480 : 390 } as DOMRect;
    });
    const previous = HTMLElement.prototype.scrollBy;
    HTMLElement.prototype.scrollBy = scrollBy;
    function Harness() {
      const [value, setValue] = useState('b');
      return <Tabs items={items} value={value} onChange={setValue} ariaLabel="Views" idBase="linked" />;
    }
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    const env = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
    try {
      // Without act: what is done when one synchronous draw returns is all that the first paint can show.
      env.IS_REACT_ACT_ENVIRONMENT = false;
      flushSync(() => root.render(<Harness />));
      const beforePaint = scrollBy.mock.calls.length;
      env.IS_REACT_ACT_ENVIRONMENT = true;
      expect(beforePaint).toBeGreaterThan(0);
      for (const [move] of scrollBy.mock.calls) expect(move.behavior).toBe('instant');
      scrollBy.mockClear();
      await userEvent.click(screen.getByRole('tab', { name: 'Alpha' }));
      expect(scrollBy).toHaveBeenCalledWith({ left: 90, behavior: 'smooth' });
    } finally {
      env.IS_REACT_ACT_ENVIRONMENT = true;
      act(() => root.unmount());
      host.remove();
      rect.mockRestore();
      HTMLElement.prototype.scrollBy = previous;
    }
  });

  it('reveals the selected tab even when a caller requests the legacy first-tab position', async () => {
    const scrollBy = vi.fn();
    const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return { left: 0, right: this.getAttribute('role') === 'tab' ? 480 : 390 } as DOMRect;
    });
    const previous = HTMLElement.prototype.scrollBy;
    HTMLElement.prototype.scrollBy = scrollBy;
    function Harness() {
      const [value, setValue] = useState('b');
      return <Tabs items={items} value={value} onChange={setValue} ariaLabel="Views" idBase="start" startAtFirst />;
    }
    try {
      render(<Harness />);
      expect(scrollBy).toHaveBeenCalled();
      const initialCalls = scrollBy.mock.calls.length;
      await userEvent.click(screen.getByRole('tab', { name: 'Alpha' }));
      expect(scrollBy.mock.calls.length).toBeGreaterThan(initialCalls);
    } finally {
      rect.mockRestore();
      HTMLElement.prototype.scrollBy = previous;
    }
  });
});

it('keeps the selected tab entirely inside the scrolling track after a resize', () => {
  const resized: Array<() => void> = [];
  let trackRight = 400;
  const scrollBy = vi.fn();
  const previousScroll = HTMLElement.prototype.scrollBy;
  const previousObserver = globalThis.ResizeObserver;
  globalThis.ResizeObserver = class { callback: () => void; constructor(callback: () => void) { this.callback = callback; } observe(target: Element) { if (target.getAttribute('role') === 'tablist') resized.push(this.callback); } disconnect() {} unobserve() {} } as unknown as typeof ResizeObserver;
  HTMLElement.prototype.scrollBy = scrollBy;
  const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    return { left: this.getAttribute('role') === 'tab' ? 200 : 0, right: this.getAttribute('role') === 'tab' ? 340 : trackRight } as DOMRect;
  });
  try {
    render(<Tabs items={items} value="b" onChange={() => {}} ariaLabel="Resize views" idBase="resize" />);
    scrollBy.mockClear();
    trackRight = 310;
    Object.defineProperty(screen.getByRole('tablist'), 'clientWidth', { configurable: true, value: 310 });
    act(() => [...resized].forEach((callback) => callback()));
    expect(scrollBy).toHaveBeenCalledWith(expect.objectContaining({ left: 30 }));
  } finally {
    rect.mockRestore();
    HTMLElement.prototype.scrollBy = previousScroll;
    globalThis.ResizeObserver = previousObserver;
  }
});

it('speed: fitting first tab mount skips active-tab geometry work', () => {
  const width = vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(390);
  const scrollWidth = vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockReturnValue(390);
  const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect');
  try {
    render(<Tabs items={items} value="a" onChange={() => {}} ariaLabel="Fast views" idBase="fast" />);
    expect(rect).not.toHaveBeenCalled();
  } finally { width.mockRestore(); scrollWidth.mockRestore(); rect.mockRestore(); }
});

it('changing language reveals the selected tab and scroll controls when translated labels grow', () => {
  let contentWidth = 390;
  const width = vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(390);
  const scrollWidth = vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockImplementation(() => contentWidth);
  const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    return { left: 0, right: this.getAttribute('role') === 'tab' ? (contentWidth > 390 ? 600 : 250) : 390 } as DOMRect;
  });
  const previous = HTMLElement.prototype.scrollBy;
  const scrollBy = vi.fn();
  HTMLElement.prototype.scrollBy = scrollBy;
  try {
    const page = render(<Tabs items={items} value="b" onChange={() => {}} ariaLabel="Views" idBase="translated" />);
    scrollBy.mockClear();
    contentWidth = 700;
    page.rerender(<Tabs items={[{ value: 'a', label: 'Ringkasan proyek' }, { value: 'b', label: 'Dokumen pendukung' }]} value="b" onChange={() => {}} ariaLabel="Views" idBase="translated" />);
    expect(screen.getByRole('button', { name: 'Scroll tabs right' })).toBeInTheDocument();
    expect(scrollBy).toHaveBeenCalledWith(expect.objectContaining({ left: 210 }));
  } finally { width.mockRestore(); scrollWidth.mockRestore(); rect.mockRestore(); HTMLElement.prototype.scrollBy = previous; }
});
