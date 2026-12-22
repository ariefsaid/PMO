import React, { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { DecisionOutcomeBanner } from './DecisionOutcomeBanner';
import { DecisionOutcomeCtx, useDecisionSuccess, type DecisionOutcome } from './decisionOutcomeContext';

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
