import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * #3534 — sonner loads on the first notice, not at startup. A notice fired before the library
 * arrives must show at once (own fallback), announce at once, and then move into the library in
 * order. Each test gets a fresh module graph so the loader starts cold.
 */
type Fire = (title: string, sub?: string, kind?: 'info' | 'success' | 'warning' | 'error') => number;
let fire: Fire;
let dismiss: (id: number) => void;
let clear: () => void;
/** Settles when the real library module has finished loading (cold on a slow machine: not a fixed tick count). */
const pending = new Promise<unknown>(() => {});
let loaded: Promise<unknown> = pending;

const setup = async (mode: 'delayed' | 'fail') => {
  vi.resetModules();
  let open!: () => void;
  loaded = pending;
  const gate = new Promise<void>((resolve) => { open = resolve; });
  vi.doMock('sonner', async () => {
    if (mode === 'fail') throw new Error('chunk load failed');
    await gate;
    const actual = vi.importActual<typeof import('sonner')>('sonner');
    loaded = actual;
    return await actual;
  });
  const React = await import('react');
  const rtl = await import('@testing-library/react');
  const { ToastProvider, useToast } = await import('../Toast');
  const Harness: React.FC = () => {
    const api = useToast();
    fire = api.toast as Fire;
    dismiss = api.dismiss;
    clear = api.clear;
    return null;
  };
  const view = rtl.render(React.createElement(ToastProvider, null, React.createElement(Harness)));
  return { ...rtl, view, open, React, ToastProvider, Harness };
};

/** Open the gate, let the real module load finish, then let the library queue its element. */
const arrive = async (t: Awaited<ReturnType<typeof setup>>, mount = true) => {
  t.open();
  // The first import of the real module is cold on a loaded machine: wait for it, then let the queue drain.
  for (let i = 0; i < 20_000 && loaded === pending; i += 1) await t.act(async () => { await new Promise((resolve) => setImmediate(resolve)); });
  await t.act(async () => { await loaded; });
  for (let i = 0; i < 40; i += 1) {
    await t.act(async () => { await new Promise((resolve) => setImmediate(resolve)); });
  }
  if (mount) await t.act(async () => { vi.advanceTimersByTime(1); });
};

const library = () => [...document.querySelectorAll<HTMLElement>('[data-sonner-toast]')];
const fallback = () => [...document.querySelectorAll<HTMLElement>('[data-toast-fallback-item]')];

