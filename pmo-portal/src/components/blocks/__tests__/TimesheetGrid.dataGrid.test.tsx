import React from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { TimesheetGrid } from '../TimesheetGrid';

const viewport = vi.hoisted(() => ({ desktop: true }));
vi.mock('@/src/hooks/useIsDesktop', () => ({ useIsDesktop: () => viewport.desktop }));
const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((label, i) => ({ label, dateNum: String(i + 1), weekend: i > 4 }));
const row = { id: 'one', project: 'Project', code: 'P1', workOrderLabel: 'WO 1', disciplineLabel: 'Civil', hours: [2, 0, 0, 0, 0, 0, 0] };
const draft = {
  label: 'New row',
  project: <span>project and SPK choice</span>,
  discipline: <span>discipline choice</span>,
  actions: <button type="button">Add this row</button>,
};

describe('timesheet week on the library data grid (owner ruling 21 Dec)', () => {
  it('renders the desktop week as the ReUI data grid at full width', () => {
    viewport.desktop = true;
    render(<TimesheetGrid days={days} rows={[row]} editable />);
    const table = screen.getByTestId('tsgrid-table').querySelector('table');
    expect(table).toHaveAttribute('data-slot', 'data-grid-table');
    expect(table!.className).toContain('w-full');
    expect(screen.getByTestId('tsgrid-table').className).not.toMatch(/max-w-/);
  });

  it('offers "Add row" as a row inside the grid body', async () => {
    viewport.desktop = true;
    const onAddRow = vi.fn();
    render(<TimesheetGrid days={days} rows={[row]} editable onAddRow={onAddRow} addRowLabel="Add row" />);
    const trigger = screen.getByTestId('timesheets-add-project-control');
    expect(trigger.closest('tbody')).not.toBeNull();
    await userEvent.setup().click(within(trigger).getByRole('button', { name: 'Add row' }));
    expect(onAddRow).toHaveBeenCalledTimes(1);
  });

  it('puts the draft choices in the cells of a new grid row, aligned with every column', () => {
    viewport.desktop = true;
    render(<TimesheetGrid days={days} rows={[row]} editable onAddRow={() => {}} addRowLabel="Add row" draftRow={draft} />);
    const draftRow = document.getElementById('timesheets-new-row')!;
    expect(draftRow.tagName).toBe('TR');
    const cells = within(draftRow).getAllByRole('cell');
    // project, discipline, seven days, total, actions: one cell per column, no spanning block.
    expect(cells).toHaveLength(11);
    expect(cells.every((cell) => !cell.hasAttribute('colspan'))).toBe(true);
    expect(cells[0]).toHaveTextContent('project and SPK choice');
    expect(cells[1]).toHaveTextContent('discipline choice');
    expect(within(cells[10]).getByRole('button', { name: 'Add this row' })).toBeInTheDocument();
    // The draft replaces the trigger, and it follows the existing row, so the table never moves down.
    expect(screen.queryByTestId('timesheets-add-project-control')).toBeNull();
    const existing = screen.getByText('WO 1').closest('tr')!;
    expect(existing.compareDocumentPosition(draftRow) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // The draft adds nothing to the totals.
    expect(screen.getByTestId('tsgrid-grand-total')).toHaveTextContent('2');
  });

  it('puts the new row in the empty line\'s place on an empty week', () => {
    viewport.desktop = true;
    render(<TimesheetGrid days={days} rows={[]} editable onAddRow={() => {}} addRowLabel="Add row" draftRow={draft}
      emptyContent={<div data-testid="timesheets-empty">No rows this week</div>} />);
    expect(screen.queryByTestId('timesheets-empty')).toBeNull();
    const table = screen.getByTestId('tsgrid-table').querySelector('table')!;
    const bodyRows = table.querySelectorAll('tbody tr');
    expect(bodyRows).toHaveLength(1);
    expect(bodyRows[0].id).toBe('timesheets-new-row');
    expect(screen.getByTestId('tsgrid-grand-total')).toHaveTextContent('0');
  });

  it('keeps the day columns and zero totals for an empty week with the empty line inside the grid and no second add-row trigger', () => {
    viewport.desktop = true;
    render(<TimesheetGrid days={days} rows={[]} editable onAddRow={() => {}} addRowLabel="Add row"
      emptyContent={<div data-testid="timesheets-empty">No rows this week</div>} />);
    const table = screen.getByTestId('tsgrid-table').querySelector('table')!;
    for (const day of days) expect(within(table).getByRole('columnheader', { name: new RegExp(day.label) })).toBeInTheDocument();
    for (const i of days.keys()) expect(screen.getByTestId(`tsgrid-daily-total-${i}`)).toHaveTextContent('0');
    expect(screen.getByTestId('tsgrid-grand-total')).toHaveTextContent('0');
    expect(table.contains(screen.getByTestId('timesheets-empty'))).toBe(true);
    // The empty week carries its own add-row button in the empty line: no second trigger follows it.
    expect(screen.queryByTestId('timesheets-add-project-control')).toBeNull();
    // Browser journeys find an empty week by "no row totals, empty line shown": the empty line and
    // the add-row line are body rows too, so a bare "tbody tr" count no longer means "has rows".
    expect(table.querySelectorAll('[data-testid^="tsgrid-row-total-"]')).toHaveLength(0);
    expect(table.querySelectorAll('tbody tr').length).toBeGreaterThan(0);
  });

  it('keeps the add row and draft in the phone day view', () => {
    viewport.desktop = false;
    const { rerender } = render(<TimesheetGrid days={days} rows={[]} editable onAddRow={() => {}} addRowLabel="Add row"
      emptyContent={<div data-testid="timesheets-empty">No rows this week</div>} />);
    const stack = screen.getByTestId('tsgrid-mobile');
    expect(stack.contains(screen.getByTestId('timesheets-empty'))).toBe(true);
    expect(screen.queryByTestId('timesheets-add-project-control')).toBeNull();
    rerender(<TimesheetGrid days={days} rows={[]} editable onAddRow={() => {}} addRowLabel="Add row" draftRow={draft}
      emptyContent={<div data-testid="timesheets-empty">No rows this week</div>} />);
    expect(screen.queryByTestId('timesheets-empty')).toBeNull();
    const group = screen.getByRole('group', { name: 'New row' });
    expect(group.id).toBe('timesheets-new-row');
    expect(within(group).getByRole('button', { name: 'Add this row' })).toBeInTheDocument();
  });

  it.each([['desktop', true], ['phone', false]])('draws the edit control and the note on one line under the row identity (%s)', async (_name, desktop) => {
    viewport.desktop = desktop as boolean;
    render(<TimesheetGrid days={days} rows={[row]} editable notes={{ one: 'Pasang spool' }}
      renderRowTools={() => <button type="button">Edit work order and discipline</button>} />);
    const tools = screen.getByTestId('tsgrid-row-tools-one');
    expect(within(tools).getByRole('button', { name: 'Edit work order and discipline' })).toBeInTheDocument();
    expect(within(tools).getByRole('textbox', { name: /note/i })).toHaveValue('Pasang spool');
    expect(tools).toHaveTextContent('Note:');
  });

  it('an empty note is a quiet "+ Note" button on the same line as the edit control', () => {
    viewport.desktop = true;
    render(<TimesheetGrid days={days} rows={[row]} editable renderRowTools={() => <button type="button">Edit</button>} />);
    const tools = screen.getByTestId('tsgrid-row-tools-one');
    expect(within(tools).getByRole('button', { name: 'Edit' })).toBeInTheDocument();
    expect(within(tools).getByRole('button', { name: /Add note/ })).toBeInTheDocument();
  });
});
