import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DecisionQueueRow } from './ApprovalQueue';
import type { DecisionQueueItem } from './decisionQueueItems';
import type { ProcurementBulkController } from './useProcurementBulkApprove';
import type { BulkController } from '../timesheets/TimesheetBulkApprove';

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (_key: string, fallback: string) => fallback }) }));

const item = (kind: 'procurement' | 'timesheets') => ({
  key: `${kind}:one`, kind, kindLabel: kind, title: 'Waiting item', requester: null,
  code: null, projectName: null, amount: null, currency: null, amountLabel: null,
  createdAt: '', createdAtMs: null, ageDays: null, urgency: 'later', href: null,
  searchValues: [], payload: { kind, row: { id: 'one', title: 'Waiting item', week_start_date: '2026-12-14', owner: { full_name: 'Lee' } } },
}) as DecisionQueueItem;

describe('decision queue selection', () => {
  it.each(['procurement', 'timesheets'] as const)('shows an eligible %s checkbox without enabling selection mode', (kind) => {
    const toggleSelected = vi.fn();
    const controller = { selecting: false, approvableIds: new Set(['one']), selected: new Set(), toggleSelected, running: false };
    render(<DecisionQueueRow item={item(kind)} selected={false} onSelect={vi.fn()} emphasizeWait={false}
      procurementBulk={controller as unknown as ProcurementBulkController} bulk={controller as unknown as BulkController} />);
    const checkbox = screen.getByRole('checkbox');
    expect(checkbox).not.toBeChecked();
    fireEvent.click(checkbox);
    expect(toggleSelected).toHaveBeenCalledWith('one');
  });
});
