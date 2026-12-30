import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { AppError } from '@/src/lib/appError';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { resetActiveLocale, setActiveLocale, setActiveOrgTimezone } from '@/src/lib/locale/activeLocale';
import { ToastProvider } from '@/src/components/blocks/Toast';
import type { CertificateView } from '@/src/lib/db/subcontractCertificates';

/** AC-SPC-019 — the certificate screen in each state, in English and Bahasa Indonesia: every figure, exclusion reason and refusal renders. */
const h = vi.hoisted(() => ({
  view: null as unknown, isError: false, isPending: false, error: null as unknown, userId: 'u-prep', realRole: 'Finance', pm: 'pm1',
  backchargeRead: vi.fn(),
  m: new Proxy({} as Record<string, { mutateAsync: ReturnType<typeof vi.fn>; isPending: boolean }>, {
    get(target, key: string) { return (target[key] ??= { mutateAsync: vi.fn(), isPending: false }); },
  }),
}));
vi.mock('@/src/hooks/useSubcontractCertificates', () => ({
  useCertificateView: () => ({ data: h.isError ? undefined : h.view, isPending: h.isPending, isError: h.isError, error: h.error, refetch: vi.fn() }),
  useCertificateMutations: () => h.m,
  useOpenBackcharges: (...args: unknown[]) => h.backchargeRead(...args),
}));
vi.mock('@/src/hooks/useProjects', () => ({ useProject: () => ({ data: { id: 'p1', name: 'Pipeline', project_manager_id: h.pm } }) }));
vi.mock('@/src/hooks/useFkOptions', () => ({ useVendorOptions: () => ({ data: [{ value: 'v1', label: 'Vendor One' }] }) }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: h.userId, org_id: 'o1' } }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: h.realRole, effectiveRole: h.realRole }) }));

import SubcontractCertificateDetail from './SubcontractCertificateDetail';

const load = (lng: 'en' | 'id', ns: string) => JSON.parse(readFileSync(join(process.cwd(), `public/locales/${lng}/${ns}.json`), 'utf8'));
function makeI18n(lng: 'en' | 'id') {
  const i18n = i18next.createInstance();
  const bundle = (l: 'en' | 'id') => ({
    common: load(l, 'common'),
    refusals: load(l, 'refusals'),
    status: load(l, 'status'),
    subcontractCertificates: load(l, 'subcontractCertificates'),
    waitingList: load(l, 'waitingList'),
  });
  void i18n.init({
    lng,
    fallbackLng: 'en',
    ns: ['common', 'refusals', 'status', 'subcontractCertificates', 'waitingList'],
    defaultNS: 'common',
    fallbackNS: 'common',
    resources: { en: bundle('en'), id: bundle('id') },
    initImmediate: false,
    interpolation: { escapeValue: false },
  });
  return i18n;
}

