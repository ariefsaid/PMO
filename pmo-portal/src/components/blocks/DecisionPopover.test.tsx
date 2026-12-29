import React, { useState } from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { DecisionPopover, type DecisionPopoverProps } from './DecisionPopover';

const Harness: React.FC<Partial<DecisionPopoverProps>> = (props) => {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  return <>
    <button type="button" onClick={(event) => setAnchor(event.currentTarget)}>Open</button>
    <p>Elsewhere</p>
    <DecisionPopover open={anchor !== null} anchor={anchor} kind="approve" title="Approve Besi beton?" line="Rp 56.800.000" noteReader="Agus Pratama"
      onConfirm={() => undefined} onCancel={() => setAnchor(null)} {...props} />
  </>;
};
const openIt = async (props: Partial<DecisionPopoverProps> = {}) => {
  const view = render(<Harness {...props} />);
  await userEvent.click(screen.getByRole('button', { name: 'Open' }));
  return { ...view, dialog: await screen.findByRole('dialog', { name: props.title ?? 'Approve Besi beton?' }) };
};

describe('DecisionPopover', () => {
  it('approves with an optional note, counted to 500, and says who reads it', async () => {
    const onConfirm = vi.fn();
    const { dialog } = await openIt({ onConfirm });
    expect(dialog).toHaveTextContent('Rp 56.800.000');
    expect(dialog).toHaveTextContent('Shown to Agus Pratama and in the history.');
    expect(dialog).toHaveTextContent('0 / 500');
    await userEvent.type(within(dialog).getByRole('textbox', { name: 'Note (optional)' }), ' Go ahead. ');
    expect(dialog).toHaveTextContent('11 / 500');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));
    expect(onConfirm).toHaveBeenCalledWith('Go ahead.');
  });

  it('approves without a note', async () => {
    const onConfirm = vi.fn();
    const { dialog } = await openIt({ onConfirm });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));
    expect(onConfirm).toHaveBeenCalledWith('');
  });

  it('holds Return until a reason is typed', async () => {
    const onConfirm = vi.fn();
    const { dialog } = await openIt({ kind: 'return', title: 'Return Besi beton', onConfirm });
    const field = within(dialog).getByRole('textbox', { name: /^Reason for returning/ });
    await waitFor(() => expect(field).toHaveFocus());
    expect(field).toHaveAttribute('placeholder', 'Type why it comes back.');
    expect(within(dialog).getByRole('button', { name: 'Return' })).toBeDisabled();
    await userEvent.type(field, '   ');
    expect(within(dialog).getByRole('button', { name: 'Return' })).toBeDisabled();
    await userEvent.tab();
    expect(within(dialog).getByRole('alert')).toHaveTextContent('A reason is required.');
    await userEvent.type(field, 'Split it.');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Return' }));
    expect(onConfirm).toHaveBeenCalledWith('Split it.');
  });

  it.each([['Escape', () => userEvent.keyboard('{Escape}')], ['a click outside', () => userEvent.click(screen.getByText('Elsewhere'))]])(
    '%s closes it, keeps nothing and gives the focus back to its button', async (_name, leave) => {
      const { dialog } = await openIt();
      await userEvent.type(within(dialog).getByRole('textbox'), 'half a note');
      await leave();
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      const opener = screen.getByRole('button', { name: 'Open' });
      await waitFor(() => expect(opener).toHaveFocus());
      await userEvent.click(opener);
      expect(within(await screen.findByRole('dialog')).getByRole('textbox')).toHaveValue('');
    });

  it('stays open with the typed text and the error under the field when the save fails, and while it saves', async () => {
    const { dialog, rerender } = await openIt();
    await userEvent.type(within(dialog).getByRole('textbox'), 'Go ahead.');
    rerender(<Harness loading />);
    await userEvent.keyboard('{Escape}');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Approve' })).toBeDisabled();
    rerender(<Harness error="Someone else decided this." />);
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Someone else decided this.');
    expect(within(dialog).getByRole('textbox')).toHaveValue('Go ahead.');
  });
});
