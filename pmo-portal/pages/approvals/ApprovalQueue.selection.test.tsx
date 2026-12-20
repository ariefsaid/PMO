import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DecisionQueueRow } from './ApprovalQueue';
import type { DecisionQueueItem } from './decisionQueueItems';
import type { ProcurementBulkController } from './useProcurementBulkApprove';
import type { BulkController } from '../timesheets/TimesheetBulkApprove';

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (_key: string, fallback: string, opts?: Record<string, unknown>) => fallback.replace(/{{(\w+)}}/g, (_, key) => String(opts?.[key] ?? '')) }) }));

const item = (kind: DecisionQueueItem['kind']) => ({
  key: `${kind}:one`, kind, kindLabel: kind, title: 'Waiting item', requester: null,
  code: null, projectName: null, amount: null, currency: null, amountLabel: null,
  createdAt: '', createdAtMs: null, ageDays: null, urgency: 'later', href: null,
  searchValues: [], payload: { kind, row: { id: 'one', title: 'Waiting item', week_start_date: '2026-12-14', owner: { full_name: 'Lee' } } },
}) as DecisionQueueItem;

describe('decision queue selection', () => {
  it.each(['expense', 'invoice', 'material', 'leave', 'imprest', 'work_order_acceptance'] as const)(
    'explains individual review for %s without disabling the item', (kind) => {
      const open = vi.fn();
      render(<DecisionQueueRow item={item(kind)} selected={false} onSelect={open} emphasizeWait={false} />);
      const checkbox = screen.getByRole('checkbox', { name: 'Select Waiting item' });
      expect(checkbox).toHaveAttribute('aria-disabled', 'true');
      expect(checkbox).not.toBeChecked();
      const rule = kind === 'expense' ? 'Check each claim’s receipt separately.' : 'Review each item separately.';
      expect(checkbox).toHaveAccessibleDescription(rule);
      expect(screen.getByText(rule)).toBeVisible();
      fireEvent.click(checkbox);
      expect(open).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: /Waiting item/ }));
      expect(open).toHaveBeenCalledOnce();
    },
  );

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

import { DecisionSelectionHeader, DecisionBulkBar } from './DecisionBulkBar';

it('shows the header mixed state and selects all when partly selected', () => {
  const selectAll = vi.fn();
  render(<DecisionSelectionHeader eligible={3} selected={1} onSelectAll={selectAll} />);
  const box = screen.getByRole('checkbox');
  expect(box).toHaveAttribute('aria-checked', 'mixed');
  fireEvent.click(box);
  expect(selectAll).toHaveBeenCalled();
});

it('shows one bulk action with separate currency and hour totals', () => {
  const approve = vi.fn();
  render(<DecisionBulkBar count={3} amounts={['IDR 100', 'USD 4', '8 h']} onApprove={approve} onClear={vi.fn()} running={false} />);
  expect(screen.getByText('IDR 100')).toBeInTheDocument();
  expect(screen.getByText('USD 4')).toBeInTheDocument();
  expect(screen.getByText('8 h')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /Approve 3/ }));
  expect(approve).toHaveBeenCalledOnce();
});
