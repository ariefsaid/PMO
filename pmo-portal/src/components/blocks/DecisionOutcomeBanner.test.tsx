import React, { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { DecisionOutcomeBanner } from './DecisionOutcomeBanner';
import { DecisionOutcomeCtx, useDecisionSuccess, useQueueReasonCopy, type DecisionOutcome } from './decisionOutcomeContext';
import { ReasonDialog } from '@/src/components/blocks/dialogs';

const Decide = () => { const ok = useDecisionSuccess(); return <button onClick={() => ok('Procurement approved', 'P25 has been approved. Next: P26')}>decide</button>; };

it('inside a queue the one message is an announced banner naming the item and the next one, with no toast', () => {
  const Harness = () => {
    const [outcome, setOutcome] = useState<DecisionOutcome | null>(null);
    return <ToastProvider><DecisionOutcomeCtx.Provider value={(o) => setOutcome({ ...o, id: 1 })}><Decide /></DecisionOutcomeCtx.Provider>
      <DecisionOutcomeBanner outcome={outcome} onDismiss={() => setOutcome(null)} /></ToastProvider>;
  };
  render(<Harness />);
  fireEvent.click(screen.getByRole('button', { name: 'decide' }));
  const banner = screen.getByTestId('decision-outcome');
  expect(banner).toHaveTextContent('Procurement approved. P25 has been approved. Next: P26');
  expect(screen.getAllByText('Procurement approved')).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
  expect(screen.queryByTestId('decision-outcome')).toBeNull();
});

it('outside a queue the message stays a toast', () => {
  render(<ToastProvider><Decide /></ToastProvider>);
  fireEvent.click(screen.getByRole('button', { name: 'decide' }));
  expect(screen.queryByTestId('decision-outcome')).toBeNull();
  expect(screen.getByText('Procurement approved')).toBeInTheDocument();
});

it('a bulk result with failures is an announced alert banner that keeps the failed names', () => {
  const Bulk = () => { const ok = useDecisionSuccess(); return <button onClick={() => ok('Partially approved', '1 approved, 1 failed. Could not approve: P26', 'warning')}>bulk</button>; };
  const Harness = () => {
    const [outcome, setOutcome] = useState<DecisionOutcome | null>(null);
    return <ToastProvider><DecisionOutcomeCtx.Provider value={(o) => setOutcome({ ...o, id: 1 })}><Bulk /></DecisionOutcomeCtx.Provider>
      <DecisionOutcomeBanner outcome={outcome} onDismiss={() => setOutcome(null)} /></ToastProvider>;
  };
  render(<Harness />);
  fireEvent.click(screen.getByRole('button', { name: 'bulk' }));
  expect(screen.getByTestId('decision-outcome')).toHaveAttribute('role', 'alert');
  expect(screen.getByTestId('decision-outcome')).toHaveTextContent('Partially approved. 1 approved, 1 failed. Could not approve: P26');
});

it('inside the queue the reason dialog names the item and hints that the requester reads it; outside it keeps its own words', () => {
  const Ask = ({ kind, name }: { kind: 'return' | 'reject'; name: string }) => {
    const copy = useQueueReasonCopy(kind, name);
    return <ReasonDialog open kind={kind} subject="purchase request" {...copy} onConfirm={vi.fn()} onCancel={vi.fn()} />;
  };
  const inQueue = render(<ToastProvider><DecisionOutcomeCtx.Provider value={() => undefined}><Ask kind="return" name="Safety Equipment & PPE" /></DecisionOutcomeCtx.Provider></ToastProvider>);
  expect(screen.getByRole('dialog', { name: 'Return Safety Equipment & PPE' })).toBeInTheDocument();
  expect(screen.getByLabelText(/Reason for returning/)).toHaveAttribute('placeholder', 'The requester will read this reason.');
  inQueue.unmount();
  render(<ToastProvider><Ask kind="reject" name="Site survey" /></ToastProvider>);
  expect(screen.getByText('Reject purchase request')).toBeInTheDocument();
  expect(screen.getByLabelText(/Reason for rejecting/)).not.toHaveAttribute('placeholder');
});

it('shows a second button only when an action is given, and moves the focus to it once per outcome', () => {
  const onClick = vi.fn();
  const outcome: DecisionOutcome = { headline: 'Procurement approved', id: 1 };
  const action = { label: 'Open next', ariaLabel: 'Open next: Rebar', onClick };
  const view = render(<DecisionOutcomeBanner outcome={outcome} onDismiss={vi.fn()} />);
  expect(screen.getAllByRole('button')).toHaveLength(1);
  expect(document.body).toHaveFocus();

  view.rerender(<DecisionOutcomeBanner outcome={{ ...outcome, id: 2 }} action={action} onDismiss={vi.fn()} />);
  const open = screen.getByRole('button', { name: 'Open next: Rebar' });
  expect(open).toHaveTextContent('Open next');
  expect(open).toHaveFocus();
  expect(open.className).toMatch(/max-sm:min-h-11/);
  fireEvent.click(open);
  expect(onClick).toHaveBeenCalledTimes(1);

  // The same line drawn again does not take the focus back.
  const dismiss = screen.getByRole('button', { name: 'Dismiss' });
  dismiss.focus();
  view.rerender(<DecisionOutcomeBanner outcome={{ ...outcome, id: 2 }} action={{ ...action }} onDismiss={vi.fn()} />);
  expect(dismiss).toHaveFocus();
});
