import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { AppError } from '@/src/lib/appError';
import { setOrgStageNames } from '@/src/lib/status/orgStageNames';
import { BahasaProvider } from '@/test/bahasa';

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

const winEligibility = vi.hoisted(() => ({ data: 'allowed' as string | undefined, isFetching: false, isError: false }));
// AC-3023: the sales-pipeline entitlement the control's move list is shaped by.
const featureState = vi.hoisted(() => ({ pipelineOn: true }));

const mockEligibility = vi.fn((..._args: unknown[]) => winEligibility);
const mockMutate = vi.fn();
const mockMutateAsync = vi.fn();

vi.mock('@/src/auth/impersonation', () => ({
  useEffectiveRole: vi.fn(() => ({ effectiveRole: 'Project Manager' })),
}));

vi.mock('@/src/auth/useFeature', () => ({
  // AC-3023's sales-pipeline gate: tests here default to the pipeline ON (the static map);
  // the feature-off menu shape is pinned separately below.
  useFeature: vi.fn(() => featureState.pipelineOn),
}));

vi.mock('@/src/hooks/useProjectTransitions', () => ({
  useProjectWinEligibility: (...args: unknown[]) => mockEligibility(...args),
  useProjectTransition: vi.fn(() => ({
    mutate: mockMutate,
    mutateAsync: mockMutateAsync,
    isError: false,
    error: null,
    isPending: false,
  })),
}));

import ProjectStatusControl from './ProjectStatusControl';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { useProjectTransition } from '@/src/hooks/useProjectTransitions';

const negotiationProject = {
  id: 'proj-1',
  status: 'Negotiation' as const,
  customer_contract_ref: null as string | null,
};

const wonProject = {
  id: 'proj-2',
  status: 'Won, Pending KoM' as const,
  customer_contract_ref: 'CPO-2026-001',
};

// useToast requires a ToastProvider ancestor (PR1-PR3 toast-on-resolve).
const renderControl = (project: React.ComponentProps<typeof ProjectStatusControl>['project']) =>
  render(
    <ToastProvider>
      <ProjectStatusControl project={project} />
    </ToastProvider>,
  );

/** The ConfirmDialog primary/destructive commit button (inside the portal). */
const getConfirmButton = (label: RegExp) =>
  screen.getByRole('button', { name: label });

beforeEach(() => {
  vi.clearAllMocks();
  featureState.pipelineOn = true;
  winEligibility.data = 'allowed';
  winEligibility.isFetching = false;
  winEligibility.isError = false;
  // Reset to PM role
  vi.mocked(useEffectiveRole).mockReturnValue({ effectiveRole: 'Project Manager', realRole: 'Project Manager', canImpersonate: false, viewAs: vi.fn() });
  vi.mocked(useProjectTransition).mockReturnValue({
    mutate: mockMutate,
    mutateAsync: mockMutateAsync,
    isError: false,
    error: null,
    isPending: false,
  } as unknown as ReturnType<typeof useProjectTransition>);
});

describe('ProjectStatusControl — the pipeline-off move list (AC-3023)', () => {
  it('AC-3023: with the sales-pipeline module off, a Lead menu offers the direct win and no pipeline stage; with it on, the Lead menu keeps the stage and no win', async () => {
    const user = userEvent.setup();
    const lead = { id: 'proj-lead', status: 'Leads' as const, customer_contract_ref: null };

    featureState.pipelineOn = false;
    const { unmount } = renderControl(lead);
    await user.click(screen.getByRole('button', { name: /change status/i }));
    expect(screen.getByRole('button', { name: /Won, pending kickoff/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Quotation Submitted/i })).not.toBeInTheDocument();
    unmount();

    featureState.pipelineOn = true;
    renderControl(lead);
    await user.click(screen.getByRole('button', { name: /change status/i }));
    expect(screen.getByRole('button', { name: /Quotation Submitted/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Won, pending kickoff/i })).not.toBeInTheDocument();
  });
});

