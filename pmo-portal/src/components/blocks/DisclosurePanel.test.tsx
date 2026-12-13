import React from 'react';
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DisclosurePanel } from './DisclosurePanel';

describe('DisclosurePanel', () => {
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
