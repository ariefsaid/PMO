import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@/src/components/blocks/Toast';

const h = vi.hoisted(() => ({
  enabled: vi.fn(), checklist: vi.fn(), summary: vi.fn(), due: vi.fn(), saveState: vi.fn(), saveStates: vi.fn(), uploadFile: vi.fn(), fileUrl: vi.fn(), items: vi.fn(), people: vi.fn(), canEdit: true, types: vi.fn(), createDocument: vi.fn(), mayAddMedical: true,
}));
vi.mock('@/src/lib/repositories/clearance', () => ({
  clearanceRepository: { enabled: h.enabled, checklist: h.checklist, summary: h.summary, due: h.due, saveState: h.saveState, saveStates: h.saveStates, uploadFile: h.uploadFile, fileUrl: h.fileUrl, clearState: vi.fn(), items: h.items, setEnabled: vi.fn(), createItem: vi.fn(), updateItem: vi.fn() },
}));
vi.mock('@/src/lib/repositories/orgSwitches', async (orig) => ({ ...(await orig<typeof import('@/src/lib/repositories/orgSwitches')>()), orgSwitchRepository: { read: () => h.enabled(), write: vi.fn() } }));
vi.mock('@/src/lib/repositories', () => ({
  repositories: {
    documentExpiry: { getPerson: vi.fn().mockResolvedValue({ id: 'p1', name: 'Test Person', code: 'P-0001' }), listTypes: h.types, create: h.createDocument },
    people: {
      list: h.people,
      // The register asks the server for one page (#3757).
      listPage: async ({ page, pageSize }: { page: number; pageSize: number }) => {
        const all = await h.people();
        return { rows: all.slice((page - 1) * pageSize, page * pageSize), total: all.length };
      },
    },
  },
}));
vi.mock('@/src/auth/usePermission', () => ({
  usePermission: () => (_action: string, _entity: string, ctx?: { record?: { medical?: boolean } }) => h.canEdit && (h.mayAddMedical || ctx?.record?.medical !== true),
  CanWrite: ({ children }: { children: React.ReactNode }) => (h.canEdit ? <>{children}</> : null),
}));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Admin', effectiveRole: 'Admin' }) }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { org_id: 'o' } }) }));

import PersonClearance from './PersonClearance';
import Clearance, { ChecklistItemsButton } from './Clearance';

const row = (o: Record<string, unknown>) => ({ item_id: 'i1', name: 'Item A', is_required: true, sort_order: 1, done_on: null, expires_on: null, note: null, state: 'missing', expected_on: null, reference: null, file_path: null, ...o });
const renderAt = (ui: React.ReactNode, path = '/administration/clearance/p1') => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <ToastProvider><MemoryRouter initialEntries={[path]}><Routes><Route path="/administration/clearance/:personId" element={ui} /><Route path="*" element={ui} /></Routes></MemoryRouter></ToastProvider>
  </QueryClientProvider>,
);

beforeEach(() => {
  vi.clearAllMocks(); h.canEdit = true; h.mayAddMedical = true;
  h.types.mockResolvedValue([{ id: 't2', name: 'Medical check', applies_to: 'person', is_medical: true }]);
  h.createDocument.mockResolvedValue({});
  h.enabled.mockResolvedValue(true);
  h.summary.mockResolvedValue([{ person_id: 'p1', required_count: 1, satisfied_count: 0, cleared: false }]);
  h.items.mockResolvedValue([]);
  h.due.mockResolvedValue([]);
  h.people.mockResolvedValue([]);
});

