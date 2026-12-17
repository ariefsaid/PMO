import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation, useNavigate } from 'react-router';
import { beforeAll, describe, expect, it } from 'vitest';
import { DocumentViewerProvider } from './DocumentViewerProvider';
import { loadDocumentViewer } from './viewerDialogCode';
import { deferred, target } from './testkit';
import { PreviewFailure, type PreviewResult } from './types';
import { Harness } from './Harness';

function Where() {
  const location = useLocation();
  const navigate = useNavigate();
  return (
    <>
      <output data-testid="where">{location.pathname + location.search}</output>
      <button onClick={() => navigate('/projects/1?filter=open')}>filter</button>
      <button onClick={() => navigate('/procurement')}>go elsewhere</button>
    </>
  );
}

function app() {
  return (
    <MemoryRouter initialEntries={['/projects/1']}>
      <DocumentViewerProvider><Where /><Harness targets={[target()]} /></DocumentViewerProvider>
    </MemoryRouter>
  );
}

describe('document-preview AC-001 the panel never moves the user', () => {
  // The dialog code is present, as on every preview after a session's first (the first: DocumentViewer.cold.test.tsx).
  beforeAll(async () => { await loadDocumentViewer(); });
  it('keeps the same dialog and close control as a loading preview becomes ready', async () => {
    const read = deferred<PreviewResult>();
    render(<MemoryRouter><DocumentViewerProvider><Harness targets={[target({ load: () => read.promise })]} /></DocumentViewerProvider></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: 'Preview Plan.png' }));
    const dialog = screen.getByRole('dialog', { name: 'Plan.png' });
    const close = screen.getByRole('button', { name: 'Close' });
    expect(screen.getByText(/Loading preview/i)).toBeInTheDocument();
    await act(async () => read.resolve({ mode: 'image', url: 'https://signed.test/a.png' }));
    expect(await screen.findByRole('img', { name: 'Plan.png' })).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Plan.png' })).toBe(dialog);
    expect(screen.getByRole('button', { name: 'Close' })).toBe(close);
  });
  it('shows the original failure and retry controls inside the same loading dialog', async () => {
    const read = deferred<PreviewResult>();
    render(<MemoryRouter><DocumentViewerProvider><Harness targets={[target({ load: () => read.promise })]} /></DocumentViewerProvider></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: 'Preview Plan.png' }));
    const dialog = screen.getByRole('dialog', { name: 'Plan.png' });
    await act(async () => read.reject(new PreviewFailure('unavailable')));
    expect(await screen.findByRole('alert')).toHaveTextContent("The preview couldn't be loaded");
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Plan.png' })).toBe(dialog);
  });
  it('opening and closing leave the route, search and scroll untouched', async () => {
    window.scrollTo = () => {};
    const view = render(app());
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 240 });
    await userEvent.click(screen.getByRole('button', { name: 'Preview Plan.png' }));
    await screen.findByRole('dialog');
    expect(screen.getByTestId('where')).toHaveTextContent('/projects/1');
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/projects\/1$/);
    expect(window.scrollY).toBe(240);
    view.unmount();
  });

  it('a filter (search) change keeps the panel and the user\'s place', async () => {
    render(app());
    await userEvent.click(screen.getByRole('button', { name: 'Preview Plan.png' }));
    await screen.findByRole('dialog');
    await userEvent.click(screen.getByText('filter'));
    expect(screen.getByTestId('where')).toHaveTextContent('/projects/1?filter=open');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('a route change closes the panel so a stale document never covers a new page', async () => {
    render(app());
    await userEvent.click(screen.getByRole('button', { name: 'Preview Plan.png' }));
    await screen.findByRole('dialog');
    await userEvent.click(screen.getByText('go elsewhere'));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });
});
