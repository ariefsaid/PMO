import React from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
const h = vi.hoisted(() => ({ transition: vi.fn(), toast: vi.fn() }));
vi.mock('@/src/hooks/useExpenseClaims', () => ({ useExpenseClaimMutations: () => ({ transition: { mutateAsync: h.transition, isPending: false }, recordReturn: { mutateAsync: vi.fn(), isPending: false } }) }));
vi.mock('@/src/hooks/useIsNarrow', () => ({ useIsNarrow: () => false }));
vi.mock('@/src/components/blocks/Toast', () => ({ useToast: () => ({ toast: h.toast }) }));
import { DecisionBarProvider } from '@/src/components/blocks/DecisionBar';
import { ExpenseDecisionBar } from '../expenses/ExpenseDecisionBar';
const claim = { id: 'claim-1', claim_number: 'EXP-1', title: 'Taxi', amount: 42, currency: 'USD', kind: 'claim', advance_id: null } as never;
beforeEach(() => { h.transition.mockReset(); h.toast.mockReset(); });
it('rejects with a reason and advances only after the existing transition succeeds', async () => {
  h.transition.mockResolvedValue(undefined);
  const onDecided = vi.fn(() => 'Next purchase');
  render(<ExpenseDecisionBar claim={claim} actions={['approve', 'reject']} advanceOutstanding={null} onDecided={onDecided} />);
  await userEvent.click(screen.getByRole('button', { name: /^reject$/i }));
  const dialog = screen.getByRole('alertdialog');
  await userEvent.type(within(dialog).getByRole('textbox'), 'Please attach the receipt');
  await userEvent.click(within(dialog).getByRole('button', { name: /^reject$/i }));
  expect(h.transition).toHaveBeenCalledWith({ id: 'claim-1', to: 'Rejected', notes: 'Please attach the receipt' });
  expect(onDecided).toHaveBeenCalledOnce();
  expect(h.toast).toHaveBeenCalledWith(expect.any(String), expect.stringContaining('Next purchase'), 'success');
});
it('keeps the rejection dialog open and does not advance when the transition fails', async () => {
  h.transition.mockRejectedValue(new Error('Failed'));
  const onDecided = vi.fn();
  render(<ExpenseDecisionBar claim={claim} actions={['approve', 'reject']} advanceOutstanding={null} onDecided={onDecided} />);
  await userEvent.click(screen.getByRole('button', { name: /^reject$/i }));
  const dialog = screen.getByRole('alertdialog');
  await userEvent.type(within(dialog).getByRole('textbox'), 'Please attach the receipt');
  await userEvent.click(within(dialog).getByRole('button', { name: /^reject$/i }));
  expect(onDecided).not.toHaveBeenCalled();
  expect(screen.getByRole('alertdialog')).toBeInTheDocument();
});
it('closes a staged decision when its evidence becomes unavailable', async () => {
  const view = render(<ExpenseDecisionBar claim={claim} actions={['approve', 'reject']} advanceOutstanding={null} />);
  await userEvent.click(screen.getByRole('button', { name: /^reject$/i }));
  expect(screen.getByRole('alertdialog')).toBeInTheDocument();
  view.rerender(<ExpenseDecisionBar claim={claim} actions={['approve', 'reject']} advanceOutstanding={null} decisionDisabled />);
  expect(screen.queryByRole('alertdialog')).toBeNull();
  expect(h.transition).not.toHaveBeenCalled();
});
it('closes a staged decision when the queue source fails', async () => {
  const Harness = ({ blocked }: { blocked: boolean }) => {
    const [target, setTarget] = React.useState<HTMLDivElement | null>(null);
    return <DecisionBarProvider target={target} blocked={blocked}>
      <ExpenseDecisionBar claim={claim} actions={['approve', 'reject']} advanceOutstanding={null} />
      <div ref={setTarget} />
    </DecisionBarProvider>;
  };
  const view = render(<Harness blocked={false} />);
  await userEvent.click(screen.getByRole('button', { name: /^reject$/i }));
  expect(screen.getByRole('alertdialog')).toBeInTheDocument();
  view.rerender(<Harness blocked />);
  expect(screen.queryByRole('alertdialog')).toBeNull();
  expect(h.transition).not.toHaveBeenCalled();
});
it('places the rejection in the shared decision bar and submits its reason', async () => {
  h.transition.mockResolvedValue(undefined);
  const Harness = () => {
    const [target, setTarget] = React.useState<HTMLDivElement | null>(null);
    return <DecisionBarProvider target={target}>
      <section aria-label="Claim evidence"><ExpenseDecisionBar claim={claim} actions={['approve', 'reject']} advanceOutstanding={null} /></section>
      <div ref={setTarget} role="region" aria-label="Decision bar" />
    </DecisionBarProvider>;
  };
  render(<Harness />);
  const bar = within(screen.getByRole('region', { name: 'Decision bar' }));
  expect(within(screen.getByRole('region', { name: 'Claim evidence' })).queryByRole('button', { name: /^reject$/i })).toBeNull();
  await userEvent.click(bar.getByRole('button', { name: /^reject$/i }));
  const dialog = screen.getByRole('alertdialog');
  await userEvent.type(within(dialog).getByRole('textbox'), 'Please attach the receipt');
  await userEvent.click(within(dialog).getByRole('button', { name: /^reject$/i }));
  expect(h.transition).toHaveBeenCalledWith({ id: 'claim-1', to: 'Rejected', notes: 'Please attach the receipt' });
});
