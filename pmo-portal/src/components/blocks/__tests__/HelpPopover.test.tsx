import React from 'react';
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HelpPopover, TextHelp } from '../HelpPopover';

describe('HelpPopover', () => {
  it('opens a value explanation with click and keyboard', async () => {
    const user = userEvent.setup();
    render(<TextHelp content="Source explanation"><span>Value 42</span></TextHelp>);
    await user.click(screen.getByRole('button', { name: 'Value 42' }));
    expect(await screen.findByText('Source explanation')).toBeVisible();
    await user.keyboard('{Escape}');
    await user.keyboard('{Enter}');
    expect(await screen.findByText('Source explanation')).toBeVisible();
  });
  it('forwards an optional side while keeping the existing bottom default', async () => {
    const user = userEvent.setup();
    const { rerender } = render(<HelpPopover subject="Budget category">Approval rule.</HelpPopover>);

    await user.click(screen.getByRole('button', { name: 'About Budget category' }));
    expect(screen.getByText('Approval rule.').closest('[data-slot="popover-content"]')).toHaveAttribute('data-side', 'bottom');

    await user.keyboard('{Escape}');
    rerender(<HelpPopover subject="Budget category" side="top">Approval rule.</HelpPopover>);
    await user.click(screen.getByRole('button', { name: 'About Budget category' }));
    expect(screen.getByText('Approval rule.').closest('[data-slot="popover-content"]')).toHaveAttribute('data-side', 'top');
  });

  it('hides the explanation until the ? button is activated by keyboard, and names the subject', async () => {
    const user = userEvent.setup();
    render(<HelpPopover subject="Pipeline">Weighted by win probability.</HelpPopover>);
    expect(screen.queryByText('Weighted by win probability.')).toBeNull();
    await user.tab();
    const trigger = screen.getByRole('button', { name: 'About Pipeline' });
    expect(trigger).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(await screen.findByText('Weighted by win probability.')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByText('Weighted by win probability.')).toBeNull();
  });
});