describe('AC-CLR-009 the person checklist', () => {
  it('explains the read-only checklist once inside the checklist items panel', async () => {
    h.canEdit = false;
    renderAt(<ChecklistItemsButton />, '/administration/clearance');
    await userEvent.click(await screen.findByRole('button', { name: /Checklist items/ }));
    const note = within(await screen.findByRole('dialog', { name: 'Checklist items' })).getByText('Only an Admin can change this.');
    expect(note).toHaveAttribute('data-slot', 'settings-readonly-notice');
  });
  it('pages the clearance register in groups of 50 and keeps the page in the address', async () => {
    h.people.mockResolvedValue(Array.from({ length: 55 }, (_, i) => ({ id: `p${i + 1}`, name: `Person ${i + 1}`, code: `P${i + 1}` })));
    renderAt(<Clearance />, '/administration/clearance');
    expect(await screen.findByText('Person 1')).toBeInTheDocument();
    expect(screen.queryByText('Person 51')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(await screen.findByText('Person 51')).toBeInTheDocument();
    expect(screen.queryByText('Person 1')).not.toBeInTheDocument();
    expect(screen.getByText(/Showing 51 to 55 of 55/)).toBeInTheDocument();
  });
  it('lists items with their state and the not-cleared badge', async () => {
    h.checklist.mockResolvedValue([row({}), row({ item_id: 'i2', name: 'Item B', state: 'done', done_on: '2026-11-01' })]);
    renderAt(<PersonClearance />);
    expect(await screen.findByText('Item A')).toBeInTheDocument();
    expect(screen.getByText('Not done')).toBeInTheDocument();
    expect(screen.getByText('Done')).toBeInTheDocument();
    expect(screen.getByText('Not cleared')).toBeInTheDocument();
  });
  it('#3279 reads as a record with its parent in the top bar and no tab bar for one section', async () => {
    h.checklist.mockResolvedValue([row({})]);
    renderAt(<PersonClearance />);
    await screen.findByText('Item A');
    expect(screen.queryByRole('navigation', { name: 'Record trail' })).not.toBeInTheDocument();
    // Rule 10: tabs only where a record has two or more things people work in.
    expect(screen.queryByRole('tablist')).toBeNull();
  });

  it('F6: the original Back control is retained but hidden when the top bar owns the parent', async () => {
    h.checklist.mockResolvedValue([row({})]);
    renderAt(<PersonClearance />);
    await screen.findByText('Item A');
    expect(screen.getByTestId('clearance-back').querySelector('button')!.parentElement).toHaveClass('hidden', 'max-[1100px]:flex');
  });

  it('shows the Cleared badge when the database says cleared', async () => {
    h.checklist.mockResolvedValue([row({ state: 'done', done_on: '2026-11-01' })]);
    h.summary.mockResolvedValue([{ person_id: 'p1', required_count: 1, satisfied_count: 1, cleared: true }]);
    renderAt(<PersonClearance />);
    expect(await screen.findByText('Cleared')).toBeInTheDocument();
  });
  it('records a done date through the repository', async () => {
    h.checklist.mockResolvedValue([row({})]);
    h.saveState.mockResolvedValue(undefined);
    renderAt(<PersonClearance />);
    await userEvent.click(await screen.findByRole('button', { name: 'Record Item A' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/Date done/), '2026-11-02');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(h.saveState).toHaveBeenCalledWith('p1', 'i1', expect.objectContaining({ expires_on: null })));
  });
  it('fix/walk-people item 8: a linked item points at the person\'s document instead of asking for the date again', async () => {
    h.checklist.mockResolvedValue([
      row({ item_id: 'i1', name: 'Licence valid', document_type_id: 't1', document_type_name: 'Licence', expires_on: '2027-03-01', state: 'done' }),
      row({ item_id: 'i2', name: 'Medical check', document_type_id: 't2', document_type_name: 'Medical check', state: 'missing' }),
    ]);
    renderAt(<PersonClearance />);
    expect(await screen.findByText('From the Licence document')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open the document Licence' })).toHaveAttribute('href', '/people/p1');
    expect(screen.getByText('No Medical check document yet.')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Add the document Medical check' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Record|^Edit/ })).toBeNull();
  });
  it('fix/walk-people item 8: the date done starts as today, and Remove lives inside the edit dialog, not beside Edit', async () => {
    h.checklist.mockResolvedValue([row({ done_on: '2026-11-01', state: 'done' })]);
    renderAt(<PersonClearance />);
    expect(screen.queryByRole('button', { name: /^Remove/ })).toBeNull();
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Item A' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('button', { name: 'Remove' })).toBeInTheDocument();
  });
  it('fix/walk-people item 8: recording an item with no date yet starts the date done on today', async () => {
    h.checklist.mockResolvedValue([row({})]);
    renderAt(<PersonClearance />);
    await userEvent.click(await screen.findByRole('button', { name: 'Record Item A' }));
    const dialog = await screen.findByRole('dialog');
    expect((within(dialog).getByLabelText(/Date done/) as HTMLInputElement).value).not.toBe('');
  });
  it('hides the edit controls from a read-only role', async () => {
    h.canEdit = false;
    h.checklist.mockResolvedValue([row({})]);
    renderAt(<PersonClearance />);
    await screen.findByText('Item A');
    expect(screen.queryByRole('button', { name: 'Record Item A' })).toBeNull();
  });
  it('shows generic empty guidance when no items exist', async () => {
    h.checklist.mockResolvedValue([]);
    renderAt(<PersonClearance />);
    expect(await screen.findByText('No checklist items yet')).toBeInTheDocument();
  });
  it('AC-CLR-013 shows a not-enabled state while the setting is off', async () => {
    h.enabled.mockResolvedValue(false);
    renderAt(<PersonClearance />);
    expect(await screen.findByText('The clearance checklist is not turned on')).toBeInTheDocument();
    expect(h.checklist).not.toHaveBeenCalled();
  });

  it('AC-CTD-010 marks an overdue item with the word and its due day, and shows the due day of an item still in time', async () => {
    h.checklist.mockResolvedValue([row({ item_id: 'i1', name: 'Item A' }), row({ item_id: 'i2', name: 'Item B' })]);
    h.due.mockResolvedValue([
      { personId: 'p1', itemId: 'i1', dueOn: '2026-11-01', overdue: true },
      { personId: 'p1', itemId: 'i2', dueOn: '2026-11-30', overdue: false },
      { personId: 'p9', itemId: 'i1', dueOn: '2026-01-01', overdue: true },
    ]);
    renderAt(<PersonClearance />);
    expect(await screen.findByTestId('clearance-overdue-i1')).toHaveTextContent('Overdue · due 1 Nov 2026');
    expect(screen.getByTestId('clearance-due-i2')).toHaveTextContent('Due 30 Nov 2026');
    // Another person's overdue row never marks this checklist.
    expect(screen.queryByTestId('clearance-overdue-i2')).toBeNull();
  });

  it('AC-CTD-010 a checklist with no targets reads exactly as before', async () => {
    h.checklist.mockResolvedValue([row({})]);
    renderAt(<PersonClearance />);
    expect(await screen.findByText('Item A')).toBeInTheDocument();
    expect(screen.queryByTestId('clearance-due-i1')).toBeNull();
    expect(screen.queryByTestId('clearance-overdue-i1')).toBeNull();
  });

  it('AC-CTD-010 a failed due read is an error state, never a silent zero', async () => {
    h.checklist.mockResolvedValue([row({})]);
    h.due.mockRejectedValue(new Error('permission denied'));
    renderAt(<PersonClearance />);
    expect(await screen.findByText(/checklist could not be loaded/i)).toBeInTheDocument();
  });
});

describe('#3159 several items in one action', () => {
  it('AC-CLR-020 the HR Officer ticks three open items and records them with ONE dialog and one save', async () => {
    h.checklist.mockResolvedValue([row({ item_id: 'i1', name: 'Item A' }), row({ item_id: 'i2', name: 'Item B' }), row({ item_id: 'i3', name: 'Item C' })]);
    h.saveStates.mockResolvedValue(undefined);
    renderAt(<PersonClearance />);
    await userEvent.click(await screen.findByRole('checkbox', { name: 'Select Item A' }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select Item C' }));
    await userEvent.click(screen.getByRole('button', { name: 'Record 2 selected' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Record 2 items')).toBeInTheDocument();
    await userEvent.clear(within(dialog).getByLabelText(/Date done/));
    await userEvent.type(within(dialog).getByLabelText(/Date done/), '2026-11-02');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(h.saveStates).toHaveBeenCalledWith('p1', ['i1', 'i3'], { done_on: '2026-11-02', expires_on: null, note: null, expected_on: null }));
    expect(h.saveState).not.toHaveBeenCalled();
  });
  it('AC-CLR-020 selects every open item at once, and leaves a done item and a document-tied item out', async () => {
    h.checklist.mockResolvedValue([
      row({ item_id: 'i1', name: 'Item A' }),
      row({ item_id: 'i2', name: 'Item B', state: 'waiting', note: 'Booked' }),
      row({ item_id: 'i3', name: 'Item C', state: 'done', done_on: '2026-11-01' }),
      row({ item_id: 'i4', name: 'Item D', document_type_id: 't1', document_type_name: 'Licence' }),
    ]);
    renderAt(<PersonClearance />);
    await userEvent.click(await screen.findByRole('checkbox', { name: 'Select all open items' }));
    expect(screen.getByRole('button', { name: 'Record 2 selected' })).toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: 'Select Item C' })).toBeNull();
    expect(screen.queryByRole('checkbox', { name: 'Select Item D' })).toBeNull();
  });
  it('#3870 recording waiting items as done together clears their expected dates, and the done rows no longer show one', async () => {
    let rows = [
      row({ item_id: 'i1', name: 'Item A', state: 'waiting', expected_on: '2026-12-10' }),
      row({ item_id: 'i2', name: 'Item B', state: 'waiting', expected_on: '2026-12-12' }),
    ];
    h.checklist.mockImplementation(async () => rows);
    // Like the database update, only the fields that are sent change; the rest keep their old value.
    h.saveStates.mockImplementation(async (_person: string, ids: string[], input: Record<string, unknown>) => {
      rows = rows.map((r) => (ids.includes(r.item_id) ? { ...r, ...input, state: 'done' } : r));
    });
    renderAt(<PersonClearance />);
    expect(await screen.findByText('Expected 10 Dec 2026')).toBeInTheDocument();
    expect(screen.getByText('Expected 12 Dec 2026')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select all open items' }));
    await userEvent.click(screen.getByRole('button', { name: 'Record 2 selected' }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Save' }));
    expect(await screen.findAllByText('Done')).toHaveLength(2);
    expect(screen.queryByText(/^Expected /)).toBeNull();
    expect(h.saveStates).toHaveBeenCalledWith('p1', ['i1', 'i2'], expect.objectContaining({ expected_on: null }));
  });
  it('AC-CLR-020 a read-only role sees no checkboxes', async () => {
    h.canEdit = false;
    h.checklist.mockResolvedValue([row({})]);
    renderAt(<PersonClearance />);
    await screen.findByText('Item A');
    expect(screen.queryByRole('checkbox')).toBeNull();
  });
});

describe('#3856 the medical date is entered once, on the checklist', () => {
  const medical = (o: Record<string, unknown> = {}) => row({ item_id: 'i2', name: 'Medical check', document_type_id: 't2', document_type_name: 'Medical check', ...o });

  it('adds the medical document in place, and the row then shows its expiry and Done, never fit or unfit', async () => {
    let saved = false;
    h.checklist.mockImplementation(async () => [saved ? medical({ state: 'done', done_on: '2026-03-15', expires_on: '2027-03-14' }) : medical()]);
    h.createDocument.mockImplementation(async () => { saved = true; return {}; });
    renderAt(<PersonClearance />);
    await userEvent.click(await screen.findByRole('button', { name: 'Add the document Medical check' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add document' });
    expect(within(dialog).getByText('Test Person')).toBeInTheDocument();
    expect(within(dialog).getByLabelText(/Document type/)).toHaveValue('Medical check');
    expect(within(dialog).getByLabelText(/Document type/)).toHaveAttribute('readonly');
    await userEvent.selectOptions(within(dialog).getByLabelText(/Medical status/), 'fit');
    await userEvent.type(within(dialog).getByRole('textbox', { name: /Expiry date/ }), '2027-03-14');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save document' }));
    await waitFor(() => expect(h.createDocument).toHaveBeenCalledWith(expect.objectContaining({ subject_kind: 'person', subject_id: 'p1', type_id: 't2', medical_status: 'fit', expires_on: '2027-03-14' })));
    expect(await screen.findByText('Done')).toBeInTheDocument();
    expect(screen.getByText(/Expires 14 Mar 2027/)).toBeInTheDocument();
    expect(screen.queryByText(/fit/i)).toBeNull();
    expect(h.saveState).not.toHaveBeenCalled();
  });

  it('a role without the medical right keeps the row as Not done and the link to the person, with no dialog button', async () => {
    h.mayAddMedical = false;
    h.checklist.mockResolvedValue([medical()]);
    renderAt(<PersonClearance />);
    expect(await screen.findByRole('link', { name: 'Add the document Medical check' })).toHaveAttribute('href', '/people/p1');
    expect(screen.getByText('Not done')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Add the document/ })).toBeNull();
  });

  it('asks for no document types when no item takes its dates from a document', async () => {
    h.checklist.mockResolvedValue([row({})]);
    renderAt(<PersonClearance />);
    await screen.findByText('Item A');
    expect(h.types).not.toHaveBeenCalled();
  });
});

describe('#3856 the select all box and the phone bar', () => {
  const two = () => h.checklist.mockResolvedValue([row({ item_id: 'i1', name: 'Item A' }), row({ item_id: 'i2', name: 'Item B' })]);
  it('shows its words beside the box', async () => {
    two();
    renderAt(<PersonClearance />);
    expect(await screen.findByText('Select all open items')).toBeVisible();
  });
  it('on a phone the selection bar stays at the foot with the count, and the header says how many are done', async () => {
    const wide = window.matchMedia;
    window.matchMedia = ((query: string) => ({ matches: false, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: vi.fn(), onchange: null })) as never;
    try {
      two();
      renderAt(<PersonClearance />);
      await userEvent.click(await screen.findByRole('checkbox', { name: 'Select all open items' }));
      const record = screen.getByRole('button', { name: 'Record 2 selected' });
      const bar = record.closest('[data-mobile-action-bar]') as HTMLElement;
      expect(within(bar).getByText('2 selected')).toBeInTheDocument();
      expect(screen.getByText('0 of 2 done')).toBeInTheDocument();
    } finally { window.matchMedia = wide; }
  });
});

describe('#3120 waiting state and the client reference', () => {
  it('AC-CLR-021 an item can be saved as waiting with an expected date and the client reference, no done date', async () => {
    h.checklist.mockResolvedValue([row({})]);
    h.saveState.mockResolvedValue(undefined);
    renderAt(<PersonClearance />);
    await userEvent.click(await screen.findByRole('button', { name: 'Record Item A' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.selectOptions(within(dialog).getByLabelText('Status'), 'waiting');
    expect(within(dialog).queryByLabelText(/Date done/)).toBeNull();
    await userEvent.type(within(dialog).getByLabelText(/Expected on/), '2026-12-10');
    await userEvent.type(within(dialog).getByLabelText(/client reference/i), 'CLIENT-REF-7');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(h.saveState).toHaveBeenCalledWith('p1', 'i1', expect.objectContaining({ done_on: null, expires_on: null, expected_on: '2026-12-10', reference: 'CLIENT-REF-7' })));
  });
  it('AC-CLR-021 a waiting item with neither an expected date nor a reason is refused on the form', async () => {
    h.checklist.mockResolvedValue([row({})]);
    renderAt(<PersonClearance />);
    await userEvent.click(await screen.findByRole('button', { name: 'Record Item A' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.selectOptions(within(dialog).getByLabelText('Status'), 'waiting');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByText('Give an expected date or a reason')).toBeInTheDocument();
    expect(h.saveState).not.toHaveBeenCalled();
  });
  it('AC-CLR-021 a waiting item reads Waiting with its expected date and reference, and does not clear the person', async () => {
    h.checklist.mockResolvedValue([row({ state: 'waiting', expected_on: '2026-12-10', reference: 'CLIENT-REF-7', note: 'Next intake' })]);
    renderAt(<PersonClearance />);
    expect(await screen.findByText('Waiting', { exact: true })).toBeInTheDocument();
    expect(screen.getByText('Expected 10 Dec 2026')).toBeInTheDocument();
    expect(screen.getByText('Reference CLIENT-REF-7')).toBeInTheDocument();
    expect(screen.getByText('Next intake')).toBeInTheDocument();
    expect(screen.getByText('Not cleared')).toBeInTheDocument();
  });
  it('AC-CLR-021 an existing waiting item opens as Waiting and can be recorded as done', async () => {
    h.checklist.mockResolvedValue([row({ state: 'waiting', expected_on: '2026-12-10', note: 'Next intake' })]);
    h.saveState.mockResolvedValue(undefined);
    renderAt(<PersonClearance />);
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Item A' }));
    const dialog = await screen.findByRole('dialog');
    expect((within(dialog).getByLabelText('Status') as HTMLSelectElement).value).toBe('waiting');
    await userEvent.selectOptions(within(dialog).getByLabelText('Status'), 'done');
    await userEvent.clear(within(dialog).getByLabelText(/Date done/));
    await userEvent.type(within(dialog).getByLabelText(/Date done/), '2026-12-11');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(h.saveState).toHaveBeenCalledWith('p1', 'i1', expect.objectContaining({ done_on: '2026-12-11', expected_on: null })));
  });
});

describe('#3119 a file on the item', () => {
  it('AC-CLR-022 the proof file is uploaded for the person and its path saved on the item', async () => {
    h.checklist.mockResolvedValue([row({})]);
    h.uploadFile.mockResolvedValue('o/clearance/p1/u/cert.pdf');
    h.saveState.mockResolvedValue(undefined);
    renderAt(<PersonClearance />);
    await userEvent.click(await screen.findByRole('button', { name: 'Record Item A' }));
    const dialog = await screen.findByRole('dialog');
    const file = new File(['%PDF'], 'cert.pdf', { type: 'application/pdf' });
    await userEvent.upload(within(dialog).getByLabelText('Proof file'), file);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(h.saveState).toHaveBeenCalledWith('p1', 'i1', expect.objectContaining({ file_path: 'o/clearance/p1/u/cert.pdf' })));
    expect(h.uploadFile).toHaveBeenCalledWith('p1', file);
  });
  it('AC-CLR-022 a saved file is readable from the item', async () => {
    h.checklist.mockResolvedValue([row({ state: 'done', done_on: '2026-11-01', file_path: 'o/clearance/p1/u/cert.pdf' })]);
    h.fileUrl.mockResolvedValue('https://files.example/cert.pdf');
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    renderAt(<PersonClearance />);
    await userEvent.click(await screen.findByRole('button', { name: 'Open file Item A' }));
    await waitFor(() => expect(open).toHaveBeenCalledWith('https://files.example/cert.pdf', '_blank', 'noopener'));
    expect(h.fileUrl).toHaveBeenCalledWith('o/clearance/p1/u/cert.pdf');
    open.mockRestore();
  });
  it('AC-CLR-022 the file stays on the item when it is edited without choosing another', async () => {
    h.checklist.mockResolvedValue([row({ state: 'done', done_on: '2026-11-01', file_path: 'o/clearance/p1/u/cert.pdf' })]);
    h.saveState.mockResolvedValue(undefined);
    renderAt(<PersonClearance />);
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Item A' }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(h.saveState).toHaveBeenCalled());
    expect(h.saveState.mock.calls[0][2]).toEqual(expect.objectContaining({ file_path: 'o/clearance/p1/u/cert.pdf' }));
    expect(h.uploadFile).not.toHaveBeenCalled();
  });
});

describe('AC-CLR-009 the Clearance section', () => {
  it('shows the not-enabled state while the setting is off', async () => {
    h.enabled.mockResolvedValue(false);
    renderAt(<Clearance />, '/administration/clearance');
    expect(await screen.findByText('The clearance checklist is not turned on')).toBeInTheDocument();
  });
  it('shows the generic empty guidance, with no item names, when enabled and no items exist', async () => {
    renderAt(<ChecklistItemsButton />, '/administration/clearance');
    await userEvent.click(await screen.findByRole('button', { name: /Checklist items/ }));
    expect(await screen.findByText('No checklist items yet')).toBeInTheDocument();
  });

  it('AC-CTD-010 shows how many items are overdue for each person on the people list', async () => {
    h.people.mockResolvedValue([{ id: 'p1', name: 'Test Person', code: 'P-0001' }, { id: 'p2', name: 'Other Person', code: 'P-0002' }]);
    h.summary.mockResolvedValue([
      { person_id: 'p1', required_count: 2, satisfied_count: 0, cleared: false },
      { person_id: 'p2', required_count: 2, satisfied_count: 0, cleared: false },
    ]);
    h.due.mockResolvedValue([
      { personId: 'p1', itemId: 'i1', dueOn: '2026-11-01', overdue: true },
      { personId: 'p1', itemId: 'i2', dueOn: '2026-11-02', overdue: true },
      { personId: 'p2', itemId: 'i1', dueOn: '2026-12-02', overdue: false },
    ]);
    renderAt(<Clearance />, '/administration/clearance');
    expect(await screen.findByTestId('clearance-person-overdue-p1')).toHaveTextContent('Overdue: 2');
    // A person with nothing past its day shows no marker, not a zero.
    expect(screen.queryByTestId('clearance-person-overdue-p2')).toBeNull();
  });

  it('AC-CTD-010 a failed overdue read shows the error state rather than an all-clear', async () => {
    h.people.mockResolvedValue([{ id: 'p1', name: 'Test Person', code: 'P-0001' }]);
    h.due.mockRejectedValue(new Error('permission denied'));
    renderAt(<Clearance />, '/administration/clearance');
    expect(await screen.findByText(/people could not be loaded/i)).toBeInTheDocument();
  });
});

it.each(['pending', 'failed'])('does not assert not-cleared while the summary is %s', async (state) => {
  h.checklist.mockResolvedValue([row({})]);
  h.summary.mockImplementation(() => state === 'pending' ? new Promise(() => {}) : Promise.reject(new Error('offline')));
  renderAt(<PersonClearance />);
  await screen.findByText('Test Person');
  expect(screen.queryByText('Not cleared')).not.toBeInTheDocument();
});
