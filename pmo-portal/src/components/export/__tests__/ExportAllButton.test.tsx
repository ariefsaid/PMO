import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';

/**
 * The server-paged directories (#1989) hold ONE page of rows in memory; Export must still
 * deliver EVERY row matching the current filter/search. This button fetches the full set at
 * click time and hands it to the same XLSX writer as the plain ExportButton — never the page
 * slice alone, and it stays disabled over an empty set.
 */
const h = vi.hoisted(() => ({
  exportXlsx: vi.fn(),
}));

vi.mock('../useExport', () => ({
  useExport: () => ({ exportXlsx: h.exportXlsx, busy: false }),
}));

import { ExportAllButton } from '../ExportAllButton';

beforeEach(() => {
  h.exportXlsx.mockReset();
});

const columns = [
  { key: 'name', header: 'Name', cell: (r: { name: string }) => r.name },
] as never;

describe('ExportAllButton', () => {
  it('is disabled when the matching set is empty (same rule as the plain ExportButton)', () => {
    render(
      <ExportAllButton
        entity="Companies"
        columns={columns}
        hasRows={false}
        fetchRows={() => Promise.resolve([])}
      />,
    );
    expect(screen.getByRole('button', { name: /export/i })).toBeDisabled();
    expect(h.exportXlsx).not.toHaveBeenCalled();
  });

  it('on click fetches the FULL matching set and exports those rows', async () => {
    const user = userEvent.setup();
    const all = [{ id: 'c1', name: 'Atlas' }, { id: 'c2', name: 'Beta' }];
    render(
      <ExportAllButton
        entity="Companies"
        columns={columns}
        hasRows
        fetchRows={() => Promise.resolve(all)}
      />,
    );
    await user.click(screen.getByRole('button', { name: /export/i }));
    await waitFor(() => expect(h.exportXlsx).toHaveBeenCalledTimes(1));
    expect(h.exportXlsx).toHaveBeenCalledWith(all, columns, 'Companies');
  });

  it('a failed fetch never writes a file', async () => {
    const user = userEvent.setup();
    render(
      <ExportAllButton
        entity="Companies"
        columns={columns}
        hasRows
        fetchRows={() => Promise.reject(new Error('boom'))}
      />,
    );
    await user.click(screen.getByRole('button', { name: /export/i }));
    await waitFor(() => expect(h.exportXlsx).not.toHaveBeenCalled());
  });

  it('C1: a failed full-set read is reported beside Export and can be retried', async () => {
    const user = userEvent.setup();
    const rows = [{ id: 'c1', name: 'Atlas' }];
    const fetchRows = vi.fn()
      .mockRejectedValueOnce(new Error('network offline'))
      .mockResolvedValueOnce(rows);
    render(
      <ExportAllButton
        entity="Companies"
        columns={columns}
        hasRows
        fetchRows={fetchRows}
      />,
    );

    await user.click(screen.getByRole('button', { name: /export/i }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/could not load|export failed|try again/i);
    expect(h.exportXlsx).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: /export/i }));
    await waitFor(() => expect(h.exportXlsx).toHaveBeenCalledWith(rows, columns, 'Companies'));
  });

  it('says what the screen says when a read fails: its own words and its own label, and the same button tries again', async () => {
    const user = userEvent.setup();
    render(
      <ExportAllButton
        entity="Daily sales"
        columns={columns}
        hasRows
        variant="primary"
        label="Export 3 rows"
        busyLabel="Preparing 3 rows…"
        describeError={(error) => `File not created: ${(error as Error).message}`}
        fetchRows={() => Promise.reject(new Error('read 2 of 3'))}
      />,
    );
    await user.click(screen.getByRole('button', { name: 'Export 3 rows' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('File not created: read 2 of 3');
    expect(screen.getByRole('button', { name: 'Export 3 rows' })).toBeEnabled();
    expect(h.exportXlsx).not.toHaveBeenCalled();
  });

  it('hands a failure to a screen that draws it, with a way to try again, and clears it when a new export starts', async () => {
    const user = userEvent.setup();
    const seen: Array<{ message: string; retry: () => void } | null> = [];
    let attempt = 0;
    render(
      <ExportAllButton
        entity="Daily sales" columns={columns} hasRows label="Export 1 rows"
        describeError={() => 'could not read'}
        onFailure={(f) => seen.push(f)}
        fetchRows={() => (++attempt === 1 ? Promise.reject(new Error('x')) : Promise.resolve([{ name: 'A' }]))}
      />,
    );
    await user.click(screen.getByRole('button', { name: 'Export 1 rows' }));
    await waitFor(() => expect(seen.at(-1)).toMatchObject({ message: 'could not read' }));
    expect(screen.queryByRole('alert')).toBeNull();
    seen.at(-1)!.retry();
    await waitFor(() => expect(h.exportXlsx).toHaveBeenCalledTimes(1));
    expect(seen).toContain(null);
  });

  it('says the file is ready only when the workbook was written', async () => {
    const user = userEvent.setup();
    h.exportXlsx.mockResolvedValueOnce(false);
    const { unmount } = render(<ExportAllButton entity="Daily sales" columns={columns} hasRows label="Export 1 rows" doneMessage="The file is ready." fetchRows={() => Promise.resolve([{ name: 'A' }])} />);
    await user.click(screen.getByRole('button', { name: 'Export 1 rows' }));
    await waitFor(() => expect(h.exportXlsx).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('status')).toBeNull();
    unmount();
  });

  it('announces the end of an export to a screen reader', async () => {
    const user = userEvent.setup();
    render(<ExportAllButton entity="Daily sales" columns={columns} hasRows label="Export 1 rows" doneMessage="The file is ready." fetchRows={() => Promise.resolve([{ name: 'A' }])} />);
    await user.click(screen.getByRole('button', { name: 'Export 1 rows' }));
    expect(await screen.findByRole('status')).toHaveTextContent('The file is ready.');
  });

  it('iconOnly draws the icon alone and keeps the label as the spoken name', () => {
    render(<ExportAllButton entity="Daily sales" columns={columns} hasRows iconOnly label="Export 214 rows" fetchRows={() => Promise.resolve([])} />);
    const button = screen.getByRole('button', { name: 'Export 214 rows' });
    expect(button.textContent?.trim()).toBe('');
    expect(button.querySelector('svg')).not.toBeNull();
  });

  it('without iconOnly the words are drawn, as before', () => {
    render(<ExportAllButton entity="Daily sales" columns={columns} hasRows label="Export 214 rows" fetchRows={() => Promise.resolve([])} />);
    expect(screen.getByRole('button', { name: 'Export 214 rows' })).toHaveTextContent('Export 214 rows');
  });

  it('keeps the busy words and the done message of the click when the count changes while the rows are read', async () => {
    const user = userEvent.setup();
    let release: (rows: Array<{ name: string }>) => void = () => {};
    const fetchRows = () => new Promise<Array<{ name: string }>>((resolve) => { release = resolve; });
    h.exportXlsx.mockResolvedValue(true);
    const view = (count: number) => <ExportAllButton entity="Daily sales" columns={columns} hasRows label={`Export ${count} rows`} busyLabel={`Preparing ${count} rows`} doneMessage={`The file with ${count} rows is ready.`} fetchRows={fetchRows} />;
    const { rerender } = render(view(214));
    await user.click(screen.getByRole('button', { name: 'Export 214 rows' }));
    rerender(view(9));
    expect(screen.getByRole('button')).toHaveTextContent('Preparing 214 rows');
    release([{ name: 'A' }]);
    expect(await screen.findByRole('status')).toHaveTextContent('The file with 214 rows is ready.');
  });
});
