import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { AppError } from '@/src/lib/appError';
import type { BoqItemRow } from '@/src/lib/db/progressBilling';
import ProgressAssessmentModal from './ProgressAssessmentModal';

// #3797 REQ-01/REQ-02: the form sends the lines it opened, and a refused older copy keeps what the person typed.
const boq = [
  { id: 'b1', item_code: 'SURVEY', description: 'Route survey', unit: 'km', earning_basis: 'unit_rate' },
  { id: 'b2', item_code: 'STATION', description: 'Station build', unit: 'unit', earning_basis: 'unit_rate' },
] as unknown as BoqItemRow[];

const open = (over: Partial<React.ComponentProps<typeof ProgressAssessmentModal>> = {}) => {
  const props = { boqItems: boq, assessedByBoqItem: { b1: 4 }, assessmentMonth: '2026-09-01' as string | null | undefined, defaultMonth: '2026-09',
    onClose: vi.fn(), onSave: vi.fn().mockResolvedValue(undefined), onError: vi.fn(), ...over };
  render(<MemoryRouter><ToastProvider><ProgressAssessmentModal {...props} /></ToastProvider></MemoryRouter>);
  return props;
};

describe('ProgressAssessmentModal — older copy', () => {
  it('sends the lines it opened with the save', async () => {
    const props = open();
    await userEvent.click(screen.getByRole('button', { name: /save progress/i }));
    await waitFor(() => expect(props.onSave).toHaveBeenCalled());
    expect(props.onSave).toHaveBeenCalledWith(expect.objectContaining({ month: '2026-09-01', expected: [{ boqItemId: 'b1', quantityToDate: 4 }] }));
  });

  it('opened on a month with no assessment yet, it expects no lines', async () => {
    const props = open({ assessmentMonth: '2026-08-01', defaultMonth: '2026-09' });
    await userEvent.click(screen.getByRole('button', { name: /save progress/i }));
    await waitFor(() => expect(props.onSave).toHaveBeenCalled());
    expect(props.onSave).toHaveBeenCalledWith(expect.objectContaining({ expected: [] }));
  });

  it('a refused older copy says the quantities changed, keeps the typed values and offers Reload', async () => {
    const onSave = vi.fn().mockRejectedValue(new AppError('PRG_STALE: the quantities of this month changed since they were opened', '40001'));
    const props = open({ onSave });
    const field = screen.getByLabelText(/SURVEY/);
    await userEvent.clear(field);
    await userEvent.type(field, '7');
    await userEvent.click(screen.getByRole('button', { name: /save progress/i }));
    expect(await screen.findByText(/changed since you opened them/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /reload/i })).toBeInTheDocument();
    expect(screen.getByLabelText(/SURVEY/)).toHaveValue('7');
    expect(props.onClose).not.toHaveBeenCalled();
  });
});

describe('ProgressAssessmentModal unsaved work (#2080)', () => {
  it('closes an untouched form on Escape without a question', async () => {
    const props = open();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it.each([/SURVEY/, /STATION/, /note/i])('asks before a change in %s is dropped', async (field) => {
    const props = open();
    await userEvent.type(screen.getByLabelText(field), '7');
    await userEvent.keyboard('{Escape}');
    expect(await screen.findByRole('alertdialog')).toBeInTheDocument();
    expect(props.onClose).not.toHaveBeenCalled();
  });
});
