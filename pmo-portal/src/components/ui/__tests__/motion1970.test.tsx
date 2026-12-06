import { readFileSync } from 'node:fs';
import { render, screen, act } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Crossfade } from '../Crossfade';
import { useExitPresence } from '../useExitPresence';

const css = readFileSync('index.css', 'utf8');

describe('#1970 motion', () => {

  it('every new animation is switched off under prefers-reduced-motion', () => {
    const block = css.slice(css.indexOf('Every #1970 animation is off'));
    for (const cls of ['.menu-pop-anim', '.save-pulse::after', '.icon-swap-in', '.icon-swap-out', '.confirm-anim[data-ending-style]']) {
      // The drawer is a Base UI transition now; the global reduced-motion rule zeroes it.
      expect(block).toContain(cls);
    }
  });

  it('the global reduced-motion rule stops infinite loops (no 0.001ms jitter), #2126', () => {
    const block = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'));
    expect(block).toContain('animation-iteration-count: 1 !important;');
  });

  it('#2128 Crossfade holds the old child for the --motion-icon-swap token', () => {
    document.documentElement.style.setProperty('--motion-icon-swap', '400ms');
    vi.useFakeTimers();
    try {
      const { rerender } = render(<Crossfade swapKey="a"><i>old</i></Crossfade>);
      rerender(<Crossfade swapKey="b"><i>new</i></Crossfade>);
      act(() => { vi.advanceTimersByTime(250); });
      expect(screen.getByText('old')).toBeTruthy();
      act(() => { vi.advanceTimersByTime(200); });
      expect(screen.queryByText('old')).toBeNull();
    } finally {
      vi.useRealTimers();
      document.documentElement.style.removeProperty('--motion-icon-swap');
    }
  });

  it('Crossfade keeps the old child while the new one fades in, then drops it', () => {
    vi.useFakeTimers();
    const { rerender } = render(<Crossfade swapKey="a"><i>old</i></Crossfade>);
    rerender(<Crossfade swapKey="b"><i>new</i></Crossfade>);
    expect(screen.getByText('old')).toBeTruthy();
    expect(screen.getByText('new')).toBeTruthy();
    act(() => { vi.advanceTimersByTime(250); });
    expect(screen.queryByText('old')).toBeNull();
    vi.useRealTimers();
  });

  it('useExitPresence stays mounted for the exit, then unmounts', () => {
    vi.useFakeTimers();
    document.documentElement.style.setProperty('--motion-test-out', '100ms');
    const Probe = ({ open }: { open: boolean }) => {
      const { mounted, closing } = useExitPresence(open, '--motion-test-out');
      return mounted ? <p>{closing ? 'closing' : 'open'}</p> : null;
    };
    const { rerender } = render(<Probe open />);
    rerender(<Probe open={false} />);
    expect(screen.getByText('closing')).toBeTruthy();
    act(() => { vi.advanceTimersByTime(120); });
    expect(screen.queryByText('closing')).toBeNull();
    vi.useRealTimers();
  });
});
