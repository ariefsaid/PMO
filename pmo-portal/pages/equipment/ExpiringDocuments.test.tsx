import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { formatDay } from '@/src/lib/format';
import { BahasaProvider } from '@/test/bahasa';

const h = vi.hoisted(() => ({ q: { data: undefined as unknown, isPending: false, isError: false, refetch: vi.fn() }, subjectError: false, subjectMissing: false, subjectPending: false, subjectRefetch: vi.fn(), mayEdit: true }));
vi.mock('@/src/hooks/useDocumentExpiry', () => ({
  useExpiringDocuments: () => h.q,
  useSubjectDocuments: () => ({ isError: h.subjectError, isPending: h.subjectPending, refetch: h.subjectRefetch, data: h.subjectPending ? undefined : h.subjectMissing ? [] : [{ id: 'd1', type_id: 't1', number: 'WP-1', issued_on: null, expires_on: '2026-12-20', location_note: null, medical_status: null, is_medical: false, attachment_path: null }] }),
  useRecordRenewal: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useDocumentTypes: () => ({ data: [{ id: 't1', name: 'Work permit', is_medical: false }] }),
  useExpiryDocumentMutations: () => ({ create: { mutateAsync: vi.fn() }, update: { mutateAsync: vi.fn() }, archive: { mutateAsync: vi.fn() } }),
}));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => h.mayEdit }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Admin', effectiveRole: 'Admin' }) }));
vi.mock('@/src/components/blocks/Toast', async (orig) => ({ ...(await orig<typeof import('@/src/components/blocks/Toast')>()), useToast: () => ({ toast: vi.fn() }) }));

vi.mock('@/src/components/tasks/FollowUpTaskButton', () => ({
  // The real button hides itself without the right to create a task (its own test proves that); the stub follows the same flag.
  FollowUpTaskButton: (p: { type: string; recordId: string; defaultName: string; actionLabel?: string; actionAriaLabel?: string; choose?: { endDate: string | null }; lookup?: boolean }) => !h.mayEdit ? null : (
    <button type="button" data-testid="follow-up" data-type={p.type} data-record={p.recordId} data-name={p.defaultName} data-end={p.choose?.endDate ?? ''} data-lookup={String(p.lookup)}
      aria-label={p.actionAriaLabel}>{p.actionLabel}</button>
  ),
}));

import ExpiringDocumentsPage from './ExpiringDocuments';

const row = (over: Record<string, unknown> = {}) => ({
  id: 'd1', subject_kind: 'person', subject_id: 'p1', subject_name: 'Person One', type_name: 'Work permit', is_medical: false,
  number: 'WP-1', expires_on: '2026-12-20', days_left: 30, medical_status: null, location_note: 'Site office', ...over,
});
import { ToastProvider } from '@/src/components/blocks/Toast';
const renderPage = (url = '/') => render(<MemoryRouter initialEntries={[url]}><ToastProvider><ExpiringDocumentsPage /></ToastProvider></MemoryRouter>);

