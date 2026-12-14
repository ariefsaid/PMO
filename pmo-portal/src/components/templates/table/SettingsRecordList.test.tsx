import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { SettingsRecordList } from './SettingsRecordList';

describe('SettingsRecordList', () => {
  it('shows each record as a labelled row and keeps the sortable table available', async () => {
    render(<SettingsRecordList label="Units" entries={[{ key: 'bag', label: 'Bag', help: 'Bags', details: <span>Whole numbers</span> }]} table={<table aria-label="Units table"><tbody><tr><td>Bag</td></tr></tbody></table>} />);
    expect(screen.getByRole('list', { name: 'Units' })).toHaveTextContent('Whole numbers');
    expect(screen.queryByRole('table', { name: 'Units table' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Table view' }));
    expect(screen.getByRole('table', { name: 'Units table' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Settings view' }));
    expect(screen.getByRole('list', { name: 'Units' })).toBeVisible();
  });
});