describe('ProjectStatusControl stage names (#2906)', () => {
  it('AC-STG-007: the status menu offers the organisation name for a renamed stage, in English and in Bahasa', async () => {
    const rows = [{ status: 'Tender Submitted', label_en: 'Bid sent', label_id: 'Penawaran dikirim' }];
    try {
      for (const [locale, name] of [['en', 'Bid sent'], ['id', 'Penawaran dikirim']] as const) {
        setOrgStageNames(rows, locale);
        const { unmount } = renderControl(negotiationProject);
        await userEvent.click(screen.getByRole('button', { name: /change status/i }));
        expect(screen.getByRole('button', { name })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /Loss Tender/i })).toBeInTheDocument();
        unmount();
      }
    } finally {
      setOrgStageNames([], 'en');
    }
  });
});

describe('ProjectStatusControl', () => {
  it('AC-1004: ProjectStatusControl offers exactly the legal next statuses for the current status, requires a customer contract ref + date when target is Won, Pending KoM, surfaces a mutation error inline, and is hidden for a non-write role (FR-PR-005/011, NFR-PR-UI-001)', async () => {
    const user = userEvent.setup();

    // Render the control for a Negotiation project
    renderControl(negotiationProject);

    // Open the status control (click "Change Status" button)
    const changeBtn = screen.getByRole('button', { name: /change status/i });
    await user.click(changeBtn);

    // Offers exactly the legal next statuses for Negotiation
    // LEGAL: ['Won, Pending KoM', 'Tender Submitted', 'Loss Tender']
    expect(screen.getByRole('button', { name: /Won, pending kickoff/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Tender Submitted/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Loss Tender/i })).toBeInTheDocument();
    // NOT legal from Negotiation:
    expect(screen.queryByRole('button', { name: /Ongoing Project/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /PQ Submitted/i })).not.toBeInTheDocument();

    // Selecting 'Won, Pending KoM' reveals contract ref + contract date inputs
    await user.click(screen.getByRole('button', { name: /Won, pending kickoff/i }));

    const refInput = screen.getByRole('textbox', { name: /customer contract ref/i });
    const dateInput = screen.getByLabelText(/contract date/i);
    const submitBtn = screen.getByRole('button', { name: /confirm/i });

    // Submit is blocked until both filled
    await user.click(submitBtn);
    expect(mockMutate).not.toHaveBeenCalled();

    // Fill both inputs
    await user.type(refInput, 'CPO-TEST-1');
    await user.type(dateInput, '2026-03-15');
    await user.click(submitBtn);

    expect(mockMutate).toHaveBeenCalledWith({
      id: 'proj-1',
      to: 'Won, Pending KoM',
      opts: { customerContractRef: 'CPO-TEST-1', contractDate: '2026-03-15' },
    });
  });

  it('subscribes to win eligibility only while its chooser or form is open', async () => {
    const user = userEvent.setup();
    renderControl(negotiationProject);
    expect(mockEligibility).toHaveBeenLastCalledWith('proj-1', false);
    await user.click(screen.getByRole('button', { name: /change status/i }));
    expect(mockEligibility).toHaveBeenLastCalledWith('proj-1', true);
    await user.click(screen.getByRole('button', { name: /Won, pending kickoff/i }));
    expect(mockEligibility).toHaveBeenLastCalledWith('proj-1', true);
    await user.click(screen.getByRole('button', { name: /^cancel$/i }));
    expect(mockEligibility).toHaveBeenLastCalledWith('proj-1', false);
  });

  it('keeps an open win form bound to the current decision', async () => {
    const user = userEvent.setup();
    const view = renderControl(negotiationProject);
    await user.click(screen.getByRole('button', { name: /change status/i }));
    await user.click(screen.getByRole('button', { name: /Won, pending kickoff/i }));
    await user.type(screen.getByLabelText(/customer contract ref/i), 'CPO-TEST');
    await user.type(screen.getByLabelText(/contract date/i), '2026-03-15');
    winEligibility.isFetching = true;
    view.rerender(<ToastProvider><ProjectStatusControl project={negotiationProject} /></ToastProvider>);
    expect(screen.queryByRole('button', { name: /^confirm$/i })).not.toBeInTheDocument();
    expect(screen.getByText('Checking win eligibility…')).toBeInTheDocument();
    winEligibility.isFetching = false;
    winEligibility.isError = true;
    view.rerender(<ToastProvider><ProjectStatusControl project={negotiationProject} /></ToastProvider>);
    expect(screen.queryByRole('button', { name: /^confirm$/i })).not.toBeInTheDocument();
    expect(screen.getByText('Win eligibility is unavailable. Refresh this page and try again.')).toBeInTheDocument();
    winEligibility.isError = false;
    winEligibility.data = 'reviewer_required';
    view.rerender(<ToastProvider><ProjectStatusControl project={negotiationProject} /></ToastProvider>);
    expect(screen.queryByRole('button', { name: /^confirm$/i })).not.toBeInTheDocument();
    expect(screen.getByText(/Ask your supervisor or a more senior reviewer/)).toBeInTheDocument();
    expect(mockMutate).not.toHaveBeenCalled();
    winEligibility.data = 'allowed';
    view.rerender(<ToastProvider><ProjectStatusControl project={negotiationProject} /></ToastProvider>);
    await user.click(screen.getByRole('button', { name: /^confirm$/i }));
    expect(mockMutate).toHaveBeenCalledOnce();
  });

  it('waits for a fresh eligibility decision before offering win', async () => {
    winEligibility.isFetching = true;
    renderControl(negotiationProject);
    await userEvent.click(screen.getByRole('button', { name: /change status/i }));
    expect(screen.queryByRole('button', { name: /Won, pending kickoff/i })).not.toBeInTheDocument();
  });

  it('asks for a refresh when win eligibility is unavailable', async () => {
    winEligibility.data = 'unavailable';
    renderControl(negotiationProject);
    await userEvent.click(screen.getByRole('button', { name: /change status/i }));
    expect(screen.queryByRole('button', { name: /Won, pending kickoff/i })).not.toBeInTheDocument();
    expect(screen.getByText('Win eligibility is unavailable. Refresh this page and try again.')).toBeInTheDocument();
  });

  it('asks for an active reviewer when the recorded reviewer is inactive', async () => {
    winEligibility.data = 'inactive_reviewer';
    renderControl(negotiationProject);
    await userEvent.click(screen.getByRole('button', { name: /change status/i }));
    expect(screen.queryByRole('button', { name: /Won, pending kickoff/i })).not.toBeInTheDocument();
    expect(screen.getByText(/Ask an active supervisor/)).toBeInTheDocument();
  });

  it('explains a win that requires an eligible reviewer before collecting contract details', async () => {
    winEligibility.data = 'reviewer_required';
    renderControl(negotiationProject);
    await userEvent.click(screen.getByRole('button', { name: /change status/i }));
    expect(screen.queryByRole('button', { name: /Won, pending kickoff/i })).not.toBeInTheDocument();
    expect(screen.getByText(/Ask your supervisor or a more senior reviewer/)).toBeInTheDocument();
    expect(screen.queryByLabelText(/customer contract ref/i)).not.toBeInTheDocument();
  });

  // AC-1005 (#2326): the Engineer row here uses a Won project; the older Engineer test below uses Negotiation.
  // one source — the roles transition_project accepts (Admin, Executive, Project Manager, Finance).
  it.each([
    ['Admin', true],
    ['Executive', true],
    ['Project Manager', true],
    ['Finance', true],
    ['Engineer', false],
  ] as const)('AC-1005 (#2326): "Change status" for %s is offered=%s, matching the server role list', (role, offered) => {
    vi.mocked(useEffectiveRole).mockReturnValue({
      effectiveRole: role as never,
      realRole: role as never,
      canImpersonate: false,
      viewAs: vi.fn(),
    });
    renderControl(wonProject);
    const button = screen.queryByRole('button', { name: /change status/i });
    expect(Boolean(button)).toBe(offered);
  });

  // Adds: effectiveRole and realRole differ. The gate reads the REAL role (usePermission.ts), so an Admin
  // viewing as Engineer is still offered the control; the view-as banner explains the state.
  it('AC-1005 (#2326): "Change status" follows the real role for an Admin viewing as Engineer', () => {
    vi.mocked(useEffectiveRole).mockReturnValue({
      effectiveRole: 'Engineer',
      realRole: 'Admin',
      canImpersonate: true,
      viewAs: vi.fn(),
    });
    renderControl(wonProject);
    const button = screen.getByRole('button', { name: /change status/i });
    expect(button).toBeEnabled();
  });

  it('is hidden for a non-write role (Engineer)', () => {
    vi.mocked(useEffectiveRole).mockReturnValue({
      effectiveRole: 'Engineer',
      realRole: 'Engineer',
      canImpersonate: false,
      viewAs: vi.fn(),
    });

    renderControl(negotiationProject);
    expect(screen.queryByRole('button', { name: /change status/i })).not.toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// PR1-PR3 — confirm-before-write (owner rule: nothing mutates on a single click)
// ---------------------------------------------------------------------------
describe('ProjectStatusControl — confirm before write (PR1-PR3)', () => {
  it('PR1: a forward target opens a default-tone confirm and does NOT mutate until Confirm; then toasts on resolve', async () => {
    const user = userEvent.setup();
    mockMutateAsync.mockReset();
    // mutateAsync resolves so the toast-on-resolve path runs (the control awaits it).
    mockMutateAsync.mockResolvedValue(undefined);

    renderControl(negotiationProject);
    await user.click(screen.getByRole('button', { name: /change status/i }));
    await user.click(screen.getByRole('button', { name: /Tender Submitted/i }));

    // The dropdown selection must NOT have fired the mutation yet.
    expect(mockMutateAsync).not.toHaveBeenCalled();
    // A confirm dialog (default tone => role=dialog) is shown.
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    // Commit via the confirm button (verb + object).
    await user.click(getConfirmButton(/Move to Tender Submitted/i));
    expect(mockMutateAsync).toHaveBeenCalledWith({
      id: 'proj-1',
      to: 'Tender Submitted',
      opts: undefined,
    });

    // PR1 toast-on-resolve (§6.7): success toast appears.
    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent(/Tender Submitted/i),
    );
  });

  it('PR3: a Loss/terminal target opens a DESTRUCTIVE modal (role=alertdialog) and only Confirm mutates', async () => {
    const user = userEvent.setup();
    mockMutateAsync.mockReset();
    mockMutateAsync.mockResolvedValue(undefined);

    renderControl(negotiationProject);
    await user.click(screen.getByRole('button', { name: /change status/i }));
    await user.click(screen.getByRole('button', { name: /Loss Tender/i }));

    expect(mockMutateAsync).not.toHaveBeenCalled();
    // Destructive => alertdialog with a Mark-lost confirm.
    const dlg = screen.getByRole('alertdialog');
    expect(dlg).toBeInTheDocument();

    await user.selectOptions(screen.getByRole('combobox', { name: /Reason/i }), 'price');
    await user.click(getConfirmButton(/Mark lost/i));
    expect(mockMutateAsync).toHaveBeenCalledWith({
      id: 'proj-1',
      to: 'Loss Tender',
      opts: { lostReason: 'price', lostNote: undefined },
    });
  });

  it('PR2: the win path is unchanged — submitting the inline win form mutates directly (no extra confirm)', async () => {
    const user = userEvent.setup();
    mockMutate.mockReset();

    renderControl(negotiationProject);
    await user.click(screen.getByRole('button', { name: /change status/i }));
    await user.click(screen.getByRole('button', { name: /Won, pending kickoff/i }));
    await user.type(screen.getByRole('textbox', { name: /customer contract ref/i }), 'CPO-W-1');
    await user.type(screen.getByLabelText(/contract date/i), '2026-03-15');
    await user.click(screen.getByRole('button', { name: /^confirm$/i }));

    expect(mockMutate).toHaveBeenCalledWith({
      id: 'proj-1',
      to: 'Won, Pending KoM',
      opts: { customerContractRef: 'CPO-W-1', contractDate: '2026-03-15' },
    });
  });
});

describe('ProjectStatusControl — popover collision-aware placement (#2)', () => {
  it('the MOVE TO dropdown anchors right-0 (not left-0) to stay within the viewport when far-right', async () => {
    const user = userEvent.setup();
    renderControl(negotiationProject);
    await user.click(screen.getByRole('button', { name: /change status/i }));

    // Find the dropdown panel (it has the "Move to" heading)
    const panel = screen.getByText(/move to/i).closest('div')!;
    // Must anchor to the right edge of the trigger (right-0) not left-0
    expect(panel.className).toContain('right-0');
    expect(panel.className).not.toContain('left-0');
  });

  it('the win-capture form panel also anchors right-0 to avoid viewport overflow', async () => {
    const user = userEvent.setup();
    renderControl(negotiationProject);
    await user.click(screen.getByRole('button', { name: /change status/i }));
    await user.click(screen.getByRole('button', { name: /Won, pending kickoff/i }));

    const form = screen.getByRole('textbox', { name: /customer contract ref/i }).closest('form')!;
    expect(form.className).toContain('right-0');
    expect(form.className).not.toContain('left-0');
  });
});

describe('ProjectStatusControl — Won project', () => {
  it('shows legal next statuses for Won, Pending KoM project', async () => {
    const user = userEvent.setup();
    renderControl(wonProject);

    await user.click(screen.getByRole('button', { name: /change status/i }));

    // Legal from Won, Pending KoM: Ongoing Project, On Hold, Close Out
    expect(screen.getByRole('button', { name: /Ongoing Project/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /On Hold/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Close Out/i })).toBeInTheDocument();
    // NOT legal from Won, Pending KoM (pipeline move would be illegal)
    expect(screen.queryByRole('button', { name: /Negotiation/i })).not.toBeInTheDocument();
  });
});

describe('ProjectStatusControl: a failed change reads in plain words (#1682)', () => {
  const win = 'so you cannot win it: it must be confirmed through set_project_contract_value';
  // [name, the error as the repository throws it, English sentence, Indonesian sentence]
  const cases: [string, Error, RegExp, RegExp][] = [
    ['an unknown server error', new AppError('null value in column "org_id" of relation "projects"', '23502'),
      /The status was not changed\. Refresh this page and try again\./, /Status tidak berubah\. Muat ulang halaman ini dan coba lagi\./],
    ['an unknown rule', new AppError('some_internal_guard fired', 'P0001'),
      /The status was not changed\. Refresh/, /Status tidak berubah\. Muat ulang/],
    ['an error with no code', new Error('Unexpected token < in JSON'),
      /The status was not changed\. Refresh/, /Status tidak berubah\. Muat ulang/],
    ['an illegal move', new AppError('illegal transition Negotiation -> Close Out', 'P0001'),
      /cannot move to that status from its current one/, /tidak dapat dipindah ke status itu dari status saat ini/],
    ['a role refusal', new AppError('not authorized', '42501'),
      /You do not have permission to change this project's status/, /Anda tidak memiliki izin untuk mengubah status proyek ini/],
    ['a row-security refusal', new AppError('new row violates row-level security policy for table "projects"', '42501'),
      /You do not have permission to change this project's status/, /Anda tidak memiliki izin untuk mengubah status proyek ini/],
    ['a missing project', new AppError('project not found', 'P0002'), /This project was not found/, /Proyek ini tidak ditemukan/],
    ['a lost reply', new TypeError('Failed to fetch'), /could not confirm whether the status was saved/, /tidak dapat memastikan apakah status tersimpan/],
    ['a module that is off', new AppError('feature_off', 'P0001', 'sales_pipeline'), /sales pipeline is turned off/, /Pipeline penjualan tidak aktif/],
    ['a missing lost reason', new AppError('a reason is required when a deal is lost or declined', 'P0001'),
      /A reason is required when a deal is lost or declined\./, /Alasan wajib diisi saat peluang kalah atau ditolak\./],
    ['a missing lost note', new AppError('a note is required when the reason is other', 'P0001'),
      /Add a note when the reason is Other/, /Isi catatan jika alasannya Lainnya/],
    ['a long lost note', new AppError('the note is limited to 500 characters', 'P0001'), /Shorten the note to 500 characters/, /Persingkat catatan menjadi maksimal 500 karakter/],
    ['missing contract details', new AppError('customer contract ref and date are required to win', 'P0001'),
      /Enter the customer contract reference and the contract date/, /Isi referensi kontrak klien dan tanggal kontrak/],
    ['a value nobody senior set', new AppError(`this deal's contract value was not set by anyone senior to you, ${win}`, '42501'),
      /Ask your supervisor or a more senior reviewer/, /Minta atasan atau peninjau yang lebih senior/],
    ['a value with no author', new AppError(`this deal's contract value has no recorded author, ${win}`, '42501'),
      /Ask your supervisor or a more senior reviewer/, /Minta atasan atau peninjau yang lebih senior/],
    ['a value set by a former member', new AppError(`this deal's contract value was set by someone who is no longer an active member of this organisation, ${win}`, '42501'),
      /Ask an active supervisor/, /Minta atasan yang aktif/],
    ['an earlier stage dated later', new AppError('an earlier stage date set by a person is after 2026-03-15; change that stage date first', '23514'),
      /An earlier stage is dated after 15 Mar.*Change that stage date first/, /Tahap sebelumnya bertanggal setelah 15 Mar.*Ubah tanggal tahap itu dahulu/],
    ['a contract dated later', new AppError('the contract date is after 2026-03-15; correct it first', '23514'),
      /The contract date is after 15 Mar.*Correct the contract date first/, /Tanggal kontrak setelah 15 Mar.*Perbaiki tanggal kontrak dahulu/],
    ['the plan limit', new AppError('active project limit reached: 5 of 5', 'PL002'),
      /reached your plan's active-project limit.*Archive an active project/, /Batas proyek aktif pada paket Anda sudah tercapai.*Arsipkan proyek aktif/],
    ['a coded refusal', new AppError('SAV_CHANGED: row version differs', 'SAV02'), /This record changed since you opened it/, /Data ini berubah sejak Anda membukanya/],
  ];
  const show = (locale: 'en' | 'id') => render(
    <BahasaProvider locale={locale} namespaces={['boardDrag']}>
      <ToastProvider><ProjectStatusControl project={negotiationProject} /></ToastProvider>
    </BahasaProvider>,
  );

  describe.each(['en', 'id'] as const)('in %s', (locale) => {
    it.each(cases)('the inline message for %s hides the server text', (_name, error, en, id) => {
      vi.mocked(useProjectTransition).mockReturnValue({
        mutate: mockMutate, mutateAsync: mockMutateAsync, isError: true, error, isPending: false,
      } as unknown as ReturnType<typeof useProjectTransition>);
      show(locale);
      const alert = within(screen.getByTestId('project-status-control')).getByRole('alert');
      expect(alert).toHaveTextContent(locale === 'en' ? en : id);
      expect(alert.textContent).not.toContain(error.message);
    });

    it('the toast for a refused move hides the server text', async () => {
      const user = userEvent.setup();
      mockMutateAsync.mockRejectedValueOnce(new AppError('illegal transition Negotiation -> Tender Submitted', 'P0001'));
      show(locale);
      await user.click(screen.getByRole('button', { name: /change status|ubah status/i }));
      await user.click(screen.getByRole('button', { name: locale === 'en' ? 'Tender Submitted' : 'Tender diajukan' }));
      await user.click(screen.getByRole('button', { name: /^(Move to|Pindah ke) / }));
      const title = await screen.findByText(locale === 'en' ? 'Status change failed' : 'Perubahan status gagal');
      const toast = title.closest('[data-sonner-toast]');
      expect(toast).toHaveTextContent(locale === 'en' ? /cannot move to that status/ : /tidak dapat dipindah ke status itu/);
      expect(document.body.textContent).not.toMatch(/illegal transition/);
    });
  });
});
