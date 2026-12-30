import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppError } from '@/src/lib/appError';
import { TEXT_PREVIEW_MAX_BYTES } from '@/src/lib/fileConstants';
import { PreviewFailure } from '../types';
import { storageTarget } from './storage';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const signal = new AbortController().signal;
const make = (name: string, getSignedUrl = vi.fn().mockResolvedValue('https://signed.test/x'), over = {}) =>
  ({ getSignedUrl, target: storageTarget({ key: 'k', name, filePath: 'org/p/file', getSignedUrl, sourceLabel: 'PMO', ...over }) });

describe('document-preview AC-005 storageTarget', () => {
  it.each([
    ['a.pdf', 'pdf'],
    ['a.png', 'image'],
    ['a.WEBP', 'image'],
  ] as const)('%s previews natively from one signed URL', async (name, mode) => {
    const { target, getSignedUrl } = make(name);
    expect(await target.load(signal)).toEqual({ mode, url: 'https://signed.test/x' });
    expect(getSignedUrl).toHaveBeenCalledTimes(1);
    expect(getSignedUrl).toHaveBeenCalledWith('org/p/file');
  });

  it.each(['a.docx', 'a.xlsx', 'a.pptx', 'a.doc'])('%s goes through the public Office viewer with a fresh signed URL', async (name) => {
    const { target, getSignedUrl } = make(name);
    const result = await target.load(signal);
    expect(result).toEqual({ mode: 'embed', provider: 'office-online', url: `https://view.officeapps.live.com/op/embed.aspx?src=${encodeURIComponent('https://signed.test/x')}` });
    await target.load(signal);
    expect(getSignedUrl).toHaveBeenCalledTimes(2); // every open / retry signs again
    // Microsoft's public viewer fetches the file once on open, so the link it receives is short-lived.
    expect(getSignedUrl).toHaveBeenCalledWith('org/p/file', { expiresIn: 300 });
  });

  it.each(['a.dwg', 'a.dxf', 'a.zip', 'readme'])('%s is unsupported and never signs a URL', async (name) => {
    const { target, getSignedUrl } = make(name);
    expect(await target.load(signal)).toEqual({ mode: 'unsupported' });
    expect(getSignedUrl).not.toHaveBeenCalled();
  });

  it('no stored file is "no file attached", never a fabricated preview or dead Download', async () => {
    const { target, getSignedUrl } = make('a.pdf', undefined, { filePath: null });
    await expect(target.load(signal)).rejects.toMatchObject({ kind: 'no_file' });
    expect(target.download).toBeUndefined();
    expect(getSignedUrl).not.toHaveBeenCalled();
  });

  it('a rejected signing is an unavailable preview', async () => {
    const { target } = make('a.pdf', vi.fn().mockRejectedValue(new Error('storage down')));
    const error = await target.load(signal).catch((e) => e);
    expect(error).toBeInstanceOf(PreviewFailure);
    expect(error.kind).toBe('unavailable');
  });

  it('the dialog is only keyed and named by the PMO file, never by the signed URL', () => {
    const { target } = make('Plan.pdf');
    expect(target.key).toBe('k');
    expect(target.name).toBe('Plan.pdf');
    expect(JSON.stringify({ key: target.key, name: target.name })).not.toContain('signed');
  });

  it('Download signs for download, clicks an anchor and states a classified denial', async () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const { target, getSignedUrl } = make('a.pdf');
    await target.download!();
    expect(getSignedUrl).toHaveBeenCalledWith('org/p/file', { download: true });
    expect(click).toHaveBeenCalledOnce();

    const denied = make('a.pdf', vi.fn().mockRejectedValue(new AppError('permission denied for table objects', '42501')));
    const error = await denied.target.download!().catch((e) => e);
    expect(error).toBeInstanceOf(AppError);
    expect(error.message).toBe('Your role does not allow this change. Ask an administrator if you think it should.');
  });

  it('a supplied download accessor replaces the default (receipts)', async () => {
    const download = vi.fn().mockResolvedValue(undefined);
    const { target, getSignedUrl } = make('a.png', undefined, { download });
    await target.download!();
    expect(download).toHaveBeenCalledOnce();
    expect(getSignedUrl).not.toHaveBeenCalled();
  });
});

describe('#1588 storageTarget reads plain text and CSV as text', () => {
  const serve = (body: BodyInit, init?: ResponseInit) => {
    const fetchMock = vi.fn().mockImplementation(async () => new Response(body, init));
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  };

  it.each(['notes.txt', 'Rates.CSV'])('%s is read from one signed URL and handed over as text, markup included', async (name) => {
    const fetchMock = serve('a,b\n<script>alert(1)</script>,2');
    const { target, getSignedUrl } = make(name);
    expect(await target.load(signal)).toEqual({ mode: 'text', text: 'a,b\n<script>alert(1)</script>,2' });
    expect(getSignedUrl).toHaveBeenCalledExactlyOnceWith('org/p/file');
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith('https://signed.test/x', { signal, credentials: 'omit' });
  });

  it('a file at the limit previews; one byte more is refused as too large', async () => {
    serve('x'.repeat(TEXT_PREVIEW_MAX_BYTES));
    expect(await make('a.txt').target.load(signal)).toMatchObject({ mode: 'text' });
    serve('x'.repeat(TEXT_PREVIEW_MAX_BYTES + 1));
    await expect(make('a.txt').target.load(signal)).rejects.toMatchObject({ kind: 'too_large' });
  });

  it('stops reading as soon as the limit is passed, whatever size the server announces', async () => {
    const chunk = new Uint8Array(TEXT_PREVIEW_MAX_BYTES / 4);
    let sent = 0;
    const cancel = vi.fn();
    serve(new ReadableStream({ pull(c) { sent += 1; c.enqueue(chunk); }, cancel }));
    await expect(make('a.txt').target.load(signal)).rejects.toMatchObject({ kind: 'too_large' });
    expect(sent).toBeLessThan(10);
    expect(cancel).toHaveBeenCalled();
  });

  it.each([
    ['UTF-8 with a byte-order mark', [0xef, 0xbb, 0xbf, 0xc3, 0xa9], 'é'],
    ['UTF-16 from Excel "Unicode text"', [0xff, 0xfe, 0xe9, 0x00], 'é'],
    ['a Windows-1252 export', [0x63, 0x61, 0x66, 0xe9], 'café'],
  ])('decodes %s', async (_label, bytes, text) => {
    serve(new Uint8Array(bytes));
    expect(await make('a.csv').target.load(signal)).toEqual({ mode: 'text', text });
  });

  it('an answer without a body is unavailable, and an empty file is empty text', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null)));
    await expect(make('a.txt').target.load(signal)).rejects.toMatchObject({ kind: 'unavailable' });
    serve('');
    expect(await make('a.txt').target.load(signal)).toEqual({ mode: 'text', text: '' });
  });

  it('an expired link or a network failure is an unavailable preview', async () => {
    serve('{"error":"expired"}', { status: 400 });
    await expect(make('a.txt').target.load(signal)).rejects.toMatchObject({ kind: 'unavailable' });
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('network')));
    await expect(make('a.txt').target.load(signal)).rejects.toMatchObject({ kind: 'unavailable' });
  });
});
