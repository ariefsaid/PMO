import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, act, cleanup, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Thinking } from './Thinking';
import type { TrailStep } from '@/src/hooks/useAssistantPanel';

afterEach(cleanup);

describe('Thinking', () => {
  it('renders a live status region and uses the step label, not the neutral fallback', () => {
    render(<Thinking label="Checking your projects" />);
    expect(screen.getByRole('status')).toBeInTheDocument();
    // With a step label present, the neutral fallback copy is NOT used.
    expect(screen.queryByText('Working on your answer')).not.toBeInTheDocument();
    expect(screen.getByText(/Checking your projects/)).toBeInTheDocument();
  });

  it('falls back to "Working on your answer" with no label', () => {
    render(<Thinking label={null} />);
    expect(screen.getByText('Working on your answer')).toBeInTheDocument();
  });

  it('reveals a ticking elapsed counter after 3s (the not-stuck signal)', () => {
    vi.useFakeTimers();
    try {
      render(<Thinking label={null} />);
      // Under 3s: no counter yet (avoids clutter on fast replies).
      act(() => { vi.advanceTimersByTime(2000); });
      expect(screen.queryByText(/^\d+s$/)).not.toBeInTheDocument();
      // At/after 3s: the counter appears and ticks.
      act(() => { vi.advanceTimersByTime(2000); });
      expect(screen.getByText('4s')).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('AC-2047-A11Y-1 announces once: the status text does not change while the counter ticks', () => {
    vi.useFakeTimers();
    try {
      render(<Thinking label={null} />);
      const status = screen.getByRole('status');
      const before = status.textContent;
      act(() => { vi.advanceTimersByTime(10_000); });
      expect(status.textContent).toBe(before);
      // The counter still ticks, but outside the live region and hidden from assistive tech.
      const counter = screen.getByText('10s');
      expect(status).not.toContainElement(counter);
      expect(counter).toHaveAttribute('aria-hidden', 'true');
    } finally {
      vi.useRealTimers();
    }
  });

  it('AC-ACG-045 exposes a collapsed thought trace with task steps', async () => {
    const user = userEvent.setup();
    const items: TrailStep[] = [
      { id: 'find', label: 'Searching the catalog', done: true, detail: '2 found' },
      { id: 'read', label: 'Reading work orders', done: false },
    ];
    render(<Thinking label="Reading work orders" items={items} />);

    const disclosure = screen.getByText('Thought for 0 seconds');
    expect(disclosure.closest('details')).not.toHaveAttribute('open');
    await user.click(disclosure);
    const trace = screen.getByRole('list', { name: /assistant activity/i });
    expect(within(trace).getByText('Searching the catalog')).toBeInTheDocument();
    expect(within(trace).getByText('Reading work orders')).toBeInTheDocument();
  });
});
