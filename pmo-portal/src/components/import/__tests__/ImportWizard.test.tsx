import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { fireEvent, render as testingRender, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { Link, MemoryRouter, useLocation } from 'react-router';
import { setOrgTerms } from '@/src/lib/i18n/orgTerms';
import { ImportWizard } from '../ImportWizard';
import type { ImportDescriptor } from '@/src/lib/import';

// Drive the steps without exceljs: mock the parse boundary; everything else is real.
vi.mock('@/src/lib/import', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/src/lib/import')>();
  return { ...actual, parseWorkbook: vi.fn() };
});
import { parseWorkbook } from '@/src/lib/import';

interface Co {
  name: string;
  type: string;
}
const create = vi.fn().mockResolvedValue({ id: '1' });
const descriptor: ImportDescriptor<Co> = {
  entity: 'Companies',
  fields: [
    { key: 'name', label: 'Company name', required: true, validate: (r) => (r.trim() ? (r.startsWith('Unmatched') ? 'Project was not found.' : null) : 'Company name is required.') },
    { key: 'type', label: 'Type', required: true, validate: (r) => (['Client', 'Vendor'].includes(r.trim()) ? null : 'Type must be Client or Vendor.') },
  ],
  toInput: (c) => ({ name: c.name.trim(), type: c.type.trim() }),
  create,
};

const file = () => new File(['x'], 'companies.xlsx');

const RouteProbe = () => {
  const location = useLocation();
  return <output data-testid="route-path">{location.pathname}</output>;
};

function render(ui: React.ReactElement) {
  return testingRender(
    <MemoryRouter initialEntries={['/imports']}>
      <RouteProbe />
      <Link to="/next">Next page</Link>
      {ui}
    </MemoryRouter>,
  );
}

/** A file that is exactly the template opens the preview at once (nothing to match); any other file shows the matching first. */
async function continueToPreview() {
  await waitFor(() => expect(screen.queryByRole('button', { name: /^next$/i }) ?? screen.queryByTestId('import-summary')).toBeTruthy());
  const next = screen.queryByRole('button', { name: /^next$/i });
  if (next) { await waitFor(() => expect(next).toBeEnabled()); await userEvent.click(next); }
}

