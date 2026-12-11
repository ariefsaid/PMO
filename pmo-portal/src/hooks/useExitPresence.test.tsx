import { render, screen, act } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useExitPresence } from './useExitPresence';

const Probe = ({ open }: { open: boolean }) => {
  const { mounted, closing } = useExitPresence(open, '--motion-test-out');
  return mounted ? <p>{closing ? 'closing' : 'open'}</p> : null;
};

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.documentElement.style.removeProperty('--motion-test-out');
});

describe('useExitPresence (#1970)', () => {
  it('stays mounted for the exit, then unmounts', () => {
    vi.useFakeTimers();
    document.documentElement.style.setProperty('--motion-test-out', '100ms');
    const { rerender } = render(<Probe open />);
    rerender(<Probe open={false} />);
    expect(screen.getByText('closing')).toBeTruthy();
    act(() => { vi.advanceTimersByTime(120); });
    expect(screen.queryByText('closing')).toBeNull();
  });

  it('is open again when the overlay reopens during its exit', () => {
    vi.useFakeTimers();
    document.documentElement.style.setProperty('--motion-test-out', '100ms');
    const { rerender } = render(<Probe open />);
    rerender(<Probe open={false} />);
    rerender(<Probe open />);
    expect(screen.getByText('open')).toBeTruthy();
    act(() => { vi.advanceTimersByTime(120); });
    expect(screen.getByText('open')).toBeTruthy();
  });

  it('unmounts at once under reduced motion', () => {
    vi.useFakeTimers();
    vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }));
    document.documentElement.style.setProperty('--motion-test-out', '100ms');
    const { rerender } = render(<Probe open />);
    rerender(<Probe open={false} />);
    expect(screen.queryByText('closing')).toBeNull();
  });

  it('unmounts at once when the motion token is zero', () => {
    vi.useFakeTimers();
    document.documentElement.style.setProperty('--motion-test-out', '0ms');
    const { rerender } = render(<Probe open />);
    rerender(<Probe open={false} />);
    expect(screen.queryByText('closing')).toBeNull();
  });
});
