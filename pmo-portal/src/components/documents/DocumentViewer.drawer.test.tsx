import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * A preview opened from a record drawer sits above it. Dismissing the preview must leave the drawer
 * open, both while the dialog code loads on a session's first preview (#3534) and after.
 */
const code = { gate: null as null | Promise<void>, release: () => {} };

async function mount() {
  const [{ DocumentViewerProvider }, { Harness }, { target }, { Drawer }] = await Promise.all([
    import('./DocumentViewerProvider'), import('./Harness'), import('./testkit'), import('@/src/components/templates/Drawer'),
  ]);
  const closeDrawer = vi.fn();
  render(
    <MemoryRouter>
      <DocumentViewerProvider>
        <Drawer open title="Purchase 12" onClose={closeDrawer}>
          <Harness targets={[target({ load: () => new Promise<never>(() => {}) })]} />
        </Drawer>
      </DocumentViewerProvider>
    </MemoryRouter>,
  );
  return closeDrawer;
}

beforeEach(() => {
  vi.resetModules();
  code.gate = null;
  vi.doMock('./DocumentViewer', async () => {
    if (code.gate) await code.gate;
    return vi.importActual('./DocumentViewer');
  });
});

describe.each([
  ['while the dialog code loads', true],
  ['once the dialog code has loaded', false],
])('a preview over a record drawer, %s', (_name, held) => {
  async function openPreview() {
    if (held) code.gate = new Promise<void>((resolve) => { code.release = resolve; });
    else await (await import('./viewerDialogCode')).loadDocumentViewer();
    const closeDrawer = await mount();
    const opener = await screen.findByRole('button', { name: 'Preview Plan.png' });
    await userEvent.click(opener);
    await waitFor(() => expect(closePreview()).toHaveFocus());
    return { closeDrawer, opener };
  }
  // Scoped to the preview: the loading panel does not hide the drawer's own Close from the accessibility tree.
  const closePreview = () => within(screen.getByRole('dialog', { name: 'Plan.png' })).getByRole('button', { name: 'Close' });
  const settle = async () => { await act(async () => code.release()); };

  it.each([
    ['Escape', () => userEvent.keyboard('{Escape}')],
    ['Close', () => userEvent.click(closePreview())],
    ['a press on the scrim', () => userEvent.click(screen.getByTestId('viewer-scrim'))],
  ])('%s closes the preview and leaves the drawer open', async (_how, dismiss) => {
    const { closeDrawer, opener } = await openPreview();
    await dismiss();
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Plan.png' })).not.toBeInTheDocument());
    expect(closeDrawer).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'Purchase 12' })).toBeInTheDocument();
    await waitFor(() => expect(opener).toHaveFocus());
    await settle();
    expect(closeDrawer).not.toHaveBeenCalled();
  });
});
