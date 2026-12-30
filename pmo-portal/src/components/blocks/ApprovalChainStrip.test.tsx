import React from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApprovalChain } from '@/src/lib/approvals/approvalChain';

const h = vi.hoisted(() => ({ wide: true }));
vi.mock('@/src/hooks/useIsDesktop', () => ({ useIsDesktop: () => h.wide }));
import { ApprovalChainStrip } from './ApprovalChainStrip';

const day = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * day - 60_000).toISOString();
const waiting = (): ApprovalChain => ({
  finished: false, startedAt: ago(3), waitingSince: ago(3), steps: [
    { key: '1', title: 'Rudi Hartono', person: 'Rudi Hartono', sub: 'Site supervisor', state: 'approved', at: ago(2), note: 'Within the plan, go ahead.' },
    { key: '2', title: 'Maya Lestari', person: 'Maya Lestari', sub: 'Project manager', state: 'waiting', at: ago(2), note: null },
    { key: '3', title: 'Finance', person: null, sub: 'Finance check', state: 'later', at: null, note: null },
  ],
});

describe('ApprovalChainStrip', () => {
  beforeEach(() => { h.wide = true; });
  afterEach(() => vi.useRealTimers());

  it('shows each step with its person, its state in words and the total wait', () => {
    render(<ApprovalChainStrip chain={waiting()} />);
    const strip = screen.getByRole('region', { name: 'Approval chain' });
    expect(within(strip).getByText(/^Total waiting 3 days · since /)).toBeInTheDocument();
    const [done, current, later] = within(strip).getAllByRole('listitem');
    expect(done).toHaveTextContent(/Rudi Hartono.*Site supervisor.*Approved \d+ \w+/);
    expect(done).toHaveTextContent('“Within the plan, go ahead.”');
    expect(current).toHaveTextContent(/Maya Lestari.*Waiting 2 days/);
    expect(current).toHaveAttribute('aria-current', 'step');
    expect(later).toHaveTextContent(/Finance.*Not started/);
  });

  it('says under 1 day instead of 0 days', () => {
    render(<ApprovalChainStrip chain={{ ...waiting(), waitingSince: ago(0), steps: [{ ...waiting().steps[1], at: ago(0) }] }} />);
    expect(screen.getByRole('listitem')).toHaveTextContent('Waiting under 1 day');
    expect(screen.getByText(/^Total waiting under 1 day · since /)).toBeInTheDocument();
  });

  it('shows a returned step with its reason in full and no total', () => {
    const chain = waiting();
    chain.waitingSince = null;
    chain.steps[1] = { ...chain.steps[1], state: 'returned', at: ago(0), note: 'Split the order, one is out of budget.' };
    render(<ApprovalChainStrip chain={chain} />);
    const step = screen.getAllByRole('listitem')[1];
    expect(step).toHaveTextContent(/Returned \d+ \w+/);
    expect(within(step).getByText('“Split the order, one is out of budget.”')).not.toHaveClass('truncate');
    expect(screen.queryByText(/Total waiting/)).not.toBeInTheDocument();
  });

  it('folds to one line when everyone approved', () => {
    const chain: ApprovalChain = { finished: true, startedAt: ago(3), waitingSince: null, steps: [
      { key: 'r', title: 'Agus Pratama', person: 'Agus Pratama', sub: null, state: 'requested', at: ago(3), note: null },
      { key: '1', title: 'Rudi Hartono', person: 'Rudi Hartono', sub: 'A', state: 'approved', at: ago(2), note: null },
      { key: '2', title: 'Maya Lestari', person: 'Maya Lestari', sub: 'B', state: 'approved', at: ago(0), note: null },
    ] };
    render(<ApprovalChainStrip chain={chain} />);
    const strip = screen.getByRole('region', { name: 'Approval chain' });
    expect(strip).toHaveTextContent(/Approved by 2 people.*Rudi Hartono, Maya Lestari.*took 3 days/);
    expect(strip).not.toHaveTextContent('Agus');
    expect(within(strip).queryByRole('list')).not.toBeInTheDocument();
  });

  it('keeps the approver’s note under the folded line when one person approved', () => {
    render(<ApprovalChainStrip chain={{ finished: true, startedAt: ago(0), waitingSince: null, steps: [{ ...waiting().steps[0], at: ago(0) }] }} />);
    expect(screen.getByRole('region')).toHaveTextContent(/Approved by 1 person.*took under 1 day.*“Within the plan, go ahead.”/);
  });

  it('is one line with All steps on a phone', async () => {
    h.wide = false;
    render(<ApprovalChainStrip chain={waiting()} />);
    expect(screen.getByText('Step 2 of 3 · Maya Lestari · waiting 2 days')).toBeInTheDocument();
    const list = screen.getByRole('region').querySelector('details')!;
    expect(list.open).toBe(false);
    await userEvent.click(screen.getByText('All steps'));
    expect(list.open).toBe(true);
    expect(within(list).getAllByRole('listitem')).toHaveLength(3);
  });

  it('holds its place while it loads and offers a retry when the read failed', async () => {
    const onRetry = vi.fn();
    const { rerender, container } = render(<ApprovalChainStrip chain={null} state="loading" />);
    expect(container.querySelector('[data-slot="skeleton"]')).toBeInTheDocument();
    rerender(<ApprovalChainStrip chain={null} state="error" onRetry={onRetry} />);
    expect(screen.getByText('The approval steps could not be loaded.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onRetry).toHaveBeenCalledOnce();
    rerender(<ApprovalChainStrip chain={null} />);
    expect(container).toBeEmptyDOMElement();
  });
});
