import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { UnsavedChangesDialog } from './UnsavedChangesDialog';

describe('UnsavedChangesDialog', () => {
  it('renders default copy and wires discard/keep editing actions', async () => {
    const onDiscard = vi.fn();
    const onKeepEditing = vi.fn();
    render(<UnsavedChangesDialog open onDiscard={onDiscard} onKeepEditing={onKeepEditing} />);

    const dialog = screen.getByRole('alertdialog', { name: 'Discard your changes?' });
    expect(within(dialog).getByText('What you typed here will be lost.')).toBeInTheDocument();

    await userEvent.click(within(dialog).getByRole('button', { name: 'Keep editing' }));
    expect(onKeepEditing).toHaveBeenCalledTimes(1);
    expect(onDiscard).not.toHaveBeenCalled();

    await userEvent.click(within(dialog).getByRole('button', { name: 'Discard' }));
    expect(onDiscard).toHaveBeenCalledTimes(1);
  });

  it('supports custom labels and discardDisabled', async () => {
    const onDiscard = vi.fn();
    render(
      <UnsavedChangesDialog
        open
        title="Leave draft?"
        description="Draft edits will be cleared."
        discardLabel="Leave"
        keepEditingLabel="Stay"
        discardDisabled
        onDiscard={onDiscard}
        onKeepEditing={vi.fn()}
      />,
    );

    const dialog = screen.getByRole('alertdialog', { name: 'Leave draft?' });
    expect(within(dialog).getByText('Draft edits will be cleared.')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Stay' })).toBeEnabled();
    const discard = within(dialog).getByRole('button', { name: 'Leave' });
    expect(discard).toBeDisabled();
    await userEvent.click(discard);
    expect(onDiscard).not.toHaveBeenCalled();
  });
});
