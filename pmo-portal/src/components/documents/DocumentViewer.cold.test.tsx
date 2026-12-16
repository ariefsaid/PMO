import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, expect, it, vi } from 'vitest';

/**
 * #3534: the viewer dialog and its popup code load on the first preview, not with the shell. These
 * tests hold the dialog code back, so they show what a person gets while it is on the way.
 */
const code = ({
  evaluated: 0,
  fail: false,
  gate: null as null | Promise<void>,
  release: () => {},
});
// vi.doMock, set again before each test: a hoisted vi.mock factory runs once per file and its result is kept.
const dialogCode = async () => {
  code.evaluated++;
  if (code.gate) await code.gate;
  if (code.fail) throw new TypeError('Failed to fetch dynamically imported module: /assets/DocumentViewer-x.js');
  return {
    DocumentViewer: ({ state, onClose, instant }: { state: { phase: string; target?: { name: string } }; onClose: () => void; instant?: boolean }) =>
      state.phase === 'closed' ? null : (
        <div role="dialog" aria-label={state.target?.name} data-testid="real-viewer" data-instant={String(Boolean(instant))}>
          <button onClick={onClose}>Close</button>
        </div>
      ),
  };
};

const hold = () => { code.gate = new Promise<void>((resolve) => { code.release = resolve; }); };
/** A fresh provider module per test, so every test starts before the dialog code has loaded. */
const mount = async (load = vi.fn((_signal: AbortSignal) => new Promise<never>(() => {}))) => {
  const [{ DocumentViewerProvider }, { Harness }, { target }] = await Promise.all([
    import('./DocumentViewerProvider'), import('./Harness'), import('./testkit'),
  ]);
  render(<MemoryRouter><DocumentViewerProvider><Harness targets={[target({ load, detail: 'Rev B' })]} /></DocumentViewerProvider></MemoryRouter>);
  return load;
};
const opener = () => screen.getByRole('button', { name: 'Preview Plan.png' });

beforeEach(() => {
  vi.resetModules();
  vi.doMock('./DocumentViewer', dialogCode);
  code.evaluated = 0;
  code.fail = false;
  code.gate = null;
});

it('does not load the dialog code until a preview is opened', async () => {
  await mount();
  await act(async () => {});
  expect(code.evaluated).toBe(0);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

it('the first press shows a named loading dialog at once and starts the read while the code loads', async () => {
  hold();
  const load = await mount();
  opener().focus();
  fireEvent.click(opener());
  const pending = screen.getByRole('dialog', { name: 'Plan.png' });
  expect(pending).toHaveAttribute('aria-modal', 'true');
  expect(screen.getByRole('status')).toHaveTextContent(/Loading preview/i);
  expect(screen.getByText('Rev B · Source: PMO')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Close' })).toHaveFocus();
  expect(screen.queryByTestId('real-viewer')).not.toBeInTheDocument();
  await waitFor(() => expect(load).toHaveBeenCalledOnce());

  await act(async () => code.release());
  const real = await screen.findByTestId('real-viewer');
  // One dialog only, and the real one does not replay the entry animation over the loading panel.
  expect(screen.getAllByRole('dialog')).toEqual([real]);
  expect(real).toHaveAttribute('data-instant', 'true');
  expect(load).toHaveBeenCalledOnce();
});

it.each([
  ['Escape', () => fireEvent.keyDown(document.activeElement!, { key: 'Escape' })],
  ['the Close button', () => fireEvent.click(screen.getByRole('button', { name: 'Close' }))],
  ['a press on the scrim', () => fireEvent.click(screen.getByTestId('viewer-scrim'))],
])('%s dismisses the loading dialog, cancels the read and returns focus', async (_name, dismiss) => {
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => { cb(0); return 0; });
  hold();
  let signal: AbortSignal | undefined;
  const load = await mount(vi.fn((s: AbortSignal) => { signal = s; return new Promise<never>(() => {}); }));
  opener().focus();
  fireEvent.click(opener());
  await waitFor(() => expect(load).toHaveBeenCalledOnce());
  // A drawer underneath listens for Escape on the document: it must not see this one.
  const underneath = vi.fn();
  document.addEventListener('keydown', underneath);

  dismiss();
  document.removeEventListener('keydown', underneath);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(signal?.aborted).toBe(true);
  expect(opener()).toHaveFocus();
  expect(underneath).not.toHaveBeenCalled();

  // The code arriving late must not reopen a dismissed preview.
  await act(async () => code.release());
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

it('keeps Tab inside the loading dialog', async () => {
  hold();
  await mount();
  fireEvent.click(opener());
  const close = screen.getByRole('button', { name: 'Close' });
  expect(close).toHaveFocus();
  const tab = fireEvent.keyDown(close, { key: 'Tab' });
  expect(tab).toBe(false); // default prevented: focus cannot walk into the page behind
  expect(close).toHaveFocus();
  await act(async () => code.release());
});

it('says the preview could not load when the dialog code fails, and Retry loads it', async () => {
  const reported = vi.fn((event: Event) => event.preventDefault());
  window.addEventListener('unhandledrejection', reported);
  code.fail = true;
  const load = await mount();
  fireEvent.click(opener());
  expect(await screen.findByRole('alert')).toHaveTextContent("The preview couldn't be loaded");
  // The stale-release guard (chunkReload.ts) listens for this event and reloads the tab once.
  expect(reported).toHaveBeenCalledOnce();
  window.removeEventListener('unhandledrejection', reported);
  expect(screen.getByRole('dialog', { name: 'Plan.png' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Close' })).toBeInTheDocument();

  code.fail = false;
  vi.doMock('./DocumentViewer', dialogCode); // the next request for the code succeeds
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(await screen.findByTestId('real-viewer')).toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(load).toHaveBeenCalledOnce(); // Retry reloads the code only; the read is not repeated
});

it('once the code has loaded, a later preview opens the real dialog on the same tick', async () => {
  await mount();
  fireEvent.click(opener());
  await screen.findByTestId('real-viewer');
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

  fireEvent.click(opener());
  const real = screen.getByTestId('real-viewer');
  expect(real).toHaveAttribute('data-instant', 'false');
});
