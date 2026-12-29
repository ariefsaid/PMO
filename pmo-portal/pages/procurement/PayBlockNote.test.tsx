import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PayBlockNote } from './PayBlockNote';

const setup = (props: Partial<React.ComponentProps<typeof PayBlockNote>>) => {
  const onFill = vi.fn(); const onView = vi.fn(); const onRetry = vi.fn();
  render(<PayBlockNote block={null} readFailed={false} billLabel="VI-0231" canFill onFill={onFill} onView={onView} onRetry={onRetry} {...props} />);
  return { onFill, onView, onRetry };
};

describe('PayBlockNote (#3864)', () => {
  it('a bill with no lines says so and offers to fill them and to view the match', async () => {
    const { onFill, onView } = setup({ block: { kind: 'noLines', billId: 'b1', reasons: ['no_lines'] } });
    expect(screen.getByText('Payment cannot be recorded yet. The lines of bill VI-0231 are not filled, so the bill cannot be matched to the order.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Fill bill lines' }));
    await userEvent.click(screen.getByRole('button', { name: 'View match' }));
    expect(onFill).toHaveBeenCalledTimes(1);
    expect(onView).toHaveBeenCalledTimes(1);
  });
  it('a person who may not edit bill lines is not offered the fill action', () => {
    setup({ block: { kind: 'noLines', billId: 'b1', reasons: ['no_lines'] }, canFill: false });
    expect(screen.queryByRole('button', { name: 'Fill bill lines' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'View match' })).toBeInTheDocument();
  });
  it('another reason names that reason in the drawer\'s words and offers only the match', () => {
    setup({ block: { kind: 'held', billId: 'b1', reasons: ['amount_mismatch', 'over_received'] } });
    expect(screen.getByText('Payment cannot be recorded yet. Bill amount differs from its lines · Billed more than received')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Fill bill lines' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'View match' })).toBeInTheDocument();
  });
  it('a failed match read says so quietly and retries', async () => {
    const { onRetry } = setup({ readFailed: true });
    expect(screen.getByText(/could not be read/i)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
  it('shows nothing with no block and no failure', () => {
    const { container } = render(<PayBlockNote block={null} readFailed={false} billLabel="x" canFill onFill={vi.fn()} onView={vi.fn()} onRetry={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });
});
