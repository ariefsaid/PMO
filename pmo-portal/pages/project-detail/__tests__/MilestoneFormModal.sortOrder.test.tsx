import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { openingFocusDone } from '@/test/openingFocus';
import React from 'react';
import { ToastProvider } from '@/src/components/blocks/Toast';
import MilestoneFormModal from '../MilestoneFormModal';

describe('MilestoneFormModal: a position that is not a whole number', () => {
  it('keeps Create on; a press shows the message at the field, focuses it and sends nothing', async () => {
    const onCreate = vi.fn().mockResolvedValue(undefined);
    render(<ToastProvider><MilestoneFormModal milestone={null} onClose={vi.fn()} onCreate={onCreate} onUpdate={vi.fn()} onError={vi.fn()} /></ToastProvider>);
    await openingFocusDone();
    fireEvent.change(screen.getByLabelText(/Phase name/i), { target: { value: 'Engineering' } });
    const position = screen.getByLabelText(/Position/i);
    fireEvent.change(position, { target: { value: '1.5' } });
    const create = screen.getByRole('button', { name: /Create phase/i });
    expect(create).toBeEnabled();
    fireEvent.click(create);
    expect(onCreate).not.toHaveBeenCalled();
    expect((await screen.findAllByText('Position must be a whole number.')).length).toBeGreaterThan(0);
    await waitFor(() => expect(position).toHaveFocus());
  });

  it('refuses a number the browser cannot read, so the progress override is not cleared', () => {
    const onUpdate = vi.fn().mockResolvedValue(undefined);
    const milestone = { id: 'm1', name: 'Engineering', sort_order: 1, target_date: null, weight: 1, input_pct: 40 } as React.ComponentProps<typeof MilestoneFormModal>['milestone'];
    render(<ToastProvider><MilestoneFormModal milestone={milestone} onClose={vi.fn()} onCreate={vi.fn()} onUpdate={onUpdate} onError={vi.fn()} /></ToastProvider>);
    const override = screen.getByLabelText(/Progress override/i) as HTMLInputElement;
    fireEvent.change(override, { target: { value: '' } });
    // The browser reports "5-" as an empty value with badInput set. jsdom does not.
    Object.defineProperty(override, 'validity', { value: { badInput: true } });
    const report = vi.spyOn(override, 'reportValidity').mockReturnValue(false);
    fireEvent.click(screen.getByRole('button', { name: /Save phase/i }));
    expect(report).toHaveBeenCalled();
    expect(onUpdate).not.toHaveBeenCalled();
  });
});
