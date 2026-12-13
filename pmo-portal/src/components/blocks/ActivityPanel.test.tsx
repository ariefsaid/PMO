import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { RecordDateActivity } from './ActivityPanel';

describe('RecordDateActivity', () => {
  it('shows the available event and its date without claiming a complete history', () => {
    render(<RecordDateActivity title="Activity" description="Dates available on this record." label="Asset added" date="13 Dec" />);
    const activity = screen.getByRole('region', { name: 'Activity' });
    expect(within(activity).getByText('Dates available on this record.')).toBeInTheDocument();
    expect(within(activity).getByText('Asset added')).toBeInTheDocument();
    expect(within(activity).getByText('13 Dec')).toBeInTheDocument();
    const icon = activity.querySelector('svg[data-icon="cal"]');
    expect(icon).toBeInTheDocument();
    expect(icon?.querySelector('path, rect, line')).toBeInTheDocument();
  });
});
