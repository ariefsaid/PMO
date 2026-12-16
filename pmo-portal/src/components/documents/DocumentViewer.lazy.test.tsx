import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeAll, expect, it, vi } from 'vitest';

const moduleLoad = vi.hoisted(() => ({ body: 0 }));
vi.mock('./DocumentViewerBody', () => {
  moduleLoad.body++;
  return { DocumentViewerBody: () => <div data-testid="loaded-viewer">Preview ready</div> };
});

import { DocumentViewerProvider } from './DocumentViewerProvider';
import { loadDocumentViewer } from './viewerDialogCode';
import { Harness } from './Harness';
import { target } from './testkit';

// The dialog code is present, as on every preview after a session's first (the first: DocumentViewer.cold.test.tsx).
beforeAll(async () => { await loadDocumentViewer(); });

it('keeps the immediate loading dialog mounted while the preview code loads', async () => {
  let signal: AbortSignal | undefined;
  let finish!: (value: { mode: 'image'; url: string }) => void;
  const load = vi.fn((s: AbortSignal) => { signal = s; return new Promise<{ mode: 'image'; url: string }>((resolve) => { finish = resolve; }); });
  render(<MemoryRouter><DocumentViewerProvider><Harness targets={[target({ load })]} /></DocumentViewerProvider></MemoryRouter>);
  expect(moduleLoad.body).toBe(0);
  fireEvent.click(screen.getByRole('button', { name: 'Preview Plan.png' }));
  const dialog = screen.getByRole('dialog', { name: 'Plan.png' });
  expect(screen.getByText(/Loading preview/i)).toBeInTheDocument();
  expect(moduleLoad.body).toBe(0);
  await waitFor(() => expect(load).toHaveBeenCalledOnce());
  await act(async () => finish({ mode: 'image', url: 'https://signed.test/a.png' }));
  expect(await screen.findByTestId('loaded-viewer')).toBeInTheDocument();
  expect(screen.getByRole('dialog', { name: 'Plan.png' })).toBe(dialog);
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  expect(signal?.aborted).toBe(true);
  expect(screen.queryByTestId('loaded-viewer')).not.toBeInTheDocument();
});
