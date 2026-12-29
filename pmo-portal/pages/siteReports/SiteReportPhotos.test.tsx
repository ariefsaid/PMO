import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { AppError } from '@/src/lib/appError';
import type { DsrPhoto, DsrReport } from '@/src/lib/db/dailySiteReports';

const h = vi.hoisted(() => ({
  m: { uploadPhoto: { mutateAsync: vi.fn(), isPending: false }, removePhoto: { mutateAsync: vi.fn(), isPending: false } },
}));
vi.mock('@/src/hooks/useDailySiteReports', () => ({
  useDailySiteReportMutations: () => h.m,
}));

import { SiteReportPhotos } from './SiteReportPhotos';

const load = (lng: 'en' | 'id', ns: string) => JSON.parse(readFileSync(join(process.cwd(), `public/locales/${lng}/${ns}.json`), 'utf8'));
function makeI18n(lng: 'en' | 'id') {
  const i18n = i18next.createInstance();
  void i18n.init({
    lng,
    fallbackLng: 'en',
    fallbackNS: 'common',
    ns: ['common', 'siteReport'],
    defaultNS: 'siteReport',
    resources: { en: { common: load('en', 'common'), siteReport: load('en', 'siteReport') }, id: { common: load('id', 'common'), siteReport: load('id', 'siteReport') } },
    initImmediate: false,
    interpolation: { escapeValue: false },
  });
  return i18n;
}

const report = (status: DsrReport['status']): DsrReport => ({
  id: 'r1', org_id: 'o1', project_id: 'p1', work_order_id: 'w1', work_date: '2026-11-20', status, updated_at: '2026-11-20T10:00:00Z',
  version: 1, supersedes_id: null, superseded_at: null, correction_reason: null, author_id: 'u1',
  submitted_at: null, validated_by: null, validated_at: null, returned_reason: null, variant_id: null,
  start_time: null, end_time: null, total_minutes: null, weather_id: null, weather_note: null,
  note: null, crew_id: null, person_id: null, area_id: null,
});

