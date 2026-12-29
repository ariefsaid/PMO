import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ListPage } from '@/src/components/templates/ListPage';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

const pageRender = vi.fn();
const settled = vi.fn();
function Page() {
  pageRender();
  const [q, setQ] = React.useState('');
  const [resetKey, setResetKey] = React.useState(0);
  return (
    <>
      <button onClick={() => { setResetKey(resetKey + 1); setQ(''); }}>Clear</button>
      <ListPage title="Things" searchConfig={{ value: q, onChange: (next) => { settled(next); setQ(next); }, settled: true, resetKey, ariaLabel: 'Search' }} />
    </>
  );
}
const type = (value: string) => fireEvent.change(screen.getByRole('searchbox'), { target: { value } });

it('typing renders the page once, after the pause, not per key', () => {
  render(<Page />);
  pageRender.mockClear();
  settled.mockClear();
  type('p'); type('pi'); type('pipe');
  expect(screen.getByRole('searchbox')).toHaveValue('pipe');
  expect(pageRender).not.toHaveBeenCalled();
  act(() => { vi.advanceTimersByTime(250); });
  expect(settled).toHaveBeenCalledExactlyOnceWith('pipe');
  expect(pageRender).toHaveBeenCalledTimes(1);
});

it('Clear drops typed text that has not settled yet', () => {
  render(<Page />);
  settled.mockClear();
  type('pipe');
  fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
  act(() => { vi.advanceTimersByTime(300); });
  expect(screen.getByRole('searchbox')).toHaveValue('');
  expect(settled).not.toHaveBeenCalled();
});
