import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CHUNK_RELOAD_SESSION_KEY } from './src/lib/chunkReload';

vi.mock('./src/lib/supabase/client', () => ({
  supabase: {
    from: vi.fn(),
    auth: {
      getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
    },
  },
}));

const reload = vi.fn();
const realLocation = window.location;

beforeEach(() => {
  vi.resetModules();
  reload.mockClear();
  Object.defineProperty(window, 'location', { value: { ...realLocation, reload }, configurable: true });
  vi.spyOn(console, 'error').mockImplementation(() => {});
  // The chunk import fails on the cold open AND again after the one guarded reload.
  window.sessionStorage.setItem(CHUNK_RELOAD_SESSION_KEY, '1');
  vi.doMock('./startupApp', () => { throw new Error('Failed to fetch dynamically imported module'); });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  Object.defineProperty(window, 'location', { value: realLocation, configurable: true });
  window.sessionStorage.clear();
});

it('a second chunk-load failure shows the recoverable error screen and its reload action works', async () => {
  const { default: Startup } = await import('./Startup');
  render(<Startup />);

  expect(await screen.findByRole('alert')).toHaveTextContent(/something went wrong/i);
  await userEvent.click(screen.getByText(/more recovery options/i));
  await userEvent.click(screen.getByRole('button', { name: /^reload$/i }));
  expect(reload).toHaveBeenCalledTimes(1);
});
