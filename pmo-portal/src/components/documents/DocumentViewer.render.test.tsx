import { fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { storageTarget } from './targets/storage';
import { findFrame, renderViewer, target } from './testkit';
import { Harness } from './Harness';
import { officeViewerUrl } from './renderers';
import { PreviewFailure, type PreviewResult } from './types';

async function show(result: PreviewResult, over = {}) {
  const t = target({ name: 'Doc.bin', result, ...over });
  renderViewer(<Harness targets={[t]} />);
  await userEvent.click(screen.getByRole('button', { name: 'Preview Doc.bin' }));
  return t;
}

describe('document-preview AC-005 renderers inside the panel', () => {
  it('an image renders with its name as alt', async () => {
    await show({ mode: 'image', url: 'https://signed.test/a.png' });
    expect(await screen.findByRole('img', { name: 'Doc.bin' })).toHaveAttribute('src', 'https://signed.test/a.png');
  });

  it('a PDF renders in a titled frame', async () => {
    await show({ mode: 'pdf', url: 'https://signed.test/a.pdf' });
    const frame = await findFrame('Doc.bin');
    expect(frame.tagName).toBe('IFRAME');
    expect(frame).toHaveAttribute('src', 'https://signed.test/a.pdf');
    expect(frame).toHaveAttribute('tabindex', '0');
    expect(frame).toHaveAttribute('referrerpolicy', 'no-referrer');
  });

  it('a Microsoft embed is sandboxed, titled and has no referrer', async () => {
    await show({ mode: 'embed', provider: 'microsoft', url: 'https://tenant.sharepoint.com/embed' });
    const frame = await findFrame('Doc.bin');
    expect(frame).toHaveAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms allow-popups');
    expect(frame).toHaveAttribute('referrerpolicy', 'no-referrer');
    expect(screen.queryByText('If the preview stays blank, download the file.')).not.toBeInTheDocument();
  });

  it('the public Office viewer frame always shows the blank-frame hint, and an iframe load event proves nothing', async () => {
    await show({ mode: 'embed', provider: 'office-online', url: officeViewerUrl('https://signed.test/a.docx?t=1') }, { download: vi.fn() });
    const frame = await findFrame('Doc.bin');
    expect(frame.getAttribute('src')).toMatch(/^https:\/\/view\.officeapps\.live\.com\/op\/embed\.aspx\?src=/);
    fireEvent.load(frame);
    expect(screen.getByText('If the preview stays blank, download the file.')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Download' })).toBeInTheDocument();
  });

  it('#1588 text is shown as text: markup in the file never becomes an element', async () => {
    await show({ mode: 'text', text: 'item,qty\n<img src=x onerror=alert(1)>,<b>2</b>' }, { download: vi.fn() });
    const text = await screen.findByRole('region', { name: 'Doc.bin' });
    expect(text.textContent).toBe('item,qty\n<img src=x onerror=alert(1)>,<b>2</b>');
    expect(text.children).toHaveLength(0);
    expect(text).toHaveAttribute('tabindex', '0');
    expect(screen.getByRole('dialog').querySelector('iframe, img')).toBeNull();
    expect(screen.getByRole('button', { name: 'Download' })).toBeInTheDocument();
  });

  it('#1588 a text file over the limit says so, keeps Download and offers no useless Retry', async () => {
    const t = target({ name: 'Big.csv', load: async () => { throw new PreviewFailure('too_large'); }, download: vi.fn() });
    renderViewer(<Harness targets={[t]} />);
    await userEvent.click(screen.getByRole('button', { name: 'Preview Big.csv' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('This file is too large to preview. Download it to read it.');
    expect(screen.getByRole('button', { name: 'Download' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
  });

  it('unsupported renders the copy with Download reachable', async () => {
    await show({ mode: 'unsupported' }, { download: vi.fn() });
    expect(await screen.findByRole('alert')).toHaveTextContent("Preview isn't available for this file type.");
    expect(screen.getByRole('button', { name: 'Download' })).toBeInTheDocument();
  });

  it('Office files get a fresh signed URL on open and on every Retry', async () => {
    let n = 0;
    const getSignedUrl = vi.fn(async () => {
      n += 1;
      if (n === 1) throw new Error('storage down'); // the first open fails so Retry is offered
      return `https://signed.test/a.docx?t=${n}`;
    });
    const t = storageTarget({ key: 'k', name: 'Brief.docx', filePath: 'org/p/a.docx', getSignedUrl, sourceLabel: 'PMO' });
    renderViewer(<Harness targets={[t]} />);
    await userEvent.click(screen.getByRole('button', { name: 'Preview Brief.docx' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    const src = (await findFrame('Brief.docx')).getAttribute('src');
    expect(src).toContain(encodeURIComponent('https://signed.test/a.docx?t=2'));
    expect(getSignedUrl).toHaveBeenCalledTimes(2);
  });
});

describe('document-preview AC-005 ported receipt-preview behaviours', () => {
  it('AC-UXS-012 previews a signed image and returns focus to the opener after Escape', async () => {
    const t = storageTarget({ key: 'r', name: 'receipt.png', filePath: 'p', getSignedUrl: vi.fn().mockResolvedValue('https://signed.test/receipt.png'), sourceLabel: 'PMO' });
    renderViewer(<Harness targets={[t]} />);
    const opener = screen.getByRole('button', { name: 'Preview receipt.png' });
    opener.focus();
    await userEvent.click(opener);
    expect(await screen.findByRole('img', { name: 'receipt.png' })).toHaveAttribute('src', 'https://signed.test/receipt.png');
    // Download is part of every ready panel (FR-010), not only a failure fallback.
    expect(screen.getByRole('button', { name: 'Download' })).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await vi.waitFor(() => expect(opener).toHaveFocus());
  });

  it('AC-UXS-012 an unsupported type offers Download and a failed retrieval offers Download too', async () => {
    const download = vi.fn();
    const unsupported = storageTarget({ key: 'u', name: 'receipt.tiff', filePath: 'p', getSignedUrl: vi.fn(), download, sourceLabel: 'PMO' });
    const failed = storageTarget({ key: 'f', name: 'receipt.png', filePath: 'p', getSignedUrl: vi.fn().mockRejectedValue(new Error('failed')), download, sourceLabel: 'PMO' });
    renderViewer(<Harness targets={[unsupported, failed]} />);
    await userEvent.click(screen.getByRole('button', { name: 'Preview receipt.tiff' }));
    expect(await screen.findByText("Preview isn't available for this file type.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    await userEvent.click(screen.getByRole('button', { name: 'Preview receipt.png' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("The preview couldn't be loaded. Try again.");
    await userEvent.click(screen.getByRole('button', { name: 'Download' }));
    expect(download).toHaveBeenCalledOnce();
  });
});
