import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => {
  const storage = { upload: vi.fn(), remove: vi.fn(), createSignedUrl: vi.fn() };
  return { storage, storageFrom: vi.fn(() => storage) };
});
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { storage: { from: h.storageFrom } } }));

import {
  ATTACHMENT_URL_SECONDS, attachmentRefusal, removeRecordThenObject, signAttachmentUrl, uploadThenRecord,
} from './attachments';
import { AppError } from '@/src/lib/appError';
import { SIGNED_URL_EXPIRY_SECONDS } from '@/src/lib/fileConstants';

beforeEach(() => {
  h.storageFrom.mockClear();
  h.storage.upload.mockReset(); h.storage.remove.mockReset(); h.storage.createSignedUrl.mockReset();
  h.storage.upload.mockResolvedValue({ data: { path: 'p' }, error: null });
  h.storage.remove.mockResolvedValue({ data: [], error: null });
});

const pdf = (bytes = 1) => new File([new Uint8Array(bytes)], 'r.pdf', { type: 'application/pdf' });

describe('attachmentRefusal', () => {
  const rule = { maxCount: 2, maxBytes: 10, allowedMime: ['application/pdf'] };
  it('checks the count, then the size, then the type', () => {
    expect(attachmentRefusal({ size: 99, type: 'x/y' }, 2, rule)).toBe('count');
    expect(attachmentRefusal({ size: 11, type: 'x/y' }, 0, rule)).toBe('size');
    expect(attachmentRefusal({ size: 10, type: 'x/y' }, 0, rule)).toBe('type');
    expect(attachmentRefusal({ size: 10, type: 'application/pdf' }, 1, rule)).toBeNull();
  });
  it('judges the type the caller names, not only the browser-reported one', () => {
    expect(attachmentRefusal({ size: 1, type: '' }, 0, rule, 'application/pdf')).toBeNull();
  });
});

describe('uploadThenRecord', () => {
  it('uploads the object first, then writes the record, and returns the record', async () => {
    const record = vi.fn(async () => 'row');
    await expect(uploadThenRecord({ bucket: 'b', path: 'o/x/r.pdf', file: pdf(), record })).resolves.toBe('row');
    expect(h.storageFrom).toHaveBeenCalledWith('b');
    expect(h.storage.upload).toHaveBeenCalledWith('o/x/r.pdf', expect.any(File), { contentType: 'application/pdf', upsert: false });
    expect(h.storage.upload.mock.invocationCallOrder[0]).toBeLessThan(record.mock.invocationCallOrder[0]);
    expect(h.storage.remove).not.toHaveBeenCalled();
  });

  it('removes the uploaded object when the record write fails, and rethrows the record error', async () => {
    const refused = new AppError('row refused', '23503');
    await expect(uploadThenRecord({ bucket: 'b', path: 'o/x/r.pdf', file: pdf(), record: async () => { throw refused; } })).rejects.toBe(refused);
    expect(h.storage.remove).toHaveBeenCalledWith(['o/x/r.pdf']);
  });

  it('keeps the record error when the cleanup itself fails', async () => {
    h.storage.remove.mockRejectedValue(new Error('network'));
    const refused = new AppError('row refused', '23503');
    await expect(uploadThenRecord({ bucket: 'b', path: 'p', file: pdf(), record: async () => { throw refused; } })).rejects.toBe(refused);
  });

  it('writes no record when the upload fails, and gives a safe storage error', async () => {
    h.storage.upload.mockResolvedValue({ data: null, error: { message: 'bucket denied', status: 403 } });
    const record = vi.fn();
    await expect(uploadThenRecord({ bucket: 'b', path: 'p', file: pdf(), record })).rejects.toMatchObject({ code: '42501', message: 'The file service could not complete the request.' });
    expect(record).not.toHaveBeenCalled();
  });

  it('uses the content type the caller names', async () => {
    await uploadThenRecord({ bucket: 'b', path: 'p', file: new File(['x'], 'm.eml'), contentType: 'message/rfc822', record: async () => null });
    expect(h.storage.upload.mock.calls[0][2]).toEqual({ contentType: 'message/rfc822', upsert: false });
  });
});

describe('signAttachmentUrl', () => {
  it('signs for the shared view expiry by default', async () => {
    h.storage.createSignedUrl.mockResolvedValue({ data: { signedUrl: 'https://s/f' }, error: null });
    await expect(signAttachmentUrl('b', 'o/x/r.pdf')).resolves.toBe('https://s/f');
    expect(ATTACHMENT_URL_SECONDS.view).toBe(SIGNED_URL_EXPIRY_SECONDS);
    expect(h.storage.createSignedUrl).toHaveBeenCalledWith('o/x/r.pdf', SIGNED_URL_EXPIRY_SECONDS);
  });
  it('signs a short link when asked, and forces a download under the file name', async () => {
    h.storage.createSignedUrl.mockResolvedValue({ data: { signedUrl: 'https://s/f' }, error: null });
    await signAttachmentUrl('b', 'o/x/r.pdf', { expiresIn: ATTACHMENT_URL_SECONDS.short, download: true });
    expect(h.storage.createSignedUrl).toHaveBeenCalledWith('o/x/r.pdf', 300, { download: 'r.pdf' });
  });
  it('refuses with a storage error, or when no link came back', async () => {
    h.storage.createSignedUrl.mockResolvedValue({ data: null, error: { message: 'gone' } });
    await expect(signAttachmentUrl('b', 'p')).rejects.toMatchObject({ message: 'The file service could not complete the request.' });
    h.storage.createSignedUrl.mockResolvedValue({ data: {}, error: null });
    await expect(signAttachmentUrl('b', 'p')).rejects.toBeInstanceOf(AppError);
  });
});

describe('removeRecordThenObject', () => {
  it('removes the record first, then the object', async () => {
    const removeRecord = vi.fn(async () => undefined);
    await removeRecordThenObject('b', 'o/x/r.pdf', removeRecord);
    expect(removeRecord.mock.invocationCallOrder[0]).toBeLessThan(h.storage.remove.mock.invocationCallOrder[0]);
    expect(h.storage.remove).toHaveBeenCalledWith(['o/x/r.pdf']);
  });
  it('leaves the object in place when the record delete is refused', async () => {
    let objectExists = true;
    h.storage.remove.mockImplementation(async () => { objectExists = false; return { error: null }; });
    await expect(removeRecordThenObject('b', 'p', async () => { throw new AppError('refused', '42501'); })).rejects.toMatchObject({ code: '42501' });
    expect(objectExists).toBe(true);
    expect(h.storage.remove).not.toHaveBeenCalled();
  });
  it('reports a failed object removal as a storage error', async () => {
    h.storage.remove.mockResolvedValue({ data: null, error: { message: 'nope' } });
    await expect(removeRecordThenObject('b', 'p', async () => undefined)).rejects.toBeInstanceOf(AppError);
  });
});
