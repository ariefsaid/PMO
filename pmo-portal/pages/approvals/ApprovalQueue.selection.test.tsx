import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DecisionQueueRow } from './ApprovalQueue';
import { mapEntryToDecisionQueueItem, type BuildDecisionQueueOptions } from './decisionQueueItems';
import { WAITING_KINDS, WAITING_KIND_META } from '@/src/lib/approvals/waitingKinds';
import type { ProcurementBulkController } from './useProcurementBulkApprove';
import type { BulkController } from '../timesheets/TimesheetBulkApprove';

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (_key: string, fallback: string, opts?: Record<string, unknown>) => fallback.replace(/{{(\w+)}}/g, (_, key) => String(opts?.[key] ?? '')) }) }));

const scopeLabels = Object.fromEntries([
  ['all', 'All pending'],
  ...WAITING_KINDS.map((kind) => [kind, WAITING_KIND_META[kind].scopeLabel]),
]) as BuildDecisionQueueOptions['scopeLabels'];

const createdAt = '2026-12-14';
const rows = {
  procurement: { id: 'one', title: 'Waiting item', status: 'Requested' },
  timesheets: { id: 'one', week_start_date: createdAt, owner: { full_name: 'Lee' }, entries: [] },
  expense: { claim: { id: 'one', title: 'Waiting item' }, route: null },
  invoice: { id: 'one', customer_name: 'Lee', amount: 100, currency: 'USD' },
  material: { requestId: 'one', stepPosition: 1, submittedAt: createdAt },
  leave: { id: 'one', person_name: 'Lee', start_date: createdAt, end_date: createdAt, days: 1 },
  imprest: { id: 'one', number: 'REP-1', requested_at: createdAt, amount: 100 },
  work_order_acceptance: { id: 'one', work_order_id: 'wo1', acceptance_date: createdAt },
};

function item(kind: keyof typeof rows) {
  const mapped = mapEntryToDecisionQueueItem(
    { key: `${kind}:one`, kind, createdAt, row: rows[kind] },
    { scopeLabels, now: new Date(createdAt), t: (_, fallback) => fallback },
  );
  if (!mapped) throw new Error(`Expected a decision for ${kind}`);
  return { ...mapped, title: 'Waiting item' };
}

describe('decision queue selection', () => {
  it.each(['expense', 'invoice', 'material', 'leave', 'imprest', 'work_order_acceptance'] as const)(
    'explains individual review for %s without disabling the item', (kind) => {
      const open = vi.fn();
      render(<DecisionQueueRow item={item(kind)} selected={false} onSelect={open} emphasizeWait={false} />);
      const checkbox = screen.getByRole('checkbox', { name: 'Select Waiting item' });
      expect(checkbox).toHaveAttribute('aria-disabled', 'true');
      expect(checkbox).not.toBeChecked();
      const rule = kind === 'expense' ? 'Expense claims are decided one by one. Each claim’s receipt is checked first.' : 'Review each item separately.';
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
  render(<DecisionBulkBar count={3} amounts={['IDR 100', 'US$4']} hours="8 h" onApprove={approve} onClear={vi.fn()} running={false} />);
  expect(screen.getByText('IDR 100')).toBeInTheDocument();
  expect(screen.getByText('US$4')).toBeInTheDocument();
  expect(screen.getByRole('group', { name: 'Bulk approve' })).toHaveTextContent(/IDR 100\s*·\s*US\$4\s*and\s*8 h/);
  expect(screen.getByText('8 h')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /Approve 3/ }));
  expect(approve).toHaveBeenCalledOnce();
});
