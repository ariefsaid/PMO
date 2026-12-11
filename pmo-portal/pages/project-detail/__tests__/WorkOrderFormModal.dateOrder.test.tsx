/** #3485 — a work order's end date cannot be before its start date (client QA PMO-003). */
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import type { WorkOrderLists } from '@/src/hooks/useWorkOrderLists';
import type { WorkOrderProjectChoice } from '@/src/hooks/useWorkOrderProjectChoices';

const NONE: WorkOrderLists = { areas: [], groups: [], liveAreas: [], liveGroups: [], hasLists: false };
vi.mock('@/src/hooks/useWorkOrderLists', () => ({ useWorkOrderLists: () => NONE }));
import WorkOrderFormModal from '../WorkOrderFormModal';

const PPN: WorkOrderProjectChoice = {
  value: 'p1', label: 'Harbour fit-out', currency: 'IDR',
  tax: { treatment: 'exclusive', rate: 11, numerator: 11, denominator: 12 },
};
const MSG = 'End date must be on or after the start date.';

describe('work order date order', () => {
  it('shows the message under End date and does not create the draft when End is before Start', async () => {
    const onCreate = vi.fn();
    render(<WorkOrderFormModal workOrder={null} currencySymbolPrefix="Rp" onClose={vi.fn()} onCreate={onCreate} project={{ options: [PPN], lockedId: 'p1' }} />);
    await userEvent.type(screen.getByLabelText(/Title/), 'Phase 1');
    await userEvent.type(screen.getByTestId('wo-order-value'), '1000000');
    fireEvent.change(screen.getByLabelText('Start date'), { target: { value: '2027-01-23' } });
    fireEvent.change(screen.getByLabelText('End date'), { target: { value: '2027-01-22' } });
    await userEvent.click(screen.getByRole('button', { name: 'Create draft' }));
    expect((await screen.findAllByText(MSG)).length).toBeGreaterThan(0);
    expect(screen.getByLabelText('End date')).toHaveAccessibleDescription(expect.stringContaining(MSG));
    expect(screen.getByLabelText(/Title/)).toHaveValue('Phase 1');
    expect(onCreate).not.toHaveBeenCalled();
  });
});