describe('ImportWizard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (parseWorkbook as ReturnType<typeof vi.fn>).mockResolvedValue({
      headers: ['Company name', 'Type'],
      rows: [
        ['Acme', 'Client'], // valid
        ['Unmatched project with a deliberately long name that exceeds the cell clamp', 'Partner'], // invalid: unmatched name + bad enum
      ],
    });
  });

  afterEach(() => setOrgTerms({}));
  it('renames a flagged app entity in the wizard title', () => {
    setOrgTerms({ en: { project: { singular: 'job', plural: 'jobs' } } });
    const custom = { ...descriptor, entity: 'Projects', entityIsAppCopy: true } as unknown as ImportDescriptor<Co>;
    render(<ImportWizard descriptor={custom} onClose={vi.fn()} />);
    expect(screen.getByText('Import jobs')).toBeInTheDocument();
  });
  it('uses singular terminology for the one-row import action', async () => {
    setOrgTerms({ en: { project: { singular: 'job', plural: 'jobs' } } });
    (parseWorkbook as ReturnType<typeof vi.fn>).mockResolvedValue({ headers: ['Company name', 'Type'], rows: [['Project Phoenix', 'Client']] });
    const custom = { ...descriptor, entity: 'Projects', entityDisplayOne: 'project', entityIsAppCopy: true } as unknown as ImportDescriptor<Co>;
    const user = userEvent.setup();
    render(<ImportWizard descriptor={custom} onClose={vi.fn()} />);
    await user.upload(screen.getByLabelText(/choose an \.xlsx file/i), file());
    await continueToPreview();
    expect(await screen.findByRole('button', { name: /import 1 job/i })).toBeEnabled();
  });

  it('renames app field labels without changing imported column headers or cell values', async () => {
    setOrgTerms({ en: { project: { singular: 'job', plural: 'jobs' } } });
    (parseWorkbook as ReturnType<typeof vi.fn>).mockResolvedValue({ headers: ['Project', 'Type', 'Notes'], rows: [['Project Phoenix', 'Client', 'x']] });
    const custom = { ...descriptor, fields: [{ key: 'name', label: 'Project', labelIsAppCopy: true, required: true, validate: () => null }, descriptor.fields[1]] } as unknown as ImportDescriptor<Co>;
    const user = userEvent.setup();
    render(<ImportWizard descriptor={custom} onClose={vi.fn()} />);
    await user.upload(screen.getByLabelText(/choose an \.xlsx file/i), file());
    expect(await screen.findByText('Job')).toBeInTheDocument();
    expect(screen.getAllByRole('option', { name: 'Project' })).toHaveLength(2);
    await user.click(screen.getByRole('button', { name: /^next$/i }));
    expect(await screen.findByText('Project Phoenix')).toBeInTheDocument();
  });

  // Decision (ADR-0027): the wizard is a dedicated portal dialog (role="dialog" aria-modal)
  // with its own focus-trap + per-step footer — NOT EntityFormModal, whose single-<form>-submit
  // contract fights a multi-step footer. This test pins that contract.
  it('CMP-009: acquires background inert on the app shell while open and releases on close', () => {
    const shell = document.createElement('div');
    shell.setAttribute('data-app-shell', 'root');
    document.body.appendChild(shell);
    try {
      const { unmount } = render(<ImportWizard descriptor={descriptor} onClose={vi.fn()} />);
      expect(shell).toHaveAttribute('inert');
      unmount();
      expect(shell).not.toHaveAttribute('inert');
    } finally {
      shell.remove();
    }
  });

  it('AC-IMP-009: wizard renders the upload step with an xlsx file input and a "≤ 500 rows" hint, focus-trapped', () => {
    render(<ImportWizard descriptor={descriptor} onClose={vi.fn()} />);
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    const [header, body, footer] = Array.from(dialog.children) as HTMLElement[];
    for (const region of [header, body, footer]) {
      expect(region.className.split(/\s+/)).toContain('px-[var(--space-content-inset)]');
    }
    expect(header.className.split(/\s+/)).toContain('gap-2');
    expect(footer.className.split(/\s+/)).toContain('py-3');
    // xlsx file input
    const input = screen.getByLabelText(/choose an \.xlsx file/i) as HTMLInputElement;
    expect(input.type).toBe('file');
    expect(input.accept).toContain('.xlsx');
    // the row-cap hint
    expect(within(dialog).getAllByText(/500 rows/i).length).toBeGreaterThan(0);
  });

  it('the upload step is titled from the DESCRIPTOR, not a constant — every importer said "Import companies"', () => {
    render(<ImportWizard descriptor={descriptor} onClose={vi.fn()} />);
    expect(within(screen.getByRole('dialog')).getByText('Import companies')).toBeInTheDocument();
    // The same wizard, a different descriptor: the heading must follow it. Clicking "Import
    // budgets" and being met with "Import companies" is what this pins against.
    const budgets: ImportDescriptor<Co> = { ...descriptor, entity: 'Budget lines' };
    render(<ImportWizard descriptor={budgets} onClose={vi.fn()} />);
    expect(screen.getAllByText('Import budget lines').length).toBeGreaterThan(0);
  });

  it('AC-IMP-004c: the preview shows "1 valid, 1 invalid, 2 total" and a per-row error chip, and renders no confirm-write side effect (descriptor.create not called on reaching preview)', async () => {
    const user = userEvent.setup();
    render(<ImportWizard descriptor={descriptor} onClose={vi.fn()} />);

    await user.upload(screen.getByLabelText(/choose an \.xlsx file/i), file());
    // mapping step auto-mapped → Next
    await continueToPreview();

    // The preview uses the shared responsive table while preserving the dry-run goal.
    expect(await screen.findByTestId('dt-table-branch')).toBeInTheDocument();
    expect(screen.getByRole('table')).toBeInTheDocument();
    // preview summary
    const summary = await screen.findByTestId('import-summary');
    expect(summary).toHaveTextContent('1 valid');
    expect(summary).toHaveTextContent('1 invalid');
    expect(summary).toHaveTextContent('2 total');
    // a per-row error chip is shown (the invalid row's "Skipped" + a field error)
    expect(screen.getAllByText(/skipped/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/project was not found/i)).toBeInTheDocument();
    const nameValue = screen.getByText('Unmatched project with a deliberately long name that exceeds the cell clamp');
    expect(nameValue.closest('[title]')).toHaveAttribute('title', 'Unmatched project with a deliberately long name that exceeds the cell clamp');
    expect(nameValue.closest('[title]')).not.toContainElement(screen.getByText('Project was not found.'));
    // NO write occurred reaching preview (dry-run).
    expect(create).not.toHaveBeenCalled();
  });

  it('AC-RC-8 allows downloading rejected rows when the entire sheet is invalid', async () => {
    (parseWorkbook as ReturnType<typeof vi.fn>).mockResolvedValue({
      headers: ['Company name', 'Type'], rows: [['', 'Partner']],
    });
    const user = userEvent.setup();
    render(<ImportWizard descriptor={descriptor} onClose={vi.fn()} />);
    await user.upload(screen.getByLabelText(/choose an \.xlsx file/i), file());
    await continueToPreview();
    expect(await screen.findByRole('button', { name: /download rows not imported/i })).toBeEnabled();
    expect(create).not.toHaveBeenCalled();
  });

  it('a wide descriptor previews every column with each row error in plain words under its Status, and imports only the valid row', async () => {
    const user = userEvent.setup();
    const wide: ImportDescriptor<Co> = {
      ...descriptor,
      wide: true,
      fields: descriptor.fields.map((f, i) => ({ ...f, previewSize: i === 0 ? 240 : 120 })),
    };
    render(<ImportWizard descriptor={wide} onClose={vi.fn()} />);
    await user.upload(screen.getByLabelText(/choose an \.xlsx file/i), file());
    await continueToPreview();
    const table = await screen.findByRole('table');
    for (const name of ['Row', 'Company name', 'Type', 'Status']) {
      expect(within(table).getByRole('columnheader', { name })).toBeInTheDocument();
    }
    // the row's error sits in its Status cell, not under the cell it names
    const bad = within(table).getByText('Project was not found.');
    expect(bad.closest('td')).toContainElement(within(table).getAllByText(/skipped/i)[0]);
    // a long value truncates on one line, the full text stays in title
    const long = 'Unmatched project with a deliberately long name that exceeds the cell clamp';
    expect(within(table).getByText(long)).toHaveAttribute('title', long);
    await user.click(screen.getByRole('button', { name: /^import 1 /i }));
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
  });

  it('CMP-007: edited mappings stay in the wizard after close and route-leave confirmations', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    // An extra column means the file is not exactly the template, so the matching step is shown.
    (parseWorkbook as ReturnType<typeof vi.fn>).mockResolvedValue({ headers: ['Company name', 'Type', 'Notes'], rows: [['Acme', 'Client', 'x']] });
    render(<ImportWizard descriptor={descriptor} onClose={onClose} />);
    await user.upload(screen.getByLabelText(/choose an \.xlsx file/i), file());
    await waitFor(() => expect(screen.getByRole('button', { name: /^next$/i })).toBeEnabled());

    const companyColumn = screen.getByLabelText(/Company name/);
    await user.selectOptions(companyColumn, '1');
    const unload = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(true);

    await user.click(screen.getByRole('button', { name: /^close$/i }));
    const closePrompt = await screen.findByRole('alertdialog', { name: 'Discard your changes?' });
    await user.click(within(closePrompt).getByRole('button', { name: 'Keep editing' }));
    expect(screen.getByLabelText(/Company name/)).toHaveValue('1');
    expect(onClose).not.toHaveBeenCalled();

    // The modal makes its route background inert; dispatch the shell's route action
    // directly to exercise the router blocker as a browser back/navigation would.
    fireEvent.click(screen.getByText('Next page'));
    const leavePrompt = await screen.findByRole('alertdialog', { name: 'Discard your changes?' });
    await user.click(within(leavePrompt).getByRole('button', { name: 'Keep editing' }));
    expect(screen.getByTestId('route-path')).toHaveTextContent('/imports');
    expect(screen.getByLabelText(/Company name/)).toHaveValue('1');
  });

  it('AC-IMP-005: confirming the import creates only the valid row, then shows the result and Close refetches', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<ImportWizard descriptor={descriptor} onClose={onClose} />);

    await user.upload(screen.getByLabelText(/choose an \.xlsx file/i), file());
    await continueToPreview();

    // one explicit write action
    await user.click(await screen.findByRole('button', { name: /import 1 companies/i }));

    const result = await screen.findByTestId('import-result-summary');
    expect(result).toHaveTextContent('1 created');
    expect(create).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledWith({ name: 'Acme', type: 'Client' });

    await user.click(screen.getByRole('button', { name: /^done$/i }));
    // closed WITH didImport=true (created>0) → parent refetches
    expect(onClose).toHaveBeenCalledWith(true);
  });

  it('a parse rejection keeps the wizard on the upload step and shows the error', async () => {
    const user = userEvent.setup();
    const { ImportParseError } = await vi.importActual<typeof import('@/src/lib/import')>(
      '@/src/lib/import',
    );
    (parseWorkbook as ReturnType<typeof vi.fn>).mockRejectedValueOnce(
      new ImportParseError('too_many_rows', 'Too many rows: 501.'),
    );
    render(<ImportWizard descriptor={descriptor} onClose={vi.fn()} />);

    await user.upload(screen.getByLabelText(/choose an \.xlsx file/i), file());
    expect(await screen.findByRole('alert')).toHaveTextContent(/too many rows/i);
    // still on upload (no Next button means we never advanced)
    expect(screen.queryByRole('button', { name: /^next$/i })).not.toBeInTheDocument();
  });

  it('#3595: Back from a preview that skipped the matching returns to upload', async () => {
    const user = userEvent.setup();
    render(<ImportWizard descriptor={descriptor} onClose={vi.fn()} />);

    await user.upload(screen.getByLabelText(/choose an \.xlsx file/i), file());
    await screen.findByTestId('import-summary');
    await user.click(screen.getByRole('button', { name: /^back$/i }));
    expect(screen.getByLabelText(/choose an \.xlsx file/i)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /match columns/i })).not.toBeInTheDocument();
  });

  it('Back from preview returns to mapping; Back from mapping returns to upload', async () => {
    const user = userEvent.setup();
    // A column the template does not have: the matching step is shown.
    (parseWorkbook as ReturnType<typeof vi.fn>).mockResolvedValue({ headers: ['Company name', 'Type', 'Notes'], rows: [['Acme', 'Client', 'x']] });
    render(<ImportWizard descriptor={descriptor} onClose={vi.fn()} />);

    await user.upload(screen.getByLabelText(/choose an \.xlsx file/i), file());
    await continueToPreview();
    // on preview
    await screen.findByTestId('import-summary');
    await user.click(screen.getByRole('button', { name: /^back$/i }));
    // back on mapping (the step header reads "Match columns")
    expect(await screen.findByRole('heading', { name: /match columns/i })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^back$/i }));
    // back on upload
    expect(screen.getByLabelText(/choose an \.xlsx file/i)).toBeInTheDocument();
  });

  it('the result step lists each failed row with its reason when a create rejects', async () => {
    const user = userEvent.setup();
    create.mockRejectedValueOnce(Object.assign(new Error('dup'), { code: '23505' }));
    // both rows valid so both are attempted; the first rejects.
    (parseWorkbook as ReturnType<typeof vi.fn>).mockResolvedValue({
      headers: ['Company name', 'Type'],
      rows: [
        ['Dup Co', 'Client'],
        ['Fresh Co', 'Vendor'],
      ],
    });
    render(<ImportWizard descriptor={descriptor} onClose={vi.fn()} />);

    await user.upload(screen.getByLabelText(/choose an \.xlsx file/i), file());
    await continueToPreview();
    await user.click(await screen.findByRole('button', { name: /import 2 companies/i }));

    const summary = await screen.findByTestId('import-result-summary');
    expect(summary).toHaveTextContent('1 created');
    expect(summary).toHaveTextContent('1 failed');
    // the failed row is listed with its name + classified reason
    expect(screen.getByText(/Dup Co/)).toBeInTheDocument();
    expect(screen.getByText(/already exists/i)).toBeInTheDocument();
  });

  it('ESC closes the wizard (no import) on the upload step', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<ImportWizard descriptor={descriptor} onClose={onClose} />);
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledWith(false);
  });

  it('clicking the scrim closes the wizard (no import)', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<ImportWizard descriptor={descriptor} onClose={onClose} />);
    await user.click(screen.getByTestId('import-scrim'));
    expect(onClose).toHaveBeenCalledWith(false);
  });

  it('Tab from the last focusable wraps back to the first (focus trap)', async () => {
    const user = userEvent.setup();
    render(<ImportWizard descriptor={descriptor} onClose={vi.fn()} />);
    const dialog = screen.getByRole('dialog');
    // Base UI applies the popup's initial focus on the NEXT FRAME; let it land before
    // driving Tab, otherwise the pending initial focus races this test's own focus call.
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
    const focusables = within(dialog).getAllByRole('button');
    const last = focusables[focusables.length - 1];
    last.focus();
    expect(last).toHaveFocus();
    await user.tab();
    // wrapped: focus is no longer on `last` (moved back into the dialog start)
    expect(last).not.toHaveFocus();
  });

  it('while committing, Esc and the scrim cannot close the wizard (never abandon a write)', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    let release!: () => void;
    create.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = () => resolve({ id: '1' });
        }),
    );
    render(<ImportWizard descriptor={descriptor} onClose={onClose} />);

    await user.upload(screen.getByLabelText(/choose an \.xlsx file/i), file());
    await continueToPreview();
    await user.click(await screen.findByRole('button', { name: /import 1 companies/i }));
    // Mid-write: the wizard shows progress and must not be dismissible.
    expect(await screen.findByRole('heading', { name: /importing/i })).toBeInTheDocument();
    const counter = screen.getByText(/importing 0 \/ 1/i);
    expect(counter).toBeInTheDocument();
    // #2087: the row counter is not live; one region announces the start and then the result.
    expect(counter.closest('[role="status"], [aria-live]')).toBeNull();
    const announcer = screen.getByTestId('import-announcer');
    expect(announcer).toHaveAttribute('role', 'status');
    expect(announcer).toHaveTextContent('Importing…');

    await user.keyboard('{Escape}');
    await user.click(screen.getByTestId('import-scrim'));
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    // The write finishes; the wizard completes normally.
    release();
    expect(await screen.findByTestId('import-result-summary')).toHaveTextContent('1 created');
    expect(announcer).toHaveTextContent('Some lines were not imported');
  });
});

it.each(['complete', 'refusal', 'invalid'])('reports full import success once and never for partial results (%s)', async (outcome) => {
  const success = vi.fn();
  const user = userEvent.setup();
  vi.mocked(parseWorkbook).mockResolvedValue({
    headers: ['Company name', 'Type'],
    rows: [['First', 'Client'], ['Second', outcome === 'invalid' ? 'Bad' : 'Vendor']],
  });
  if (outcome === 'refusal') create.mockResolvedValueOnce({ id: 'first' }).mockRejectedValueOnce(new Error('refused'));
  render(<ImportWizard descriptor={descriptor} onClose={vi.fn()} onImportComplete={success} />);
  await user.upload(screen.getByLabelText(/choose an \.xlsx file/i), file());
  await continueToPreview();
  expect(success).not.toHaveBeenCalled();
  await user.click(await screen.findByRole('button', { name: /import [12] companies/i }));
  expect(await screen.findByTestId('import-result-summary')).toHaveTextContent(outcome === 'complete' ? '2 created' : '1 created');
  await user.click(screen.getByRole('button', { name: /^done$/i }));
  expect(success).toHaveBeenCalledTimes(outcome === 'complete' ? 1 : 0);
});