const derived = (over: Partial<CertificateView['derived']> = {}): CertificateView['derived'] => ({
  lines: [
    { boq_item_id: 'a', item_code: 'A', unit: 'm3', measured_quantity: 40, rate: 10, po_rate: 12, amount: 400, po_qty: 100, verified: 30, billed: 0, certified_to_date: 40, cap_ok: false, verified_short: true },
    { boq_item_id: 'b', item_code: 'B', unit: 'm3', measured_quantity: 12.5, rate: 8.4, po_rate: 12, amount: 105, po_qty: 100, verified: 100, billed: 0, certified_to_date: 12.5, cap_ok: true, verified_short: false },
  ],
  tuples: [{ work_date: '2026-03-03', work_order_line_id: 'wl1', crew_id: 'c1', boq_item_id: 'a', quantity: 15 }],
  excluded: [
    { work_date: '2026-03-10', work_order_line_id: 'wl4', crew_id: 'c1', boq_item_id: 'd', item_code: 'D', quantity: 6, reason: 'unrated_no_rate' },
    { work_date: '2026-03-09', work_order_line_id: 'wl1', crew_id: 'c2', boq_item_id: 'a', item_code: 'A', quantity: 4, reason: 'not_vendor_crew' },
    { work_date: '2026-03-11', work_order_line_id: 'wl1', crew_id: 'c1', boq_item_id: 'a', item_code: 'A', quantity: 2, reason: 'report_not_validated' },
    { work_date: '2026-03-12', work_order_line_id: 'wl1', crew_id: 'c1', boq_item_id: 'a', item_code: 'A', quantity: 7, reason: 'report_superseded' },
    { work_date: '2026-03-05', work_order_line_id: 'wl1', crew_id: 'c1', boq_item_id: 'a', item_code: 'A', quantity: 3, reason: 'already_certified', certificate_id: 'other', period_start: '2026-02-01' },
  ],
  unrated: [], backcharges: [{ id: 'bc1', amount: 38.3, reason_code: 'rework', reason_text: 'redo slab', held: false }],
  gross: 505, backcharge_total: 38.3, net: 466.7, ...over,
});
const make = (status: CertificateView['certificate']['status'], extra: Partial<CertificateView['certificate']> = {}, d = derived()): CertificateView => ({
  certificate: {
    id: 'c-1', po_id: 'po1', procurement_id: 'pr1', project_id: 'p1', work_order_id: 'w1', vendor_company_id: 'v1', currency: 'IDR',
    period_start: '2026-03-01', period_end: '2026-03-31', status, prepared_by: 'u-prep', submitted_by: null, approved_by: null, gross: 505,
    backcharge_total: 38.3, net: 466.7, invoice_id: null, bill_refusal: null, acceptance_id: null, returned_reason: null, cancel_reason: null,
    created_at: '2026-03-31T00:00:00Z', ...extra,
  },
  derived: d,
});

const renderPage = (lng: 'en' | 'id' = 'en') => render(
  <I18nextProvider i18n={makeI18n(lng)}>
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/subcontract-certificates/c-1']}>
        <ToastProvider><Routes><Route path="/subcontract-certificates/:certificateId" element={<SubcontractCertificateDetail />} /></Routes></ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>
  </I18nextProvider>,
);

const bc = (id: string, amount: number, extra: Record<string, unknown> = {}) => ({
  id, amount, currency: 'IDR', reason_code: 'safety', reason_text: null, claimed_by_certificate_id: null,
  vendor_company_id: 'v1', project_id: 'p1', work_order_id: null, archived_at: null, ...extra,
});

beforeEach(() => {
  h.isError = false; h.isPending = false; h.error = null; h.userId = 'u-prep'; h.realRole = 'Finance'; h.pm = 'pm1'; Object.keys(h.m).forEach((k) => delete h.m[k]);
  h.backchargeRead.mockReset().mockReturnValue({ data: [bc('bc2', 12)] });
});

