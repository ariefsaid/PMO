import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { goToMaterialPart } from './materialSections';

/**
 * #3853 a link to one part of the Materials tab. The parts above it read their own data, so they can still grow while the page
 * moves. jsdom has no layout: the page here is 600 px high, and `above` is the height of everything over the linked part.
 */
let above = 0;
let top = 0;
let observers: Array<{ grow: () => void; live: boolean }> = [];
let page: HTMLElement;
let part: HTMLElement;
const box = (y: number) => ({ top: y }) as DOMRect;
const grow = (height: number) => { above = height; for (const o of observers) if (o.live) o.grow(); };
const offset = () => above - top;

beforeEach(() => {
  above = 1000; top = 0; observers = [];
  vi.stubGlobal('ResizeObserver', class {
    private entry: { grow: () => void; live: boolean };
    constructor(callback: () => void) { this.entry = { grow: callback, live: false }; observers.push(this.entry); }
    observe() { this.entry.live = true; }
    disconnect() { this.entry.live = false; }
  });
  document.body.innerHTML = '<main><div><p id="part">Part</p></div></main>';
  page = document.querySelector('main')!;
  part = document.getElementById('part')!;
  page.getBoundingClientRect = () => box(0);
  part.getBoundingClientRect = () => box(offset());
  Object.defineProperty(page, 'scrollHeight', { configurable: true, get: () => above + 600 });
  page.scrollBy = vi.fn((options: ScrollToOptions) => { top += options.top ?? 0; }) as never;
});
afterEach(() => { grow(0); document.body.innerHTML = ''; grow(0); vi.unstubAllGlobals(); });

describe('goToMaterialPart', () => {
  it('moves the page and the reading position to the part', () => {
    goToMaterialPart(part);
    expect(offset()).toBe(24);
    expect(part).toHaveFocus();
  });

  it('keeps the part in place when a part above it answers later and grows', () => {
    goToMaterialPart(part);
    grow(1320);
    expect(offset()).toBe(24);
    grow(1500);
    expect(offset()).toBe(24);
    // The correction is one step: a second moving target would be missed again.
    expect(page.scrollBy).toHaveBeenLastCalledWith(expect.objectContaining({ behavior: 'instant' }));
  });

  it('does not touch the running movement when nothing changed its height', () => {
    goToMaterialPart(part);
    grow(1000);
    expect(page.scrollBy).toHaveBeenCalledTimes(1);
  });

  it.each(['wheel', 'pointerdown', 'keydown'])('leaves the page alone once the person acts (%s)', (action) => {
    goToMaterialPart(part);
    part.dispatchEvent(new Event(action, { bubbles: true }));
    grow(1320);
    expect(page.scrollBy).toHaveBeenCalledTimes(1);
  });

  it('follows only the part asked for last', () => {
    goToMaterialPart(part);
    const other = document.createElement('p');
    other.getBoundingClientRect = () => box(offset() + 300);
    page.firstElementChild!.append(other);
    goToMaterialPart(other);
    grow(1320);
    expect(offset() + 300).toBe(24);
    expect(observers.filter((o) => o.live)).toHaveLength(1);
  });

  it('stops when the part leaves the page', () => {
    goToMaterialPart(part);
    part.remove();
    grow(1320);
    expect(page.scrollBy).toHaveBeenCalledTimes(1);
    expect(observers.filter((o) => o.live)).toHaveLength(0);
  });
});