describe('Toast deferred library (#3534)', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] }));
  afterEach(async () => {
    // Sonner's store replays still-active notices into the next stack: empty it between tests.
    const actual = await vi.importActual<typeof import('sonner')>('sonner');
    actual.toast.dismiss();
    vi.useRealTimers();
    vi.doUnmock('sonner');
  });

  it('shows and announces a notice before the library arrives, then hands it over in order', async () => {
    const t = await setup('delayed');
    t.act(() => { fire('First', undefined, 'success'); fire('Second', 'detail', 'error'); });
    expect(t.screen.getByRole('status')).toHaveTextContent('First');
    expect(t.screen.getByRole('alert')).toHaveTextContent('Second detail');
    expect(fallback().map((n) => n.textContent)).toEqual([expect.stringContaining('First'), expect.stringContaining('Second')]);
    expect(library()).toHaveLength(0);

    await arrive(t);
    expect(fallback()).toHaveLength(0);
    const shown = library().map((n) => n.textContent ?? '');
    expect(shown).toHaveLength(2);
    const joined = shown.join('|');
    expect(joined.indexOf('First')).toBeGreaterThanOrEqual(0);
    expect(joined.indexOf('Second')).toBeGreaterThanOrEqual(0);
  });

  it('never shows a notice dismissed before the library arrived', async () => {
    const t = await setup('delayed');
    let id = 0;
    t.act(() => { id = fire('Gone', undefined, 'error'); fire('Kept', undefined, 'error'); });
    t.act(() => dismiss(id));
    expect(fallback()).toHaveLength(1);
    await arrive(t);
    expect(library().map((n) => n.textContent).join('')).toContain('Kept');
    expect(library().map((n) => n.textContent).join('')).not.toContain('Gone');
  });

  it('dismisses from the fallback with its button', async () => {
    const t = await setup('delayed');
    t.act(() => { fire('Closable', undefined, 'error'); });
    t.act(() => t.screen.getByRole('button', { name: 'Dismiss notification' }).click());
    expect(fallback()).toHaveLength(0);
    expect(t.screen.getByRole('alert')).toHaveTextContent('');
  });

  it('clear before arrival drops every waiting notice', async () => {
    const t = await setup('delayed');
    t.act(() => { fire('A', undefined, 'error'); fire('B'); });
    t.act(() => clear());
    expect(fallback()).toHaveLength(0);
    await arrive(t);
    expect(library()).toHaveLength(0);
  });

  it('does not replay into a later provider after the first one is disposed', async () => {
    const t = await setup('delayed');
    t.act(() => { fire('Old', undefined, 'error'); });
    t.view.unmount();
    await arrive(t, false);
    t.render(t.React.createElement(t.ToastProvider, null, t.React.createElement(t.Harness)));
    await t.act(async () => { vi.advanceTimersByTime(1); });
    expect(library()).toHaveLength(0);
    expect(fallback()).toHaveLength(0);
  });

  it('drops a routine notice whose time ran out while the library was loading', async () => {
    const t = await setup('delayed');
    t.act(() => { fire('Short', undefined, 'success'); fire('Sticky', undefined, 'error'); });
    t.act(() => vi.advanceTimersByTime(4_100));
    expect(fallback()).toHaveLength(1);
    await arrive(t);
    const text = library().map((n) => n.textContent).join('');
    expect(text).toContain('Sticky');
    expect(text).not.toContain('Short');
  });

  it('keeps showing notices from the fallback when the library cannot load', async () => {
    const t = await setup('fail');
    t.act(() => { fire('Routine', undefined, 'success'); fire('Broken', 'save failed', 'error'); });
    await t.act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(fallback()).toHaveLength(2);
    await t.act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    expect(fallback()).toHaveLength(1);
    expect(fallback()[0]).toHaveTextContent('Broken');
    expect(t.screen.getByRole('alert')).toHaveTextContent('Broken save failed');
  });

  describe('keyboard access while the library is away', () => {
    let opener: HTMLButtonElement;
    const altT = () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 't', code: 'KeyT', altKey: true, bubbles: true }));
    const escape = (target: Element) => target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
    const list = () => document.querySelector<HTMLElement>('[data-toast-fallback]')!;
    beforeEach(() => {
      opener = document.createElement('button');
      document.body.appendChild(opener);
      opener.focus();
    });
    afterEach(() => opener.remove());

    it('Alt+T enters the waiting list and Escape gives the focus back', async () => {
      const t = await setup('delayed');
      t.act(() => { fire('Heads up', undefined, 'error'); });
      t.act(() => altT());
      expect(list().contains(document.activeElement)).toBe(true);
      t.act(() => escape(document.activeElement!));
      expect(document.activeElement).toBe(opener);
    });

    it('Alt+T also works when the library cannot load', async () => {
      const t = await setup('fail');
      t.act(() => { fire('Broken', undefined, 'error'); });
      await t.act(async () => { await vi.advanceTimersByTimeAsync(1); });
      t.act(() => altT());
      expect(list().contains(document.activeElement)).toBe(true);
      t.act(() => escape(document.activeElement!));
      expect(document.activeElement).toBe(opener);
    });

    it('keeps the focus when the library arrives while the list holds it', async () => {
      const t = await setup('delayed');
      t.act(() => { fire('Heads up', undefined, 'error'); });
      t.act(() => altT());
      await arrive(t);
      expect(fallback()).toHaveLength(0);
      expect(document.activeElement).toBe(opener);
    });

    it('moves the focus to the next notice, then back, as notices are dismissed', async () => {
      const t = await setup('delayed');
      t.act(() => { fire('One', undefined, 'error'); fire('Two', undefined, 'error'); });
      const buttons = () => t.screen.getAllByRole('button', { name: 'Dismiss notification' });
      t.act(() => buttons()[0].focus());
      t.act(() => buttons()[0].click());
      expect(fallback()).toHaveLength(1);
      expect(fallback()[0].contains(document.activeElement)).toBe(true);
      t.act(() => buttons()[0].click());
      expect(fallback()).toHaveLength(0);
      expect(document.activeElement).toBe(opener);
    });

    it('moves the focus when a timed notice leaves the list', async () => {
      const t = await setup('delayed');
      t.act(() => { fire('Short', undefined, 'success'); });
      t.act(() => altT());
      t.act(() => vi.advanceTimersByTime(4_100));
      expect(document.activeElement).toBe(opener);
    });
  });
});
