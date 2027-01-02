import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { LifecycleStepper } from './LifecycleStepper';

const steps = [
  { label: 'Project approval', state: 'done' as const, stateText: 'done', detail: 'Ada, 3 Nov' },
  { label: 'Document check', state: 'waiting' as const, stateText: 'waiting', detail: 'Waiting for you since 3 Nov' },
  { label: 'Tax check', state: 'waiting' as const, stateText: 'waiting', detail: 'Waiting for Ben since 3 Nov' },
  { label: 'Payment', state: 'upcoming' as const, detail: 'Not started' },
];

describe('LifecycleStepper cells', () => {
  it('draws one cell for each step, and two steps can wait at the same time', () => {
    render(<LifecycleStepper variant="cells" steps={steps} aria-label="Steps" />);
    const cells = within(screen.getByRole('list', { name: 'Steps' })).getAllByRole('listitem');
    expect(cells.map((cell) => cell.textContent)).toEqual(['Project approvalAda, 3 Nov', 'Document checkWaiting for you since 3 Nov', 'Tax checkWaiting for Ben since 3 Nov', 'PaymentNot started']);
    expect(cells.filter((cell) => cell.getAttribute('aria-current') === 'step')).toHaveLength(2);
    expect(cells[1]).toHaveClass('bg-waiting-surface');
    expect(cells[0]).not.toHaveClass('bg-waiting-surface');
  });
  it('says each state in words for a screen reader, beside its mark', () => {
    render(<LifecycleStepper variant="cells" steps={steps} aria-label="Steps" />);
    expect(screen.getByRole('listitem', { name: 'Document check: waiting. Waiting for you since 3 Nov' })).toBeInTheDocument();
    expect(screen.getByRole('listitem', { name: 'Payment: upcoming. Not started' })).toBeInTheDocument();
  });
  it('does not scroll sideways: the steps stack on a phone', () => {
    render(<LifecycleStepper variant="cells" steps={steps} aria-label="Steps" />);
    expect(screen.queryByTestId('stepper-scroll-container')).not.toBeInTheDocument();
  });
});