describe('ExpiringDocumentsPage (AC-DEX-006)', () => {
  beforeEach(() => { h.subjectError = false; h.subjectMissing = false; h.subjectPending = false; h.subjectRefetch = vi.fn(); h.mayEdit = true; h.q = { data: undefined, isPending: false, isError: false, refetch: vi.fn() }; });

  it('keeps the subject filter while paging and opening a record', async () => {
    h.q.data = Array.from({ length: 51 }, (_, i) => row({ id: `d${i}`, subject_id: `p${i}`, subject_name: `Journey person ${String(i).padStart(2, '0')}`, days_left: i - 51 }));
    renderPage('/?kind=person');
    const user = userEvent.setup();
    expect(screen.getByRole('button', { name: 'Subject filter options' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Next page' }));
    expect(screen.getByRole('link', { name: 'Open the record of Journey person 50' })).toHaveAttribute('href', '/equipment/people/p50');
    await user.click(screen.getByRole('button', { name: 'Previous page' }));
    expect(screen.getByRole('link', { name: 'Open the record of Journey person 00' })).toHaveAttribute('href', '/equipment/people/p0');
  });

  it('shows the matching and total document counts in the list toolbar', () => {
    h.q.data = [row(), row({ id: 'd2', subject_kind: 'equipment', subject_id: 'a1', subject_name: 'Crane One' })];
    renderPage('/?kind=equipment');
    expect(screen.getByTestId('list-page-count')).toHaveTextContent('1 of 2');
    expect(screen.getByRole('link', { name: 'Open the record of Crane One' })).toHaveAttribute('href', '/equipment/assets/a1');
  });

  it('localises the toolbar count in Indonesian', () => {
    h.q.data = [row(), row({ id: 'd2', subject_kind: 'equipment', subject_id: 'a1', subject_name: 'Crane One' })];
    render(<BahasaProvider namespaces={['ui']}><MemoryRouter initialEntries={['/?kind=equipment']}><ToastProvider><ExpiringDocumentsPage /></ToastProvider></MemoryRouter></BahasaProvider>);
    expect(screen.getByTestId('list-page-count')).toHaveTextContent('1 dari 2');
  });

  it.each([
    ['person', 'Person One', 'Crane One'],
    ['equipment', 'Crane One', 'Person One'],
  ])('filters the list to %s documents', (kind, visible, hidden) => {
    h.q.data = [row(), row({ id: 'd2', subject_kind: 'equipment', subject_id: 'a1', subject_name: 'Crane One' })];
    renderPage(`/?kind=${kind}`);
    expect(screen.getAllByText(visible).length).toBeGreaterThan(0);
    expect(screen.queryByText(hidden)).not.toBeInTheDocument();
  });

  it('keeps the filter available when no documents match', () => {
    h.q.data = [row()];
    renderPage('/?kind=equipment');
    expect(screen.getByText('No documents match these filters.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Subject filter options/ })).toBeInTheDocument();
  });

  it('lets a reader select equipment and remove the filter', async () => {
    h.q.data = [row(), row({ id: 'd2', subject_kind: 'equipment', subject_id: 'a1', subject_name: 'Crane One' })];
    renderPage();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Add filter' }));
    await user.click(await screen.findByRole('option', { name: 'Subject' }));
    await user.click(await screen.findByRole('option', { name: 'Equipment' }));
    expect(screen.queryByText('Person One')).not.toBeInTheDocument();
    expect(screen.getByText('Crane One')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Subject filter options' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Remove filter' }));
    expect(screen.getByText('Person One')).toBeInTheDocument();
  });

  it('lists what expires, with days left and where the paper is kept', () => {
    h.q.data = [row(), row({ id: 'd2', subject_name: 'Crane One', type_name: 'Equipment certificate', days_left: -3, number: 'EC-1' })];
    renderPage();
    expect(screen.getAllByText('Person One').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Kept at: Site office').length).toBeGreaterThan(0);
    expect(screen.getAllByText('30').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Expired 3 days ago').length).toBeGreaterThan(0);
  });

  it('shows a medical document as a status only, never a number', () => {
    h.q.data = [row({ is_medical: true, medical_status: 'fit', number: null, type_name: 'Medical check' })];
    renderPage();
    expect(screen.getAllByText('Fit').length).toBeGreaterThan(0);
    expect(screen.queryByText('R-99')).toBeNull();
  });

  it('AC-EXM-004 offers "Record renewal" on a person\'s document only (not equipment, not a medical status)', () => {
    h.mayEdit = false; // the direct manager is not an editor: the row offers the renewal date
    h.q.data = [row(), row({ id: 'd2', subject_kind: 'equipment', subject_id: 'a1', subject_name: 'Crane One' }), row({ id: 'd3', subject_name: 'Medic', is_medical: true, medical_status: 'fit', number: null })];
    renderPage();
    expect(screen.getAllByRole('button', { name: 'Record renewal for Person One' }).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Record renewal for Crane One' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Record renewal for Medic' })).toBeNull();
  });

  it('AC-EQM-007 shows the expiry date in the app date style, not as raw 2026-12-20', () => {
    h.q.data = [row()];
    renderPage();
    expect(screen.getAllByText(formatDay('2026-12-20')).length).toBeGreaterThan(0);
    expect(screen.queryByText('2026-12-20')).not.toBeInTheDocument();
  });

  it('AC-EQM-007 each row opens its record and offers a renew action to someone who may edit', async () => {
    h.q.data = [row()];
    renderPage();
    expect(screen.getAllByRole('link', { name: 'Open the record of Person One' })[0]).toHaveAttribute('href', '/equipment/people/p1');
    await userEvent.click(screen.getAllByRole('button', { name: 'Renew Work permit of Person One' })[0]);
    expect(await screen.findByRole('heading', { name: 'Renew document' })).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toHaveTextContent('Person One');
  });

  it('AC-EQM-007 a reader who may not edit sees the record link and no renew action', () => {
    h.mayEdit = false;
    h.q.data = [row()];
    renderPage();
    expect(screen.getAllByRole('link', { name: 'Open the record of Person One' }).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: /^Renew/ })).not.toBeInTheDocument();
  });

  it('explains an empty window', () => {
    h.q.data = [];
    renderPage();
    expect(screen.getByText('Nothing expires in the next 30 days')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('offers retry when the read fails', () => {
    h.q.isError = true;
    renderPage();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });
});

describe('Task column (#3850)', () => {
  beforeEach(() => { h.subjectError = false; h.subjectMissing = false; h.subjectPending = false; h.mayEdit = true; h.q = { data: undefined, isPending: false, isError: false, refetch: vi.fn() }; });
  const withTask = { task_id: 't1', task_name: 'Renew Work permit · Person One', task_status: 'In Progress', task_assignee_name: 'Officer One', task_end_date: '2026-12-20' };

  it('a row with no open task offers one create button, named for the document, and no link', () => {
    h.q.data = [row({ days_left: 4 })];
    renderPage();
    const b = screen.getByRole('button', { name: 'Create task to renew Work permit of Person One' });
    expect(b).toHaveTextContent('Create task');
    expect(b).toHaveAttribute('data-type', 'expiry_document');
    expect(b).toHaveAttribute('data-record', 'd1');
    expect(b).toHaveAttribute('data-name', 'Renew Work permit · Person One');
    expect(b).toHaveAttribute('data-lookup', 'false');
    expect(screen.queryByRole('link', { name: /Open task/ })).toBeNull();
  });

  it('an ordinary document names its type and subject in the prefilled task name', () => {
    h.q.data = [row({ is_medical: false })];
    renderPage();
    expect(screen.getByTestId('follow-up')).toHaveAttribute('data-name', 'Renew Work permit · Person One');
  });

  it('a restricted (medical) document gets a neutral task name, with neither its type nor the person', () => {
    h.q.data = [row({ is_medical: true, medical_status: 'fit', number: null, type_name: 'Medical check', subject_name: 'Person One' })];
    renderPage();
    const name = screen.getByTestId('follow-up').getAttribute('data-name') ?? '';
    expect(name).toBe('Renew a restricted document');
    expect(name).not.toMatch(/Medical|Person One/);
  });

  it('the Task column comes after Kept at and before the actions', () => {
    h.q.data = [row()];
    renderPage();
    const heads = screen.getAllByRole('columnheader').map((c) => c.textContent?.trim());
    expect(heads.indexOf('Task')).toBeGreaterThan(heads.indexOf('Kept at'));
    expect(heads.indexOf('Task')).toBeLessThan(heads.length - 1);
  });

  it('keeps the dot with the assignee, so it never starts a line, and the date stays whole', () => {
    h.q.data = [row(withTask)];
    renderPage();
    const line = screen.getByText(/Officer One/);
    expect(line.textContent).toContain('Officer One\u00A0· ');
    expect(line.querySelector('.whitespace-nowrap')?.textContent).toBe(formatDay('2026-12-20'));
  });

  it('lets the days-left text wrap, and keeps its figures on the right', () => {
    h.q.data = [row({ days_left: -9 }), row({ id: 'd2', days_left: 12 })];
    renderPage();
    const cell = screen.getByText('Expired 9 days ago').closest('td') as HTMLElement;
    expect(cell.className).not.toContain('whitespace-nowrap');
    expect(cell.className).toContain('text-right');
    expect((screen.getByText('12').closest('td') as HTMLElement).className).toContain('text-right');
  });

  it('puts the location in the person cell as a labelled line under the kind, and has no Kept at column', () => {
    h.q.data = [row({ subject_kind: 'equipment', subject_id: 'a1', subject_name: 'Crane One', location_note: 'Site office' })];
    renderPage();
    expect(screen.queryByRole('columnheader', { name: /Kept at/ })).toBeNull();
    const cell = screen.getByRole('link', { name: 'Open the record of Crane One' }).closest('th,td') as HTMLElement;
    expect(cell.textContent).toMatch(/Equipment.*Kept at: Site office/);
  });

  it('shows no location line when the row has no location', () => {
    h.q.data = [row({ location_note: null })];
    renderPage();
    expect(screen.queryByText(/Kept at:/)).toBeNull();
  });

  it('breaks a long location with no spaces inside the cell', () => {
    h.q.data = [row({ location_note: 'A'.repeat(60) })];
    renderPage();
    expect(screen.getByText(/Kept at: A+/).parentElement?.className).toMatch(/break-words|overflow-wrap:anywhere/);
  });

  it('offers the Kept at filter only when a row has a location', () => {
    h.q.data = [row({ location_note: null })];
    renderPage('/');
    expect(screen.queryByRole('button', { name: /Kept at filter/ })).toBeNull();
  });

  it('filters by location alone, kept in the URL', () => {
    h.q.data = [row({ location_note: 'Site office' }), row({ id: 'd2', subject_name: 'Person Two', location_note: 'Yard' })];
    renderPage('/?place=Yard');
    expect(screen.getByText('Person Two')).toBeInTheDocument();
    expect(screen.queryByText('Person One')).toBeNull();
    expect(screen.getByRole('button', { name: /Kept at filter/ })).toBeInTheDocument();
  });

  it('combines the location filter with the subject filter', () => {
    h.q.data = [
      row({ location_note: 'Yard' }),
      row({ id: 'd2', subject_kind: 'equipment', subject_id: 'a1', subject_name: 'Crane One', location_note: 'Yard' }),
      row({ id: 'd3', subject_kind: 'equipment', subject_id: 'a2', subject_name: 'Crane Two', location_note: 'Site office' }),
    ];
    renderPage('/?kind=equipment&place=Yard');
    expect(screen.getByText('Crane One')).toBeInTheDocument();
    expect(screen.queryByText('Crane Two')).toBeNull();
    expect(screen.queryByText('Person One')).toBeNull();
  });

  it('lets a reader pick a location from the filter', async () => {
    h.q.data = [row({ location_note: 'Site office' }), row({ id: 'd2', subject_name: 'Person Two', location_note: 'Yard' })];
    renderPage();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Add filter' }));
    await user.click(await screen.findByRole('option', { name: 'Kept at' }));
    await user.click(await screen.findByRole('option', { name: 'Yard' }));
    expect(screen.queryByText('Person One')).toBeNull();
    expect(screen.getByText('Person Two')).toBeInTheDocument();
  });

  it('the end date defaults to the expiry date, and to today when already expired', () => {
    h.q.data = [row({ id: 'due', days_left: 4, expires_on: '2026-12-20' }), row({ id: 'gone', days_left: -3, expires_on: '2026-12-10' })];
    renderPage();
    const ends = screen.getAllByTestId('follow-up').map((b) => b.getAttribute('data-end'));
    expect(ends).toContain('2026-12-20');
    expect(ends).toContain('2026-12-13');
  });

  it('a row with an open task shows its status, assignee and end date as a link, and no create button', () => {
    h.q.data = [row(withTask)];
    renderPage();
    const link = screen.getByRole('link', { name: 'Open task: Renew Work permit · Person One' });
    expect(link).toHaveAttribute('href', '/tasks/t1');
    expect(screen.getByText('In progress')).toBeInTheDocument();
    expect(screen.getByText(/Officer One/)).toBeInTheDocument();
    expect(screen.queryByTestId('follow-up')).toBeNull();
  });

  it('a row whose last task is Done (no open task in the read) offers the button again', () => {
    h.q.data = [row({ task_id: null, task_status: null })];
    renderPage();
    expect(screen.getByTestId('follow-up')).toBeInTheDocument();
  });

  it('without the right to create a task there is no button, but an existing task still shows as a link', () => {
    h.mayEdit = false;
    h.q.data = [row(), row({ id: 'd2', subject_name: 'Person Two', ...withTask })];
    renderPage();
    expect(screen.queryByTestId('follow-up')).toBeNull();
    expect(screen.getByRole('link', { name: /Open task:/ })).toBeInTheDocument();
  });

  it('draws no Task column when nothing expires', () => {
    h.q.data = [];
    renderPage();
    expect(screen.queryByRole('columnheader', { name: 'Task' })).toBeNull();
  });
});

describe('RenewDocument read states (#3546)', () => {
  beforeEach(() => { h.subjectError = false; h.subjectMissing = false; h.subjectPending = false; h.subjectRefetch = vi.fn(); h.mayEdit = true; h.q = { data: undefined, isPending: false, isError: false, refetch: vi.fn() }; });
  const openRenew = async () => {
    h.q.data = [row()];
    const view = renderPage();
    await userEvent.click(screen.getAllByRole('button', { name: 'Renew Work permit of Person One' })[0]);
    return view;
  };

  it('a pending renewal read offers Back to list, and a late success never reopens the form', async () => {
    h.subjectPending = true;
    const focus = vi.spyOn(HTMLElement.prototype, 'focus');
    const view = await openRenew();
    // The panel is below the list: focus must not scroll the page away from the row the person chose.
    expect(focus).toHaveBeenLastCalledWith({ preventScroll: true });
    focus.mockRestore();
    const opener = screen.getAllByRole('button', { name: 'Renew Work permit of Person One' })[0];
    const back = screen.getByRole('button', { name: 'Back to list' });
    expect(back).toHaveFocus();
    await userEvent.click(back);
    expect(opener).toHaveFocus();
    h.subjectPending = false;
    view.rerender(<MemoryRouter initialEntries={['/']}><ToastProvider><ExpiringDocumentsPage /></ToastProvider></MemoryRouter>);
    expect(screen.queryByRole('heading', { name: 'Renew document' })).not.toBeInTheDocument();
    expect(screen.queryByText('Record not found')).not.toBeInTheDocument();
  });

  it('a confirmed missing record shows Record not found and Back to list closes it', async () => {
    h.subjectMissing = true;
    await openRenew();
    expect(await screen.findByText('Record not found')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Back to list' }));
    expect(screen.queryByText('Record not found')).not.toBeInTheDocument();
    expect(screen.getByRole('table')).toBeInTheDocument();
  });

  it('a failed read retries only that lookup, ignores a second press while it runs, and keeps focus on Retry', async () => {
    h.subjectError = true;
    h.subjectRefetch = vi.fn(() => new Promise<void>(() => {}));
    await openRenew();
    const retry = screen.getByRole('button', { name: 'Retry' });
    await userEvent.click(retry);
    await userEvent.click(retry);
    expect(h.subjectRefetch).toHaveBeenCalledTimes(1);
    expect(retry).toBeInTheDocument();
    expect(retry).toHaveFocus();
  });

  it('a failed read offers Back to list that closes the renewal', async () => {
    h.subjectError = true;
    await openRenew();
    await userEvent.click(screen.getByRole('button', { name: 'Back to list' }));
    expect(screen.queryByText('Something went wrong')).not.toBeInTheDocument();
  });

  it('a permitted role opens the renewal form on a successful read', async () => {
    await openRenew();
    expect(await screen.findByRole('heading', { name: 'Renew document' })).toBeInTheDocument();
  });
});
