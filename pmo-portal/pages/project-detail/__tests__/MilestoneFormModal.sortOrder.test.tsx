import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import { ToastProvider } from '@/src/components/blocks/Toast';
import MilestoneFormModal from '../MilestoneFormModal';

describe('MilestoneFormModal: a position that is not a whole number', () => {
  it('keeps Create on; a press shows the message at the field, focuses it and sends nothing', async () => {
    const onCreate = vi.fn().mockResolvedValue(undefined);
    render(<ToastProvider><MilestoneFormModal milestone={null} onClose={vi.fn()} onCreate={onCreate} onUpdate={vi.fn()} onError={vi.fn()} /></ToastProvider>);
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
});
