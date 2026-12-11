import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const h = vi.hoisted(() => ({ save: vi.fn().mockResolvedValue(undefined) }));
vi.mock('@/src/hooks/useSafetyTargets', () => ({
  useSafetyTargets: () => ({ data: { workedMinutes: 1200, safeMinutes: 600, lostTimeIncidents: 0 }, isError: false, isPending: false }),
  useSetSafetyTargets: () => ({ mutateAsync: h.save, isPending: false }),
}));
vi.mock('@/src/components/blocks/Toast', async (importOriginal) => ({ ...await importOriginal<typeof import('@/src/components/blocks/Toast')>(), useToast: () => ({ toast: vi.fn() }) }));
import { SafetyTargets } from './SafetyLists';

describe('safety targets', () => {
  it('saves hours as minutes, preserves zero and clears an empty target', async () => {
    render(<SafetyTargets />);
    const user = userEvent.setup();
    await user.clear(screen.getByLabelText('Worked hours'));
    await user.type(screen.getByLabelText('Worked hours'), '12.5');
    await user.clear(screen.getByLabelText('Safe hours'));
    await user.type(screen.getByLabelText('Near misses'), '3');
    await user.click(screen.getByRole('button', { name: 'Save targets' }));
    expect(h.save).toHaveBeenCalledWith({ workedMinutes: 750, lostTimeIncidents: 0, nearMisses: 3 });
  });

  it('refuses a fractional count before saving', async () => {
    h.save.mockClear();
    render(<SafetyTargets />);
    const user = userEvent.setup();
    await user.type(screen.getByLabelText('Near misses'), '1.5');
    await user.click(screen.getByRole('button', { name: 'Save targets' }));
    expect(screen.getByText('Enter non-negative whole counts or hours in whole minutes.')).toBeInTheDocument();
    expect(screen.getByLabelText('Near misses')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText('Near misses')).toHaveAccessibleDescription('Enter non-negative whole counts or hours in whole minutes.');
    expect(h.save).not.toHaveBeenCalled();
  });
});
