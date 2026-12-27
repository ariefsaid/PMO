import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { ImportWizard } from '../ImportWizard';
import { parseNeutralMoneyInputAtScale } from '@/src/lib/format';
import type { ImportDescriptor } from '@/src/lib/import';

vi.mock('@/src/lib/import', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/src/lib/import')>();
  return { ...actual, parseWorkbook: vi.fn() };
});
import { parseWorkbook } from '@/src/lib/import';

interface Line { name: string; qty: number }
const create = vi.fn().mockResolvedValue({ id: '1' });
const descriptor: ImportDescriptor<Line> = {
  entity: 'Lines',
  fields: [
    { key: 'name', label: 'Name', required: true, validate: (r) => (r.trim() ? null : 'Name is required.') },
    { key: 'qty', label: 'Quantity', required: true, numeric: true, validate: (r) => (parseNeutralMoneyInputAtScale(r, 3) === null ? 'Quantity is not a number.' : null) },
  ],
  toInput: (c) => ({ name: c.name.trim(), qty: parseNeutralMoneyInputAtScale(c.qty, 3) as number }),
  create,
};

const open = async (rows: string[][], textCells: boolean[][]) => {
  (parseWorkbook as ReturnType<typeof vi.fn>).mockResolvedValue({ headers: ['Name', 'Quantity'], rows, textCells });
  const user = userEvent.setup();
  render(<MemoryRouter><ImportWizard descriptor={descriptor} onClose={vi.fn()} /></MemoryRouter>);
  await user.upload(screen.getByLabelText(/choose an \.xlsx file/i), new File(['x'], 'lines.xlsx'));
  await waitFor(() => expect(screen.getByTestId('import-summary')).toBeInTheDocument());
  return user;
};

describe('a dotted number in a text cell (#3698)', () => {
  beforeEach(() => vi.clearAllMocks());

  it('asks once, blocks the import, marks the row, and saves the chosen number', async () => {
    const user = await open([['A', '1.250'], ['B', '3']], [[true, true], [true, true]]);
    const select = screen.getByLabelText(/1\.250 in this file means/i);
    expect(select).toHaveValue('');
    const button = screen.getByRole('button', { name: /^import/i });
    expect(button).toBeDisabled();
    expect(screen.getAllByText(/choose how to read the numbers/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/1\.250 can be read two ways/i)).toBeInTheDocument();
    await user.selectOptions(select, 'thousands');
    expect(screen.getByRole('button', { name: /^import 2 /i })).toBeEnabled();
    await user.click(screen.getByRole('button', { name: /^import 2 /i }));
    await waitFor(() => expect(create).toHaveBeenCalledTimes(2));
    expect(create).toHaveBeenCalledWith({ name: 'A', qty: 1250 });
  });

  it('saves 1.25 when the file means a decimal point', async () => {
    const user = await open([['A', '1.250']], [[true, true]]);
    await user.selectOptions(screen.getByLabelText(/1\.250 in this file means/i), 'decimal');
    await user.click(screen.getByRole('button', { name: /^import 1 /i }));
    await waitFor(() => expect(create).toHaveBeenCalledWith({ name: 'A', qty: 1.25 }));
  });

  it('does not ask about a real number cell', async () => {
    await open([['A', '1.25']], [[true, false]]);
    expect(screen.queryByTestId('number-reading-question')).toBeNull();
    expect(screen.getByRole('button', { name: /^import 1 /i })).toBeEnabled();
  });

  it('reads 1.250.000 as 1250000 without asking', async () => {
    const user = await open([['A', '1.250.000']], [[true, true]]);
    expect(screen.queryByTestId('number-reading-question')).toBeNull();
    await user.click(screen.getByRole('button', { name: /^import 1 /i }));
    await waitFor(() => expect(create).toHaveBeenCalledWith({ name: 'A', qty: 1250000 }));
  });
});

describe('a comma number in a text cell: the same question as the dot', () => {
  beforeEach(() => vi.clearAllMocks());

  it('asks, waits, marks the row and not the refusal sentence, and saves 2500 for thousands', async () => {
    const user = await open([['A', '2,500'], ['B', '3']], [[true, true], [true, true]]);
    const select = screen.getByLabelText(/2,500 in this file means/i);
    expect(select).toHaveValue('');
    expect(screen.getByRole('button', { name: /^import/i })).toBeDisabled();
    expect(screen.getByText(/2,500 can be read two ways\. choose a reading above/i)).toBeInTheDocument();
    await user.selectOptions(select, 'thousands');
    await user.click(screen.getByRole('button', { name: /^import 2 /i }));
    await waitFor(() => expect(create).toHaveBeenCalledWith({ name: 'A', qty: 2500 }));
  });

  it('saves 2.5 when the comma is a decimal', async () => {
    const user = await open([['A', '2,500']], [[true, true]]);
    await user.selectOptions(screen.getByLabelText(/2,500 in this file means/i), 'decimal');
    await user.click(screen.getByRole('button', { name: /^import 1 /i }));
    await waitFor(() => expect(create).toHaveBeenCalledWith({ name: 'A', qty: 2.5 }));
  });

  it('keeps refusing 0,250 and 0x10 with a sentence, and asks nothing', async () => {
    await open([['A', '0,250']], [[true, true]]);
    expect(screen.queryByTestId('number-reading-question')).toBeNull();
    expect(screen.getByRole('button', { name: /^import/i })).toBeDisabled();
  });

  it('a file with dots and commas gets one question, and one choice reads both the same way', async () => {
    const user = await open([['A', '1.250'], ['B', '2,500']], [[true, true], [true, true]]);
    expect(screen.getAllByTestId('number-reading-question')).toHaveLength(1);
    await user.selectOptions(screen.getByLabelText(/1\.250 in this file means/i), 'thousands');
    await user.click(screen.getByRole('button', { name: /^import 2 /i }));
    await waitFor(() => expect(create).toHaveBeenCalledTimes(2));
    expect(create).toHaveBeenCalledWith({ name: 'A', qty: 1250 });
    expect(create).toHaveBeenCalledWith({ name: 'B', qty: 2500 });
  });

  it('a mixed file read as decimal gives 1.25 and 2.5, never one of each', async () => {
    const user = await open([['A', '1.250'], ['B', '2,500']], [[true, true], [true, true]]);
    await user.selectOptions(screen.getByLabelText(/1\.250 in this file means/i), 'decimal');
    await user.click(screen.getByRole('button', { name: /^import 2 /i }));
    await waitFor(() => expect(create).toHaveBeenCalledTimes(2));
    expect(create).toHaveBeenCalledWith({ name: 'A', qty: 1.25 });
    expect(create).toHaveBeenCalledWith({ name: 'B', qty: 2.5 });
  });
});
