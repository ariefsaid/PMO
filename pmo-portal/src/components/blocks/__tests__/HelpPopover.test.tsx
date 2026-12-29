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
  it('names the opened box after its button', async () => {
    const user = userEvent.setup();
    render(<><HelpPopover subject="Pipeline">Weighted.</HelpPopover><HelpPopover subject="Pipeline" ariaLabel="About this page">Page facts.</HelpPopover><TextHelp content="Source explanation"><span>Value 42</span></TextHelp></>);
    for (const name of ['About Pipeline', 'About this page', 'Value 42']) {
      await user.click(screen.getByRole('button', { name }));
      expect(await screen.findByRole('dialog', { name })).toBeVisible();
      await user.keyboard('{Escape}');
    }
  });
  it('builds no popover for a value nobody has asked about, and keeps the press from the row behind it', async () => {
    const user = userEvent.setup();
    let rowPresses = 0;
    render(<div onClick={() => { rowPresses += 1; }}><TextHelp content="Source explanation"><span>Value 42</span></TextHelp></div>);
    const before = screen.getByRole('button', { name: 'Value 42' });
    expect(before).toHaveAttribute('aria-haspopup', 'dialog');
    expect(before).toHaveAttribute('aria-expanded', 'false');
    await user.click(before);
    expect(await screen.findByText('Source explanation')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Value 42' })).toHaveAttribute('aria-expanded', 'true');
    expect(rowPresses).toBe(0);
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
