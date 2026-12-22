import React from 'react';
import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { DecisionKindRule, DecisionQueueRow } from './ApprovalQueue';
import { isBulkKind } from './isBulkKind';
import type { DecisionQueueItem } from './decisionQueueItems';

const claim = (id: string): DecisionQueueItem => ({
  key: `expense:${id}`, kind: 'expense', kindLabel: 'Expense claims', title: `Site expense ${id}`,
  requester: 'Arnold', code: `EXP-${id}`, projectName: null, amount: 600000, currency: 'IDR',
  amountLabel: 'Rp 600.000', createdAt: '2026-11-27', createdAtMs: 0, ageDays: 21, urgency: 'later',
  href: null, searchValues: [], payload: { kind: 'expense', row: { claim: { id } } } as DecisionQueueItem['payload'],
});

it('decides in bulk only purchases and timesheets', () => {
  expect(isBulkKind('procurement')).toBe(true);
  expect(isBulkKind('timesheets')).toBe(true);
  for (const kind of ['expense', 'invoice', 'material', 'leave', 'imprest', 'work_order_acceptance', 'daily_report'] as const) {
    expect(isBulkKind(kind)).toBe(false);
  }
});

it('names the rule once for a kind view, and every disabled box points to that one line', () => {
  render(<>
    <DecisionKindRule id="rule-expense" kind="expense" />
    <DecisionQueueRow item={claim('1')} selected={false} onSelect={vi.fn()} emphasizeWait={false} ruleId="rule-expense" />
    <DecisionQueueRow item={claim('2')} selected={false} onSelect={vi.fn()} emphasizeWait={false} ruleId="rule-expense" />
  </>);
  const rule = 'Expense claims are decided one by one. Each claim’s receipt is checked first.';
  expect(screen.getAllByText(rule)).toHaveLength(1);
  for (const title of ['Site expense 1', 'Site expense 2']) {
    const box = screen.getByRole('checkbox', { name: `Select ${title}` });
    expect(box).toHaveAttribute('aria-disabled', 'true');
    expect(box).toHaveAccessibleDescription(rule);
  }
});

it('keeps the rule line under each row when kinds are mixed in one view', () => {
  render(<>
    <DecisionQueueRow item={claim('1')} selected={false} onSelect={vi.fn()} emphasizeWait={false} />
    <DecisionQueueRow item={claim('2')} selected={false} onSelect={vi.fn()} emphasizeWait={false} />
  </>);
  expect(screen.getAllByText('Expense claims are decided one by one. Each claim’s receipt is checked first.')).toHaveLength(2);
});

it('uses the general rule for other kinds', () => {
  render(<DecisionKindRule id="rule-leave" kind="leave" />);
  expect(screen.getByText('Review each item separately.')).toHaveAttribute('id', 'rule-leave');
});

it('names the mixed-queue rule in one visible line, and the expense wording when only claims are open', () => {
  const { rerender } = render(<DecisionKindRule id="rule-mixed" kind="mixed" />);
  expect(screen.getByTestId('decision-kind-rule')).toHaveTextContent('Only purchases and timesheets are decided in bulk. Other kinds are decided one by one.');
  expect(screen.getByTestId('decision-kind-rule')).not.toHaveClass('sr-only');
  rerender(<DecisionKindRule id="rule-expense" kind="expense" />);
  expect(screen.getByTestId('decision-kind-rule')).toHaveTextContent('Expense claims are decided one by one. Each claim’s receipt is checked first.');
});
