import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Badge } from './StatusPill';

describe('attention badge', () => {
  it('keeps a focusable count for its explanation', () => {
    render(<Badge attention tabIndex={0}>4</Badge>);
    const badge = screen.getByText('4');
    badge.focus();
    expect(badge).toHaveFocus();
    expect(badge).toHaveClass('bg-card', 'text-warning-foreground');
  });
});
