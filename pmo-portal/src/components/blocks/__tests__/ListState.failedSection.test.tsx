import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ListState } from '../ListState';
import { resetActiveLocale, setActiveLocale } from '@/src/lib/locale/activeLocale';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  resetActiveLocale();
});

describe('ListState: a failed section says what failed and offers Retry', () => {
  it('names the section, gives the connection cause and an outline Retry that retries only this read', () => {
    const onRetry = vi.fn();
    render(<ListState variant="error" section="My projects" holdClass="min-h-24" onRetry={onRetry} />);
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('My projects could not be loaded.');
    expect(alert).toHaveTextContent('The connection or the server has a problem.');
    expect(alert).toHaveClass('min-h-24');
    const retry = screen.getByRole('button', { name: 'Retry' });
    expect(retry.className).toMatch(/min-h-11/);
    fireEvent.click(retry);
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it('shows the time limit cause when the read hit its time limit, with the seconds from the caller', () => {
    render(<ListState variant="error" section="My projects" cause="timeout" timeoutSeconds={12} onRetry={() => undefined} />);
    expect(screen.getByRole('alert')).toHaveTextContent('No answer within 12 seconds.');
    expect(screen.getByRole('alert')).not.toHaveTextContent('connection');
  });

  it('writes the failure in Indonesian', () => {
    setActiveLocale({ locale: 'id', numberLocale: 'id-ID', timezone: 'UTC' });
    render(<ListState variant="error" section="Proyek saya" cause="timeout" timeoutSeconds={20} retryLabel="Coba lagi" onRetry={() => undefined} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Proyek saya tidak dapat dimuat.');
    expect(screen.getByRole('alert')).toHaveTextContent('Tidak ada jawaban dalam 20 detik.');
    expect(screen.getByRole('button', { name: 'Coba lagi' })).toBeInTheDocument();
  });

  it('keeps the message while retrying and does not start a second read', () => {
    const onRetry = vi.fn();
    render(<ListState variant="error" section="My projects" retrying onRetry={onRetry} />);
    expect(screen.getByRole('status')).toHaveTextContent('My projects could not be loaded.');
    const button = screen.getByRole('button', { name: 'Trying again…' });
    expect(button).toHaveAttribute('aria-disabled', 'true');
    // The refresh icon spins while the read runs.
    expect(button.querySelector('svg')).toHaveClass('animate-spin');
    fireEvent.click(button);
    expect(onRetry).not.toHaveBeenCalled();
  });

  it('a failed section shows no number, no Rp and no count', () => {
    render(<ListState variant="error" section="Approvals" onRetry={() => undefined} />);
    expect(screen.getByRole('alert').textContent).not.toMatch(/\d|Rp/);
  });

  it('the slow wait names the section after five seconds', () => {
    vi.useFakeTimers();
    render(<ListState variant="loading" section="My projects" />);
    expect(screen.queryByText('Still loading My projects…')).toBeNull();
    act(() => { vi.advanceTimersByTime(5_000); });
    expect(screen.getAllByText('Still loading My projects…').length).toBeGreaterThan(0);
  });

  it('a failed read whose caller gives its own title still says the cause in one muted line', () => {
    render(<ListState variant="error" title="Couldn't load history" onRetry={() => undefined} />);
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent("Couldn't load history");
    expect(alert).toHaveTextContent('The connection or the server has a problem.');
  });

  it('a caller\'s own supporting copy still replaces the cause line', () => {
    render(<ListState variant="error" title="Couldn't load history" sub="Your session ended." onRetry={() => undefined} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Your session ended.');
    expect(screen.getByRole('alert')).not.toHaveTextContent('connection');
  });

  it('the slow wait names the labelled panel it sits in when the caller passes no section', () => {
    vi.useFakeTimers();
    render(<section aria-labelledby="h-act"><h2 id="h-act">Activity</h2><ListState variant="loading" /></section>);
    act(() => { vi.advanceTimersByTime(5_000); });
    expect(screen.getAllByText('Still loading Activity…').length).toBeGreaterThan(0);
  });

  it('the slow wait keeps the generic copy when no panel names itself', () => {
    vi.useFakeTimers();
    render(<ListState variant="loading" />);
    act(() => { vi.advanceTimersByTime(5_000); });
    expect(screen.getAllByText('This section is taking longer than usual…').length).toBeGreaterThan(0);
  });
});
