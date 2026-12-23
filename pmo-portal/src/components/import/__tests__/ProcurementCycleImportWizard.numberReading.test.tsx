import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';

vi.mock('@/src/lib/import', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/src/lib/import')>()), parseWorkbook: vi.fn() }));
import { parseWorkbook, makeRefLookup } from '@/src/lib/import';
vi.mock('@/src/lib/import/procurementCycle/commit', () => ({ commitGroups: vi.fn() }));
import { commitGroups } from '@/src/lib/import/procurementCycle/commit';
vi.mock('@/src/lib/import/procurementCycle/dryRunConflictReport', () => ({ buildDryRunConflictReport: vi.fn() }));
import { buildDryRunConflictReport } from '@/src/lib/import/procurementCycle/dryRunConflictReport';
vi.mock('@/src/lib/db/procurementImportSkip', () => ({ supabaseImportSkipLookup: {}, startProcurementImportRun: vi.fn().mockResolvedValue('server-run') }));
vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrency: () => 'USD' }));
import { ProcurementCycleImportWizard } from '../procurementCycle/ProcurementCycleImportWizard';

const HEADERS = ['case_ref', 'type', 'project', 'title', 'case_status', 'vendor', 'external_ref', 'status', 'date', 'amount'];
// The last row (index 2, sheet row 4) holds the dotted amount.
const ROWS = [
  ['case-001', 'PR', 'Alpha Project', 'Widget PR', 'Draft', '', 'ext-001', '', '', ''],
  ['case-001', 'PO', '', '', '', '', 'ext-002', '', '', ''],
  ['case-001', 'Payment', '', '', '', '', 'ext-004', '', '2024-01-20', '1.250'],
];

describe('procurement cycle import: a dotted number in a text amount (#3698)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(buildDryRunConflictReport).mockResolvedValue({ wouldCreate: 1, wouldSkip: 0, wouldCollide: 0 });
  });

  it.each([['thousands', '$1,250.00', '1250'], ['decimal', '$1.25', '1.250']])('asks once, marks the row, holds the import, then shows and saves the number read as %s', async (reading, shown, saved) => {
    vi.mocked(commitGroups).mockResolvedValue({ created: 1, failed: 0, cases: [] });
    vi.mocked(parseWorkbook).mockResolvedValue({ headers: HEADERS, rows: ROWS, textCells: ROWS.map((r) => r.map(() => true)) });
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <ProcurementCycleImportWizard requestedById="user-1" projectLookup={makeRefLookup([{ id: 'p1', name: 'Alpha Project' }], 'Project')} vendorLookup={makeRefLookup([{ id: 'v1', name: 'Acme Vendor' }], 'Vendor')} onClose={vi.fn()} />
      </MemoryRouter>,
    );
    await user.upload(screen.getByLabelText(/choose an \.xlsx file/i), new File(['x'], 'cycles.xlsx'));
    await waitFor(() => expect(screen.getByRole('button', { name: /^next$/i })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: /^next$/i }));
    await screen.findByTestId('cycle-import-summary');

    const select = screen.getByLabelText(/1\.250 in this file means/i);
    expect(select).toHaveValue('');
    expect(screen.getByText(/1\.250 can be read two ways/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^import \d+ record/i })).toBeDisabled();

    await user.selectOptions(select, reading);
    await waitFor(() => expect(screen.queryByText(/1\.250 can be read two ways/i)).toBeNull());
    expect(screen.getByText(shown)).toBeInTheDocument();
    expect(screen.queryByText(/references changed/i)).toBeNull();
    await waitFor(() => expect(screen.getByRole('button', { name: /^import \d+ record/i })).toBeEnabled());
    expect(commitGroups).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: /^import \d+ record/i }));
    await waitFor(() => expect(commitGroups).toHaveBeenCalled());
    expect(JSON.stringify(vi.mocked(commitGroups).mock.calls[0][0])).toContain(`"amount":"${saved}"`);
  });
});
