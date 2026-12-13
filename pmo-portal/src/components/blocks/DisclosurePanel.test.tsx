import React from 'react';
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DisclosurePanel, DisclosurePicker } from './DisclosurePanel';

describe('DisclosurePanel', () => {
  it('opens a picker and leaves its choices operable', async () => {
    render(<DisclosurePicker label="Machines"><label><input type="checkbox" />Crane</label></DisclosurePicker>);
    const summary = screen.getByText('Machines');
    await userEvent.click(summary);
    const choice = screen.getByRole('checkbox', { name: 'Crane' });
    await userEvent.click(choice);
    expect(choice).toBeChecked();
    expect(summary.closest('details')).toHaveAttribute('open');
  });

  it('reveals and hides its content with the native summary control', async () => {
    render(<DisclosurePanel label="Budget sources"><a href="/budget">Open budget</a></DisclosurePanel>);
    const summary = screen.getByText('Budget sources');
    const panel = summary.closest('details');
    expect(panel).not.toHaveAttribute('open');
    await userEvent.click(summary);
    expect(panel).toHaveAttribute('open');
    expect(screen.getByRole('link', { name: 'Open budget' })).toHaveAttribute('href', '/budget');
    await userEvent.click(summary);
    expect(panel).not.toHaveAttribute('open');
  });
});
