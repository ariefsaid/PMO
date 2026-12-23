import { render, screen, waitFor } from '@testing-library/react';
import { openingFocusDone } from '@/test/openingFocus';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi } from 'vitest';
import StageDateDialog from '../StageDateDialog';

vi.mock('@/src/hooks/useOrgToday', () => ({ useOrgToday: () => '2026-11-01' }));

describe('StageDateDialog (#1638)', () => {
  it('AC-PSH-013: nothing is saved until Save date; an out-of-range date cannot be saved', async () => {
    const onConfirm = vi.fn().mockResolvedValue(undefined);
    render(<StageDateDialog title="Change date" initialDate="2026-10-12" min="2026-10-01" max="2026-10-20"
      onConfirm={onConfirm} onClose={vi.fn()} />);
    await openingFocusDone();
    const field = screen.getByLabelText('Stage date');
    await userEvent.clear(field);
    await userEvent.type(field, '2026-10-25');
    const saveButton = screen.getByRole('button', { name: 'Save date' });
    expect(saveButton.closest('form')).toHaveAttribute('novalidate'); // the browser's own range check never stops the press
    expect(saveButton).toBeEnabled(); // an impossible date never turns the primary off: the press shows the message and sends nothing
    await userEvent.click(saveButton);
    // #2088: the range message formats its dates through the app's date vocabulary, never raw ISO.
    expect(field).toHaveAccessibleDescription(/Pick a date between 1 Oct 2026 and 20 Oct 2026/);
    await waitFor(() => expect(field).toHaveFocus());
    expect(onConfirm).not.toHaveBeenCalled();
    await userEvent.clear(field);
    await userEvent.type(field, '2026-10-05');
    expect(onConfirm).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Save date' }));
    expect(onConfirm).toHaveBeenCalledWith({ enteredOn: '2026-10-05', stage: undefined });
  });

  it('AC-PSH-013: accessible name includes stage and subtitle shows current date', () => {
    render(<StageDateDialog title="Change date · Quoted" subtitle="Currently 12 Oct" initialDate="2026-10-12"
      onConfirm={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByRole('dialog', { name: 'Change date · Quoted' })).toBeInTheDocument();
    expect(screen.getByText('Currently 12 Oct')).toBeInTheDocument();
  });

  it('AC-ERR-001: a rejected save shows the in-dialog error and keeps the dialog open', async () => {
    const onConfirm = vi.fn().mockRejectedValue(new Error('Stage date out of order'));
    const onClose = vi.fn();
    render(<StageDateDialog title="Change date" initialDate="2026-10-12" min="2026-10-01" max="2026-10-20"
      onConfirm={onConfirm} onClose={onClose} />);
    await userEvent.click(screen.getByRole('button', { name: 'Save date' }));
    expect(onConfirm).toHaveBeenCalled();
    const alert = await screen.findByTestId('entity-modal-save-error');
    expect(alert).toBeInTheDocument();
    expect(alert).toHaveTextContent('Stage date out of order');
    expect(screen.getByRole('dialog', { name: 'Change date' })).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });
});

it("warns before discarding a changed skipped stage", async () => {
 render(<StageDateDialog title="Add stage" initialDate="2026-10-12" stageOptions={["Leads", "Quotation Submitted"]} onConfirm={vi.fn()} onClose={vi.fn()} />);
 await userEvent.selectOptions(screen.getByLabelText("Stage"), "Quotation Submitted");
 await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
 expect(await screen.findByText(/Discard your changes/i)).toBeInTheDocument();
});