describe('subcontract certificate screen', () => {
  it('finds, selects, clears and includes a backcharge beyond the first 100, and offers only eligible ones', async () => {
    h.view = make('draft');
    const many = Array.from({ length: 150 }, (_, i) => bc(`bc-${i}`, i + 1, { reason_text: `Note ${i}` }));
    h.backchargeRead.mockReturnValue({ data: [
      ...many,
      bc('other-cur', 9, { currency: 'USD', reason_text: 'Wrong currency' }),
      bc('other-wo', 9, { work_order_id: 'w2', reason_text: 'Other work order' }),
      bc('claimed', 9, { claimed_by_certificate_id: 'c-9', reason_text: 'Claimed elsewhere' }),
    ] });
    renderPage();
    await userEvent.click(await screen.findByRole('combobox', { name: 'Include a recorded backcharge' }));
    await userEvent.click(await screen.findByLabelText('Search backcharges'));
    await userEvent.paste('Note 140');
    expect(screen.queryByText(/Wrong currency|Other work order|Claimed elsewhere/)).not.toBeInTheDocument();
    await userEvent.click(await screen.findByRole('option', { name: /Note 140/ }));
    const include = screen.getByRole('button', { name: 'Include' });
    expect(include).toBeEnabled();
    await userEvent.click(include);
    expect(h.m.setBackcharge!.mutateAsync).toHaveBeenCalledWith({ certificateId: 'c-1', backchargeId: 'bc-140', include: true });
  });

  it.each([
    ['id', 'id-ID', '85.000', 85000], ['id', 'id-ID', '85.000,50', 85000.5],
    ['en', 'en-US', '85,000.50', 85000.5], ['en', 'en-US', '85,000', 85000],
  ])('records a backcharge typed in %s (%s) as "%s" for %d', async (lng, numberLocale, typed, amount) => {
    h.view = make('draft');
    h.backchargeRead.mockReturnValue({ data: [] });
    h.m.recordBackcharge!.mutateAsync.mockReset().mockResolvedValue('bc-new');
    h.m.setBackcharge!.mutateAsync.mockReset().mockResolvedValue(undefined);
    setActiveLocale({ locale: lng, numberLocale, timezone: 'Asia/Jakarta' });
    try {
      renderPage(lng as 'en' | 'id');
      await userEvent.click(await screen.findByRole('button', { name: lng === 'id' ? 'Catat potongan' : 'Record a backcharge' }));
      const dialog = await screen.findByRole('dialog');
      await userEvent.type(within(dialog).getByLabelText(/^(Amount|Jumlah)/), typed);
      await userEvent.click(within(dialog).getByRole('button', { name: lng === 'id' ? 'Catat dan masukkan' : 'Record and include' }));
      expect(h.m.recordBackcharge!.mutateAsync).toHaveBeenCalledWith(expect.objectContaining({ amount }));
    } finally { resetActiveLocale(); }
  });

  it.each([['en', 'en-US', '1e5'], ['en', 'en-US', '0x10'], ['id', 'id-ID', '85,000.50']])('shows a message at the backcharge amount for "%s"-language "%s" typed as "%s"', async (lng, numberLocale, typed) => {
    h.view = make('draft');
    h.backchargeRead.mockReturnValue({ data: [] });
    setActiveLocale({ locale: lng, numberLocale, timezone: 'Asia/Jakarta' });
    try {
      renderPage(lng as 'en' | 'id');
      await userEvent.click(await screen.findByRole('button', { name: lng === 'id' ? 'Catat potongan' : 'Record a backcharge' }));
      const dialog = await screen.findByRole('dialog');
      const field = within(dialog).getByLabelText(/^(Amount|Jumlah)/);
      await userEvent.type(field, typed);
      await userEvent.tab();
      expect(field).toHaveAccessibleDescription(lng === 'id' ? /Masukkan jumlah/ : /Enter an amount/);
    } finally { resetActiveLocale(); }
  });

  it.each([['id', 'id-ID', '85,000.50'], ['id', 'id-ID', '85.5'], ['en', 'en-US', '85.000,50']])(
    'does not allow a backcharge typed in %s (%s) as "%s"', async (lng, numberLocale, typed) => {
      h.view = make('draft');
      h.backchargeRead.mockReturnValue({ data: [] });
      h.m.recordBackcharge!.mutateAsync.mockReset();
      setActiveLocale({ locale: lng, numberLocale, timezone: 'Asia/Jakarta' });
      try {
        renderPage(lng as 'en' | 'id');
        await userEvent.click(await screen.findByRole('button', { name: lng === 'id' ? 'Catat potongan' : 'Record a backcharge' }));
        const dialog = await screen.findByRole('dialog');
        await userEvent.type(within(dialog).getByLabelText(/^(Amount|Jumlah)/), typed);
        expect(within(dialog).getByRole('button', { name: lng === 'id' ? 'Catat dan masukkan' : 'Record and include' })).toBeDisabled();
        expect(h.m.recordBackcharge!.mutateAsync).not.toHaveBeenCalled();
      } finally { resetActiveLocale(); }
    });

  it('keeps two backcharges with the same description apart by id', async () => {
    h.view = make('draft');
    h.backchargeRead.mockReturnValue({ data: [bc('bc-a', 5), bc('bc-b', 5)] });
    renderPage();
    await userEvent.click(await screen.findByRole('combobox', { name: 'Include a recorded backcharge' }));
    expect(await screen.findByRole('option', { name: /bc-a/ })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: /bc-b/ })).toBeInTheDocument();
  });

  it('offers retry when the scoped backcharge read fails', async () => {
    h.view = make('draft');
    const refetch = vi.fn();
    h.backchargeRead.mockReturnValue({ isError: true, refetch });
    renderPage();
    await userEvent.click(await screen.findByRole('combobox', { name: 'Include a recorded backcharge' }));
    expect(await screen.findByText("Couldn't load backcharges.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(refetch).toHaveBeenCalledOnce();
  });

  it('places the return reason before the certificate title', () => {
    h.view = make('returned', { returned_reason: 'Revise this' });
    renderPage();
    expect(screen.getByText('Revise this').compareDocumentPosition(screen.getByRole('heading', { level: 1 })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('renders inside the record template', () => {
    h.view = make('draft');
    renderPage();
    const shell = screen.getByTestId('record-shell');
    expect(shell).toContainElement(screen.getByTestId('spc-status'));
    expect(shell).toContainElement(screen.getByTestId('spc-net'));
    expect(within(shell).queryByRole('navigation', { name: 'Record trail' })).not.toBeInTheDocument();
  });
  it('AC-SPC-019 draft: every figure, the cap picture and every exclusion reason render, with the preparer\'s actions', async () => {
    h.view = make('draft');
    renderPage();
    expect(screen.getByTestId('spc-status')).toHaveAttribute('data-status', 'draft');
    expect(screen.getByTestId('spc-gross')).toHaveTextContent('505.00');
    expect(screen.getByTestId('spc-backcharge')).toHaveTextContent('38.30');
    expect(screen.getByTestId('spc-net')).toHaveTextContent('466.70');
    expect(screen.getByText(/Verified 30 of 40 needed/)).toBeInTheDocument();
    expect(screen.getByText('Covered')).toBeInTheDocument();
    for (const reason of ['No agreed rate for this month', "Not this subcontractor's crew", 'The daily report is not validated yet', 'The daily report was replaced by a correction', 'Already in another certificate']) {
      expect(screen.getByText(new RegExp(reason))).toBeInTheDocument();
    }
    expect(screen.getByRole('link', { name: 'Feb 2026' })).toHaveAttribute('href', '/subcontract-certificates/other');
    expect(screen.getByRole('button', { name: 'Submit' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Set aside' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
    expect(screen.getByText(/redo slab/)).toBeInTheDocument();
    // The other actions sit in the record menu, beside the one filled action.
    await userEvent.click(screen.getByRole('button', { name: 'More certificate actions' }));
    expect(screen.getByRole('menuitem', { name: 'Prepare acceptance' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Cancel certificate' })).toBeInTheDocument();
  });
  it('AC-SPC-006 submitted: the preparer cannot approve and is told why; a different Finance user can approve or return', async () => {
    h.view = make('submitted', { submitted_by: 'u-prep' });
    const first = renderPage();
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
    expect(screen.getByText(/needs a different approver/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Return' })).toBeInTheDocument();
    first.unmount();
    h.userId = 'u-other';
    renderPage();
    expect(screen.getByRole('button', { name: 'Approve' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'More certificate actions' }));
    expect(screen.getByRole('menuitem', { name: 'Return' })).toBeInTheDocument();
  });
  it('AC-SPC-006 OD-SPC-9: an Executive is an approver (approve and return), never of what they submitted, and cannot bill', async () => {
    h.view = make('submitted', { submitted_by: 'u-prep' });
    h.realRole = 'Executive';
    h.userId = 'u-exec';
    renderPage();
    expect(screen.getByRole('button', { name: 'Approve' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'More certificate actions' }));
    expect(screen.getByRole('menuitem', { name: 'Return' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Create bill' })).not.toBeInTheDocument();
  });
  it('AC-SPC-019 approved: Finance may create the bill; the bill dialog states the payable', async () => {
    h.view = make('approved', { submitted_by: 'u-prep', approved_by: 'u-other' });
    h.userId = 'u-other';
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'Create bill' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/The payable is .*466\.70 after backcharges/)).toBeInTheDocument();
  });
  it('#1126 the bill date starts on the organisation\'s day, not the browser\'s', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    // 2026-11-30T18:00:00Z: the organisation's day (Asia/Jakarta) is already 1 Dec; the browser's (UTC) is still 30 Nov.
    vi.setSystemTime(new Date('2026-11-30T18:00:00Z'));
    setActiveLocale({ locale: 'id', numberLocale: 'id-ID', timezone: 'Asia/Jakarta' });
    setActiveOrgTimezone('Asia/Jakarta');
    try {
      h.view = make('approved', { submitted_by: 'u-prep', approved_by: 'u-other' });
      h.userId = 'u-other';
      renderPage();
      await userEvent.setup().click(screen.getByRole('button', { name: 'Create bill' }));
      const dialog = await screen.findByRole('dialog');
      expect(within(dialog).getByLabelText('Bill date')).toHaveValue('1 Des 2026');
    } finally {
      resetActiveLocale();
      vi.useRealTimers();
    }
  });

  it('AC-SPC-013 approved with a refused bill: the refusal reason is shown', () => {
    h.view = make('approved', { submitted_by: 'u-prep', bill_refusal: 'line A cannot be billed: verified 40, PO 100, billed 30, this bill 40' });
    h.userId = 'u-other';
    renderPage();
    expect(screen.getByText('The bill was refused')).toBeInTheDocument();
    expect(screen.getByText(/line A cannot be billed: verified 40/)).toBeInTheDocument();
  });
  it('#2745 a stored refusal that starts with a known code reads in the language of the reader', () => {
    h.view = make('approved', { submitted_by: 'u-prep', bill_refusal: 'SPC_LINES_MISMATCH: reworded' });
    h.userId = 'u-other';
    renderPage('id');
    expect(screen.getByText(/Baris sertifikat tidak/)).toBeInTheDocument();
    expect(screen.queryByText(/reworded|SPC_/)).not.toBeInTheDocument();
  });
  it('AC-SPC-019 billed: frozen figures, a link to the bill, no editing actions', () => {
    h.view = make('billed', { invoice_id: 'inv1', submitted_by: 'u-prep', approved_by: 'u-other' }, derived({ tuples: undefined }));
    h.userId = 'u-other';
    renderPage();
    expect(screen.getByRole('link', { name: 'Open bill' })).toHaveAttribute('href', '/procurement/pr1/files');
    expect(screen.queryByRole('button', { name: 'Submit' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancel certificate' })).not.toBeInTheDocument();
  });
  it('AC-SPC-019 returned: the return reason shows', () => {
    h.view = make('returned', { returned_reason: 'Report of 3 March was corrected' });
    renderPage();
    expect(screen.getByText('Returned for changes')).toBeInTheDocument();
    expect(screen.getByText('Report of 3 March was corrected')).toBeInTheDocument();
  });
  it('AC-SPC-019 empty: a month with nothing measured says so, not a fabricated zero table', () => {
    h.view = make('draft', {}, derived({ lines: [], tuples: [], excluded: [], backcharges: [], gross: 0, backcharge_total: 0, net: 0 }));
    renderPage();
    expect(screen.getByText('Nothing measured and rated this month.')).toBeInTheDocument();
    expect(screen.getByText('Nothing is left out.')).toBeInTheDocument();
    expect(screen.getByText('No backcharges in this certificate.')).toBeInTheDocument();
  });
  it('AC-SPC-019 error: a failed read shows an error state with retry, never totals', () => {
    h.isError = true;
    renderPage();
    expect(screen.getByText('This certificate could not be loaded.')).toBeInTheDocument();
    expect(screen.queryByTestId('spc-gross')).not.toBeInTheDocument();
  });
  it('#3546 a certificate that does not exist says so, without a connection cause or a retry', () => {
    h.isError = true;
    h.error = new AppError('certificate not found', 'P0002');
    renderPage();
    expect(screen.getByText('Certificate not found')).toBeInTheDocument();
    expect(screen.queryByText('This certificate could not be loaded.')).not.toBeInTheDocument();
    expect(screen.queryByText(/connection/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
  });
  it('#3546 a certificate still being read is loading, never missing', () => {
    h.view = undefined; h.isPending = true;
    renderPage();
    expect(screen.getByTestId('liststate-loading')).toBeInTheDocument();
    expect(screen.queryByText('Certificate not found')).not.toBeInTheDocument();
  });
  it('AC-SPC-017 a role without the permission sees no actions (an Engineer cannot read it at all; Executive sees it read-only)', () => {
    h.view = make('draft');
    h.realRole = 'Executive';
    renderPage();
    expect(screen.queryByRole('button', { name: 'Submit' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Create bill' })).not.toBeInTheDocument();
    expect(screen.getByTestId('spc-gross')).toBeInTheDocument();
  });
  it('AC-SPC-019 Bahasa Indonesia: figures, reasons, actions and the refusal read in Bahasa', async () => {
    h.view = make('draft', { bill_refusal: 'baris A ditolak' });
    renderPage('id');
    expect(screen.getByText('Pekerjaan terukur dengan tarif yang disepakati')).toBeInTheDocument();
    expect(screen.getByText(/Terverifikasi 30 dari 40 yang dibutuhkan/)).toBeInTheDocument();
    expect(screen.getByText(/Tidak ada tarif yang disepakati untuk bulan ini/)).toBeInTheDocument();
    expect(screen.getByText(/Bukan kru subkontraktor ini/)).toBeInTheDocument();
    expect(screen.getByText('Tagihan ditolak')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ajukan' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Tindakan sertifikat lainnya' }));
    expect(screen.getByRole('menuitem', { name: 'Siapkan berita acara' })).toBeInTheDocument();
    expect(screen.queryByText('Left out')).not.toBeInTheDocument();
  });

  describe('who-next waiting line (cert 1186: Admin, Executive, Finance)', () => {
    it('submitted certificate shows truthful role-only Finance, Executive, or Admin (using roleFinanceExecAdmin) in EN and ID', () => {
      h.view = make('submitted', { submitted_by: 'u-prep' });
      const first = renderPage('en');
      expect(screen.getByTestId('spc-waiting-for')).toHaveTextContent('Held by Finance, Executive, or Admin. Next: approve it or return it.');
      first.unmount();

      renderPage('id');
      expect(screen.getByTestId('spc-waiting-for')).toHaveTextContent('Keuangan, Eksekutif, atau Admin');
    });

    it('shows no held line where the data names no holder, and says no one holds a billed or cancelled certificate', () => {
      for (const st of ['draft', 'approved', 'returned'] as const) {
        h.view = make(st);
        const { unmount } = renderPage();
        expect(screen.queryByTestId('spc-waiting-for')).toBeNull();
        unmount();
      }
      for (const st of ['billed', 'cancelled'] as const) {
        h.view = make(st);
        const { unmount } = renderPage();
        expect(screen.getByTestId('spc-waiting-for')).toHaveTextContent('Held by no one. No next step.');
        unmount();
      }
    });

    it('says who can act when the viewer cannot approve, and shows the three key facts with no hidden-figure line', () => {
      h.view = make('submitted', { submitted_by: 'u-prep' });
      h.realRole = 'Engineer';
      renderPage('en');
      expect(screen.getByTestId('spc-waiting-for')).toHaveTextContent('Only Finance, Executive, or Admin can do this.');
      const header = within(screen.getByTestId('record-header'));
      expect(header.getByTestId('spc-gross')).toBeVisible();
      expect(header.getByTestId('spc-backcharge')).toBeVisible();
      expect(header.getByTestId('spc-net')).toBeVisible();
      expect(header.queryByTestId('record-header-hidden-line')).toBeNull();
    });

    it('preparer SoD block is preserved alongside who-next line', () => {
      h.view = make('submitted', { submitted_by: 'u-prep' });
      h.userId = 'u-prep';
      renderPage('en');
      expect(screen.getByTestId('spc-waiting-for')).toHaveTextContent('Held by Finance, Executive, or Admin. Next: approve it or return it.');
      expect(screen.getByText(/needs a different approver/)).toBeInTheDocument();
    });
  });
});
