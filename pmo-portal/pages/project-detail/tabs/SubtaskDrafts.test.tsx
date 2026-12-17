/**
 * The subtask draft rows' assignee picker (#3551): the same searchable person options the parent
 * task form reads, so a growing organisation stays findable by name or email. The stored value is
 * still the person id ('' = unassigned), exactly as the write payload expects.
 */
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SubtaskDraftsEditor } from './SubtaskDrafts';
import type { SubtaskDraft } from '@/src/lib/db/tasks';
import type { ComboboxOption } from '@/src/components/blocks/fields';

const draft = (over: Partial<SubtaskDraft> = {}): SubtaskDraft =>
  ({ key: 'd1', name: 'Prepare permits', assigneeId: '', due: '', children: [], ...over });

const people: ComboboxOption[] = [
  { value: 'p1', label: 'Sari Surveyor', sub: 'Quantity Surveyor · sari@corp.example', searchTerms: ['Quantity Surveyor', 'sari@corp.example'] },
  { value: 'p2', label: 'Budi Boss', sub: 'Project Manager' },
];

describe('SubtaskDrafts assignee picker (#3551)', () => {
  it('opens the person search and finds a person by name or email', async () => {
    render(<SubtaskDraftsEditor drafts={[draft()]} onChange={vi.fn()} people={people} existing={[]} />);
    await userEvent.click(screen.getByRole('combobox', { name: 'Assignee' }));
    expect(await screen.findByRole('option', { name: /Sari Surveyor/ })).toBeInTheDocument();
    await userEvent.type(await screen.findByRole('combobox', { name: /^(search|cari) /i }), 'sari@corp.example');
    expect(screen.getByRole('option', { name: /Sari Surveyor/ })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /Budi Boss/ })).not.toBeInTheDocument();
  });

  it('writes the chosen person id into its own draft row, and names a row that already has one', async () => {
    const onChange = vi.fn();
    const view = render(<SubtaskDraftsEditor drafts={[draft()]} onChange={onChange} people={people} existing={['Already there']} />);
    expect(screen.getByText('Already there')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('combobox', { name: 'Assignee' }));
    await userEvent.click(await screen.findByRole('option', { name: /Sari Surveyor/ }));
    expect(onChange).toHaveBeenCalledWith([expect.objectContaining({ key: 'd1', assigneeId: 'p1' })]);
    view.rerender(<SubtaskDraftsEditor drafts={[draft({ assigneeId: 'p1' })]} onChange={onChange} people={people} existing={[]} />);
    expect(screen.getByRole('combobox', { name: 'Assignee' })).toHaveTextContent('Sari Surveyor');
  });
});

describe('SubtaskDrafts optional assignee (FIX-TASK-OPTIONAL-CLEAR)', () => {
  it('Clear empties the assignee of that row only', async () => {
    const onChange = vi.fn();
    render(<SubtaskDraftsEditor drafts={[draft({ assigneeId: 'p1', children: [draft({ key: 'd2', assigneeId: 'p2' })] })]} onChange={onChange} people={people} existing={[]} />);
    await userEvent.click(screen.getAllByRole('button', { name: 'Clear person' })[1]);
    expect(onChange).toHaveBeenCalledWith([expect.objectContaining({ key: 'd1', assigneeId: 'p1', children: [expect.objectContaining({ key: 'd2', assigneeId: '' })] })]);
  });

  it('shows a loading and a failed people read in the picker, and Retry calls the retry', async () => {
    const onRetry = vi.fn();
    const view = render(<SubtaskDraftsEditor drafts={[draft()]} onChange={vi.fn()} people={[]} peopleStatus="loading" existing={[]} />);
    await userEvent.click(screen.getByRole('combobox', { name: 'Assignee' }));
    expect(screen.queryByText(/No .* found|No matches/i)).toBeNull();
    view.unmount();
    render(<SubtaskDraftsEditor drafts={[draft()]} onChange={vi.fn()} people={[]} peopleStatus="error" onRetryPeople={onRetry} existing={[]} />);
    await userEvent.click(screen.getByRole('combobox', { name: 'Assignee' }));
    await userEvent.click(await screen.findByRole('button', { name: /retry/i }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
