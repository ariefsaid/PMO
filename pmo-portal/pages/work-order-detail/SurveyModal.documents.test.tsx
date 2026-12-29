import { describe, expect, it, vi } from 'vitest';
import React from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { pickOption } from '@/src/test/pickCombobox';
import SurveyModal, { type SurveyDocumentOption } from './SurveyModal';

const doc = (i: number, extra: Partial<SurveyDocumentOption> = {}): SurveyDocumentOption => ({
  id: `d${i}`, title: `Sheet ${String(i).padStart(3, '0')}`, code: `DOC-${String(i).padStart(3, '0')}`, revision: 'A', category: 'Survey sheet', docDate: '2026-11-01', workOrderId: null, ...extra,
});
const many = (n: number, own: number[] = []) => Array.from({ length: n }, (_, i) => doc(i + 1, own.includes(i + 1) ? { workOrderId: 'w1' } : {}));

function open(documents: SurveyDocumentOption[], extra: Partial<React.ComponentProps<typeof SurveyModal>> = {}) {
  const onSave = vi.fn().mockResolvedValue({ id: 's1', failures: [] });
  render(<SurveyModal workOrderId="w1" lines={[{ id: 'b1', label: 'CODE1 · Route survey', unit: 'km' }]} documents={documents} today="2026-11-20"
    onClose={vi.fn()} onSave={onSave} onRetryAttachments={vi.fn()} {...extra} />);
  return { onSave, user: userEvent.setup() };
}
const boxes = () => screen.getAllByRole('checkbox');
const search = () => screen.getByRole('searchbox', { name: 'Search by code, title or category' });

describe('SurveyModal document picker (#3851)', () => {
  it('draws only 8 checkboxes of 137 documents, this work order\'s first', () => {
    open(many(137, [120, 121, 122]));
    expect(boxes()).toHaveLength(8);
    expect(boxes().slice(0, 3).map((b) => b.getAttribute('aria-label'))).toEqual(['Sheet 120', 'Sheet 121', 'Sheet 122']);
    expect(screen.getByText('Documents of this work order · 3')).toBeInTheDocument();
    expect(screen.getByText('Other project documents · 134')).toBeInTheDocument();
    expect(screen.getByText('137 documents · showing 1–8')).toBeInTheDocument();
  });

  it('shows the group headings only when both groups have rows', () => {
    open(many(20));
    expect(screen.queryByText(/Documents of this work order/)).not.toBeInTheDocument();
  });

  it('keeps the list unchanged, with no search, for 8 documents or fewer', () => {
    open(many(8));
    expect(boxes()).toHaveLength(8);
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
  });

  it('finds a sheet by a word of its title on a later page and keeps a chosen sheet as a chip while the search hides it', async () => {
    const { user, onSave } = open([...many(40), doc(41, { title: 'Tender drawing', code: 'ZZ-9' })]);
    await user.click(screen.getByLabelText('Sheet 003'));
    await user.type(search(), 'tender');
    await waitFor(() => expect(boxes()).toHaveLength(1));
    expect(screen.getByLabelText('Tender drawing')).toBeInTheDocument();
    expect(screen.getByText('Chosen 1 · 1 not matching the search')).toBeInTheDocument();
    const chip = screen.getByTestId('chosen-chip-d3');
    expect(within(chip).getByText('Sheet 003')).toBeInTheDocument();
    expect(within(chip).getByText('DOC-003')).toBeInTheDocument();
    await user.click(screen.getByLabelText('Tender drawing'));
    await user.clear(search());
    await waitFor(() => expect(boxes()).toHaveLength(8));
    expect(screen.getByLabelText('Sheet 003')).toBeChecked();
    expect(screen.getByText('Chosen 2')).toBeInTheDocument();
    // save: both are attached
    await user.click(screen.getByRole('combobox', { name: /Contract line/ }));
    await user.click(await screen.findByRole('option', { name: /CODE1/ }));
    await user.type(screen.getByLabelText(/Surveyed quantity/), '4');
    await user.type(screen.getByLabelText('Name'), 'Typed Person');
    await user.click(screen.getByRole('button', { name: 'Save draft' }));
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ documentIds: ['d3', 'd41'] }));
  });

  it('removes a chosen sheet with the cross on its chip', async () => {
    const { user } = open(many(40));
    await user.click(screen.getByLabelText('Sheet 003'));
    await user.type(search(), 'zzzz');
    expect(await screen.findByText('No document for “zzzz”')).toBeInTheDocument();
    expect(screen.getByTestId('chosen-chip-d3')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Remove Sheet 003' }));
    expect(screen.queryByTestId('chosen-chip-d3')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Clear search' }));
    await waitFor(() => expect(boxes()).toHaveLength(8));
    expect(screen.getByLabelText('Sheet 003')).not.toBeChecked();
  });

  it('keeps choices across a page change', async () => {
    const { user } = open(many(40));
    await user.click(screen.getByLabelText('Sheet 002'));
    await user.click(screen.getByRole('button', { name: 'Next page' }));
    expect(screen.getByLabelText('Sheet 009')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Previous page' }));
    expect(screen.getByLabelText('Sheet 002')).toBeChecked();
  });

  it('tells two documents with the same title apart by code, revision, category and date', () => {
    open([doc(1, { title: 'Survey sheet', code: 'SS-1', revision: 'A', docDate: '2026-10-01' }), doc(2, { title: 'Survey sheet', code: 'SS-2', revision: 'B', docDate: '2026-11-05' }), ...many(10).slice(2)]);
    expect(screen.getByText(/SS-1 · A · Survey sheet · 1 Oct 2026/)).toBeInTheDocument();
    expect(screen.getByText(/SS-2 · B · Survey sheet · 5 Nov 2026/)).toBeInTheDocument();
  });

  it('shows every chosen sheet as a chip, also one that matches and is ticked in the list', async () => {
    const { user } = open(many(40));
    await user.click(screen.getByLabelText('Sheet 003'));
    await user.click(screen.getByLabelText('Sheet 005'));
    expect(screen.getByText('Chosen 2')).toBeInTheDocument();
    expect(screen.getByTestId('chosen-chip-d3')).toBeInTheDocument();
    expect(screen.getByTestId('chosen-chip-d5')).toBeInTheDocument();
    await user.type(search(), '005');
    expect(await screen.findByText('Chosen 2 · 1 not matching the search')).toBeInTheDocument();
    expect(screen.getAllByTestId(/chosen-chip-/)).toHaveLength(2);
  });

  it('shows loading, not the no-documents sentence, while the register is read', () => {
    open([], { documentsState: 'loading' });
    expect(screen.getByText('Loading documents…')).toBeInTheDocument();
    expect(screen.queryByText(/No issued document/)).not.toBeInTheDocument();
  });

  it('shows an error with retry when the register cannot be read', async () => {
    const retry = vi.fn();
    const { user } = open([], { documentsState: 'error', onRetryDocuments: retry });
    expect(screen.queryByText(/No issued document/)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(retry).toHaveBeenCalled();
  });

  it('keeps the no-documents sentence for a register that has none', () => {
    open([]);
    expect(screen.getByText(/No issued document with a file/)).toBeInTheDocument();
  });
});
