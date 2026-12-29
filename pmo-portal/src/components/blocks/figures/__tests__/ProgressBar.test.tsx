import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ProgressBar } from '../ProgressBar';

describe('ProgressBar', () => {
  it('exposes progressbar role + aria values', () => {
    render(<ProgressBar aria-label="Used" value={62} />);
    const bar = screen.getByRole('progressbar', { name: 'Used' });
    expect(bar).toHaveAttribute('aria-valuenow', '62');
    expect(bar).toHaveAttribute('aria-valuemin', '0');
    expect(bar).toHaveAttribute('aria-valuemax', '100');
    expect(bar).toHaveAttribute('aria-valuetext', '62%');
  });

  it('#2086: the type refuses a bar with no name', () => {
    // @ts-expect-error aria-label is required, so an unnamed progressbar cannot be written
    render(<ProgressBar value={62} />);
    expect(screen.getByRole('progressbar')).toBeInTheDocument();
  });

  it('fill width equals the percent', () => {
    render(<ProgressBar aria-label="Used" value={62} />);
    const fill = screen.getByTestId('progress-fill');
    expect(fill.style.width).toBe('62%');
  });

  it('AC-W6-H8: tone bands — >=90 destructive, >=70 warning, else success (at-risk red is unambiguous)', () => {
    const { rerender } = render(<ProgressBar aria-label="Used" value={69} />);
    expect(screen.getByTestId('progress-fill').className).toContain('bg-success');
    rerender(<ProgressBar aria-label="Used" value={70} />);
    expect(screen.getByTestId('progress-fill').className).toContain('bg-warning');
    rerender(<ProgressBar aria-label="Used" value={89} />);
    expect(screen.getByTestId('progress-fill').className).toContain('bg-warning');
    rerender(<ProgressBar aria-label="Used" value={90} />);
    expect(screen.getByTestId('progress-fill').className).toContain('bg-destructive');
    rerender(<ProgressBar aria-label="Used" value={100} />);
    expect(screen.getByTestId('progress-fill').className).toContain('bg-destructive');
  });

  it('clamps >100 and fills destructive (over-budget signal)', () => {
    render(<ProgressBar aria-label="Used" value={140} />);
    const fill = screen.getByTestId('progress-fill');
    expect(fill.style.width).toBe('100%');
    expect(fill.className).toContain('bg-destructive');
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '100');
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuetext', '140%');
  });

  it('renders a trailing tabular value when showValue', () => {
    render(<ProgressBar aria-label="Used" value={62} showValue />);
    const v = screen.getByText('62%');
    expect(v.className).toContain('tabular');
  });
});
