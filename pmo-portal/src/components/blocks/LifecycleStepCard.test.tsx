import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { LifecycleStepCard } from './LifecycleStepper';

describe('LifecycleStepCard', () => {
  it('identifies the current step and retains its actions', () => {
    render(<LifecycleStepCard current aria-label="Construction"><button>Edit progress</button></LifecycleStepCard>);
    const step = screen.getByRole('region', { name: 'Construction' });
    expect(step).toHaveAttribute('aria-current', 'step');
    expect(step).toContainElement(screen.getByRole('button', { name: 'Edit progress' }));
  });
});
