import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { BahasaProvider } from '@/test/bahasa';
import { setActiveLocale } from '@/src/lib/locale/activeLocale';
import { ContractNoteHostContext } from '../contractNoteHost';
import { WorkOrderLinkNote, type LinkNote } from './WorkOrderLinkNote';

const row = { wo_number: 'WO-2026-011', title: 'Second phase', status: 'Issued' as const };
const setLocale = (locale: 'en' | 'id') => setActiveLocale({ locale, numberLocale: locale === 'en' ? 'en-US' : 'id-ID', timezone: 'UTC' });
const show = (note: LinkNote | null, locale: 'en' | 'id' = 'en', onRetry: (() => void) | null = null, onClose = vi.fn()) => {
  setLocale(locale);
  return render(<MemoryRouter><BahasaProvider locale={locale} namespaces={['workOrders']}><WorkOrderLinkNote note={note} onClose={onClose} onRetry={onRetry} /></BahasaProvider></MemoryRouter>);
};
afterEach(() => setLocale('en'));

describe('WorkOrderLinkNote (#3845)', () => {
  it.each([
    ['en', { kind: 'right' }, '“Edit work order” did not open. Your role may not do it. Ask the project manager or an Admin.'],
    ['id', { kind: 'right' }, '“Edit SPK” tidak dibuka. Peran Anda tidak boleh melakukannya. Minta manajer proyek atau Admin.'],
    ['en', { kind: 'state', allowed: ['Draft'] }, '“Edit work order” did not open. Work order WO-2026-011 is Issued. “Edit work order” is for Draft.'],
    ['id', { kind: 'state', allowed: ['Draft'] }, '“Edit SPK” tidak dibuka. Perintah kerja WO-2026-011 berstatus Diterbitkan. “Edit SPK” hanya untuk status Draf.'],
    ['en', { kind: 'setting' }, '“Edit work order” did not open. The ERP connection is not switched on. An Admin sets it.'],
    ['id', { kind: 'setting' }, '“Edit SPK” tidak dibuka. Koneksi ERP belum aktif. Admin yang mengaturnya.'],
    ['en', { kind: 'because', reason: 'bastNotDraft' }, '“Edit work order” did not open. This BAST is no longer a draft.'],
    ['id', { kind: 'because', reason: 'closesByBast' }, '“Edit SPK” tidak dibuka. Perintah kerja ini ditutup saat BAST akhir dikonfirmasi.'],
  ] as const)('%s %o', (locale, cause, text) => {
    show({ kind: 'cause', action: 'edit', row, cause }, locale);
    expect(screen.getByRole('status')).toHaveTextContent(text);
    expect(screen.queryByRole('button', { name: /Retry|Coba/ })).toBeNull();
  });

  it.each([
    ['en', 'This work order is not in this project, or your role does not see it.'],
    ['id', 'Perintah kerja ini tidak ada di proyek ini atau tidak terlihat untuk peran Anda.'],
  ] as const)('says a work order was not found (%s)', (locale, text) => {
    show({ kind: 'notFound' }, locale);
    expect(screen.getByRole('status')).toHaveTextContent(text);
  });

  it('closes with its ×', async () => {
    const onClose = vi.fn();
    show({ kind: 'notFound' }, 'en', null, onClose);
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('a failed read keeps the error card with Retry and shows no reason', async () => {
    const onRetry = vi.fn();
    show({ kind: 'notFound' }, 'en', onRetry);
    expect(screen.queryByText(/not in this project/)).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it('draws nothing without a note, and stands in the place the page gives it', () => {
    const { container } = show(null);
    expect(container).toBeEmptyDOMElement();
    const host = document.body.appendChild(document.createElement('div'));
    render(<MemoryRouter><BahasaProvider locale="en"><ContractNoteHostContext.Provider value={host}><WorkOrderLinkNote note={{ kind: 'notFound' }} onClose={vi.fn()} onRetry={null} /></ContractNoteHostContext.Provider></BahasaProvider></MemoryRouter>);
    expect(host).toHaveTextContent('not in this project');
    host.remove();
  });
});