function renderPhotos(report: DsrReport, photos: DsrPhoto[] = [], opts: { currentUserId?: string | null; isAdmin?: boolean } = {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const i18n = makeI18n('en');
  const tree = (value: DsrReport) => (
    <QueryClientProvider client={qc}>
      <I18nextProvider i18n={i18n}>
        <SiteReportPhotos report={value} photos={photos} canWrite currentUserId={opts.currentUserId} isAdmin={opts.isAdmin} />
      </I18nextProvider>
    </QueryClientProvider>
  );
  const view = render(tree(report));
  return { updateReport: (next: DsrReport) => view.rerender(tree(next)) };
}

beforeEach(() => {
  h.m.uploadPhoto.mutateAsync.mockReset();
  h.m.uploadPhoto.isPending = false;
  h.m.removePhoto.mutateAsync.mockReset();
  h.m.removePhoto.isPending = false;
});

const paperForm = (n: number, uploadedBy: string): DsrPhoto => ({
  id: `p${n}`, kind: 'paper_form', file_path: `o1/r1/x/form-${n}.jpg`, created_at: '2026-03-10T10:00:00Z', uploaded_by_id: uploadedBy,
});

describe('#3297 removing a paper-form photo from a submitted report', () => {
  it('the uploader removes one after a confirmation, and the second photo keeps the report valid', async () => {
    h.m.removePhoto.mutateAsync.mockResolvedValue(undefined);
    renderPhotos(report('submitted'), [paperForm(1, 'u1'), paperForm(2, 'u1')], { currentUserId: 'u1' });
    await userEvent.click(screen.getAllByRole('button', { name: /^Remove form-/ })[0]);
    expect(h.m.removePhoto.mutateAsync).not.toHaveBeenCalled();
    expect(screen.getByText('The removal is kept in the report history.')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Remove photo' }));
    expect(h.m.removePhoto.mutateAsync).toHaveBeenCalledWith(expect.objectContaining({ id: 'p1', file_path: 'o1/r1/x/form-1.jpg' }));
  });

  it('offers no removal while the report is a draft, and none for the last paper-form photo', () => {
    renderPhotos(report('draft'), [paperForm(1, 'u1'), paperForm(2, 'u1')], { currentUserId: 'u1' });
    expect(screen.queryByRole('button', { name: /^Remove form-/ })).not.toBeInTheDocument();
    renderPhotos(report('submitted'), [paperForm(1, 'u1')], { currentUserId: 'u1' });
    expect(screen.queryByRole('button', { name: /^Remove form-/ })).not.toBeInTheDocument();
  });

  it('offers no removal to a member who did not upload it, but an Admin sees it', () => {
    renderPhotos(report('submitted'), [paperForm(1, 'u2'), paperForm(2, 'u2')], { currentUserId: 'u1' });
    expect(screen.queryByRole('button', { name: /^Remove form-/ })).not.toBeInTheDocument();
    renderPhotos(report('submitted'), [paperForm(1, 'u2'), paperForm(2, 'u2')], { currentUserId: 'u1', isAdmin: true });
    expect(screen.getAllByRole('button', { name: /^Remove form-/ })).toHaveLength(2);
  });

  it('offers no removal on another kind of photo, which the database would refuse', () => {
    const other: DsrPhoto = { id: 'o1', kind: 'other', file_path: 'o1/r1/x/site.jpg', created_at: '2026-03-10T10:00:00Z', uploaded_by_id: 'u1' };
    renderPhotos(report('submitted'), [paperForm(1, 'u1'), paperForm(2, 'u1'), other], { currentUserId: 'u1' });
    expect(screen.queryByRole('button', { name: 'Remove site.jpg' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /^Remove form-/ })).toHaveLength(2);
  });
});

describe('#2897 photos on a submitted site report', () => {
  it('#3162 a submitted report offers the paper-form photo only, so the validator is not blocked', async () => {
    h.m.uploadPhoto.mutateAsync.mockResolvedValue(undefined);
    renderPhotos(report('submitted'));
    expect(screen.getByRole('button', { name: 'Photo of paper form' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Other photo' })).not.toBeInTheDocument();
    await userEvent.upload(screen.getByTestId('dsr-photo-input'), new File(['x'], 'form.png', { type: 'image/png' }));
    expect(h.m.uploadPhoto.mutateAsync).toHaveBeenCalledWith(expect.objectContaining({ kind: 'paper_form' }));
  });

  it('a validated report offers no upload control on any path, even if the caller passes canWrite', () => {
    renderPhotos(report('validated'));
    expect(screen.queryByRole('button', { name: 'Photo of paper form' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Other photo' })).not.toBeInTheDocument();
    // The hidden file input carries an aria-label, so it stays reachable while the buttons are
    // hidden — the upload path itself must go with the buttons.
    expect(document.querySelector('[data-testid="dsr-photo-input"]')).toBeNull();
  });

  it('closes the retry path when the report is submitted after an upload failed', async () => {
    h.m.uploadPhoto.mutateAsync.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    const { updateReport } = renderPhotos(report('draft'));
    await userEvent.click(screen.getByRole('button', { name: 'Other photo' }));
    await userEvent.upload(screen.getByTestId('dsr-photo-input'), new File(['x'], 'photo.png', { type: 'image/png' }));
    expect(await screen.findByRole('button', { name: 'Retry' })).toBeVisible();

    updateReport(report('submitted'));

    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Photos can be added only before the report is submitted.');
  });

  it('a draft report still offers both upload controls', () => {
    renderPhotos(report('draft'));
    expect(screen.getByRole('button', { name: 'Photo of paper form' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Other photo' })).toBeInTheDocument();
  });

  it.each([
    ['en', 'Photos can be added only before the report is submitted.'],
    ['id', 'Foto hanya dapat ditambahkan sebelum laporan dikirim.'],
  ] as const)('%s: the server refusal on a submitted report reads as the plain sentence, with no Retry', async (lng, sentence) => {
    h.m.uploadPhoto.mutateAsync.mockRejectedValueOnce(
      new AppError('new row violates row-level security policy for table "dsr_photos"', '42501'),
    );
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <I18nextProvider i18n={makeI18n(lng)}>
          <SiteReportPhotos report={report('draft')} photos={[]} canWrite />
        </I18nextProvider>
      </QueryClientProvider>,
    );
    const file = new File(['x'], 'photo.png', { type: 'image/png' });
    await userEvent.upload(screen.getByTestId('dsr-photo-input'), file);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(sentence);
    expect(alert).not.toHaveTextContent('Update failed');
    expect(alert).not.toHaveTextContent("You don't have permission to do that.");
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
  });
});

it("explains a failed site report photo open", async () => { const {repositories} = await import("@/src/lib/repositories"); vi.spyOn(repositories.dailySiteReport, "photoUrl").mockRejectedValueOnce(new TypeError("Failed to fetch")); render(<SiteReportPhotos report={report("validated")} photos={[{id: "p1", file_path: "p.jpg", kind: "paper_form"} as never]} canWrite={false} />); await userEvent.click(screen.getByRole("button", {name: "p.jpg"})); expect(await screen.findByText(/Request timed out/i)).toBeInTheDocument(); });

it('#2084 the hidden photo input is no Tab stop: the visible buttons do the job', () => {
  renderPhotos(report('draft'));
  expect(screen.getByTestId('dsr-photo-input')).toHaveAttribute('tabindex', '-1');
});
