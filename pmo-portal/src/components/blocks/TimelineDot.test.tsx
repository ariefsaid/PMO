import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { TimelineDot } from './ActivityTimeline';

describe('TimelineDot', () => {
  it('keeps decorative status and history markers hidden from assistive technology', () => {
    const { container } = render(<><TimelineDot placement="status" state="future" /><TimelineDot placement="history" state="current" /></>);
    expect(screen.queryByRole('img')).toBeNull();
    expect(container.children[0]).toHaveAttribute('aria-hidden', 'true');
    expect(container.children[0]).toHaveClass('border-muted-foreground', 'bg-card');
    expect(container.children[1]).toHaveClass('border-primary', 'bg-background');
  });
});
