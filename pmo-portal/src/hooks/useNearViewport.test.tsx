import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { useNearOrIdle, useNearViewport } from './useNearViewport';

type Entry = { isIntersecting: boolean };
let observers: Array<{ cb: (entries: Entry[]) => void; opts: IntersectionObserverInit; el: Element | null; disconnected: boolean }>;

const Probe: React.FC<{ margin?: string }> = ({ margin }) => {
  const [ref, near] = useNearViewport(margin);
  return <div><div ref={ref} data-testid="target" /><span data-testid="state">{near ? 'near' : 'far'}</span></div>;
};

beforeEach(() => {
  observers = [];
  vi.stubGlobal('IntersectionObserver', class {
    rec: (typeof observers)[number];
    constructor(cb: (entries: Entry[]) => void, opts: IntersectionObserverInit) { this.rec = { cb, opts, el: null, disconnected: false }; observers.push(this.rec); }
    observe(el: Element) { this.rec.el = el; }
    disconnect() { this.rec.disconnected = true; }
    unobserve() {}
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('useNearViewport (#3180)', () => {
  it('is far until the element comes near the viewport, then stays near for good', () => {
    render(<Probe />);
    expect(screen.getByTestId('state')).toHaveTextContent('far');
    act(() => observers.at(-1)!.cb([{ isIntersecting: false }]));
    expect(screen.getByTestId('state')).toHaveTextContent('far');
    act(() => observers.at(-1)!.cb([{ isIntersecting: true }]));
    expect(screen.getByTestId('state')).toHaveTextContent('near');
    // Reads already started are never un-started: scrolling back out does not flip it, and the observer is released.
    expect(observers.every((o) => o.disconnected)).toBe(true);
  });

  it('looks a margin below the visible edge so the reads start before the section is on screen', () => {
    render(<Probe margin="400px" />);
    expect(observers.at(-1)!.opts.rootMargin).toBe('0px 0px 400px 0px');
  });

  it('measures against the nearest scrolling ancestor, not the window (the app scrolls inside its main area)', () => {
    const Scrolling = () => <div data-testid="scroller" style={{ overflowY: 'auto' }}><Probe /></div>;
    render(<Scrolling />);
    expect(observers.at(-1)!.opts.root).toBe(screen.getByTestId('scroller'));
  });

  it('is near at once where the browser cannot observe (nothing is held back)', () => {
    vi.unstubAllGlobals();
    // @ts-expect-error jsdom has no IntersectionObserver
    delete globalThis.IntersectionObserver;
    render(<Probe />);
    expect(screen.getByTestId('state')).toHaveTextContent('near');
  });
});

describe('useNearOrIdle (#3021)', () => {
  const IdleProbe: React.FC = () => {
    const [ref, ready] = useNearOrIdle();
    return <div><div ref={ref} /><span data-testid="ready">{ready ? 'ready' : 'waiting'}</span></div>;
  };
  it('waits on the first render, then is ready once the browser is idle even if never near', () => {
    vi.useFakeTimers();
    vi.stubGlobal('requestIdleCallback', undefined);
    try {
      render(<IdleProbe />);
      expect(screen.getByTestId('ready')).toHaveTextContent('waiting');
      act(() => { vi.advanceTimersByTime(250); });
      expect(screen.getByTestId('ready')).toHaveTextContent('ready');
    } finally {
      vi.useRealTimers();
    }
  });
  it('is ready at once when it comes near', () => {
    render(<IdleProbe />);
    act(() => observers.at(-1)!.cb([{ isIntersecting: true }]));
    expect(screen.getByTestId('ready')).toHaveTextContent('ready');
  });
});
