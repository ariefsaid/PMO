import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import React from 'react';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { findToastAnnouncement } from '@/src/components/ui/__tests__/toastTestQueries';
import type { MilestoneWithProgress } from '@/src/lib/db/milestones';

const updateSpy = vi.fn().mockResolvedValue(undefined);
const milestoneMutations = {
  create: { mutateAsync: vi.fn(), isPending: false },
  update: { mutateAsync: updateSpy, isPending: false },
  remove: { mutateAsync: vi.fn(), isPending: false },
  setTaskMilestone: { mutateAsync: vi.fn(), isPending: false },
};

const milestone: MilestoneWithProgress = {
  id: 'm1',
  project_id: 'p1',
  name: 'Engineering design',
  sort_order: 0,
  target_date: null,
  weight: 1,
  input_pct: 75,
  task_count: 5,
  calculated_pct: 60,
  effective_pct: 75,
};

const secondMilestone: MilestoneWithProgress = {
  id: 'm2',
  project_id: 'p1',
  name: 'Procurement',
  sort_order: 1,
  target_date: null,
  weight: 1,
  input_pct: null,
  task_count: 0,
  calculated_pct: null,
  effective_pct: 0,
};

const milestoneState = {
  data: [milestone, secondMilestone] as MilestoneWithProgress[],
  isPending: false,
  isError: false,
  refetch: vi.fn(),
};

vi.mock('@/src/hooks/useMilestones', () => ({
  useMilestones: () => milestoneState,
  useMilestoneMutations: () => milestoneMutations,
}));

let mockRole = 'Project Manager';
vi.mock('@/src/auth/impersonation', () => ({
  useEffectiveRole: () => ({ realRole: mockRole, effectiveRole: mockRole }),
}));
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'u1', org_id: 'org-1' }, role: mockRole }),
}));

import MilestoneStrip from '../MilestoneStrip';

const render$ = () =>
  render(
    <MemoryRouter>
      <ToastProvider>
        <MilestoneStrip projectId="p1" />
      </ToastProvider>
    </MemoryRouter>,
  );

const openEdit = async () => {
  fireEvent.click(screen.getByRole('button', { name: 'Edit progress for Engineering design' }));
  return screen.findByLabelText('Edit progress override');
};

describe('MilestoneStrip inline input-% edit (AC-DEL-012)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    updateSpy.mockResolvedValue(undefined);
    milestoneState.data = [milestone, secondMilestone];
    milestoneState.isPending = false;
    milestoneState.isError = false;
    mockRole = 'Project Manager';
  });

  it('AC-DEL-012: PM viewer — every phase exposes an "Edit progress" affordance and clicking one reveals the token input', async () => {
    render$();

    expect(screen.getAllByRole('button', { name: /Edit progress/i })).toHaveLength(2);
    const inputEl = await openEdit();
    expect(inputEl).toHaveAttribute('type', 'number');
    expect(inputEl).toHaveAttribute('min', '0');
    expect(inputEl).toHaveAttribute('max', '100');
  });

  it('AC-DEL-012: Engineer viewer — no phase exposes an "Edit progress" affordance', () => {
    mockRole = 'Engineer';
    render$();
    expect(screen.queryByRole('button', { name: /Edit progress/i })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Edit progress override')).not.toBeInTheDocument();
  });

  it('Saving calls update.mutateAsync with { input_pct }', async () => {
    render$();
    const inputEl = await openEdit();
    fireEvent.change(inputEl, { target: { value: '80' } });
    fireEvent.click(screen.getByRole('button', { name: /save/i }));
    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith({ id: 'm1', patch: { input_pct: 80 } });
    });
  });

  it('Blanking the input field clears input_pct (sends null)', async () => {
    render$();
    const inputEl = await openEdit();
    fireEvent.change(inputEl, { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: /save/i }));
    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith({ id: 'm1', patch: { input_pct: null } });
    });
  });

  it('entering a value > 100 shows an error and does NOT call the mutation', async () => {
    render$();
    const inputEl = await openEdit();
    fireEvent.change(inputEl, { target: { value: '101' } });
    fireEvent.click(screen.getByRole('button', { name: /save/i }));
    await waitFor(() => {
      expect(screen.getByText(/between 0 and 100/i)).toBeInTheDocument();
    });
    expect(updateSpy).not.toHaveBeenCalled();
  });

  it('entering a value < 0 shows an error and does NOT call the mutation', async () => {
    render$();
    const inputEl = await openEdit();
    fireEvent.change(inputEl, { target: { value: '-5' } });
    fireEvent.click(screen.getByRole('button', { name: /save/i }));
    await waitFor(() => {
      expect(screen.getByText(/between 0 and 100/i)).toBeInTheDocument();
    });
    expect(updateSpy).not.toHaveBeenCalled();
  });

  it('pressing Enter commits the edit', async () => {
    render$();
    const inputEl = await openEdit();
    fireEvent.change(inputEl, { target: { value: '55' } });
    fireEvent.keyDown(inputEl, { key: 'Enter' });
    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith({ id: 'm1', patch: { input_pct: 55 } });
    });
  });

  it('pressing Esc cancels the edit', async () => {
    render$();
    const inputEl = await openEdit();
    fireEvent.change(inputEl, { target: { value: '55' } });
    fireEvent.keyDown(inputEl, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByLabelText('Edit progress override')).not.toBeInTheDocument();
    });
    expect(updateSpy).not.toHaveBeenCalled();
  });

  it('blur commits the edit', async () => {
    render$();
    const inputEl = await openEdit();
    fireEvent.change(inputEl, { target: { value: '42' } });
    fireEvent.blur(inputEl);
    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith({ id: 'm1', patch: { input_pct: 42 } });
    });
  });

  it('C1: clicking Cancel does NOT mutate (blur-save suppressed by mouseDown preventDefault)', async () => {
    render$();
    const inputEl = await openEdit();
    fireEvent.change(inputEl, { target: { value: '99' } });
    // Click Cancel — mouseDown on the button prevents the input's blur-save,
    // then click triggers cancelEdit.
    const cancelBtn = screen.getByRole('button', { name: /cancel/i });
    fireEvent.mouseDown(cancelBtn);
    fireEvent.click(cancelBtn);
    await waitFor(() => {
      expect(screen.queryByLabelText('Edit progress override')).not.toBeInTheDocument();
    });
    expect(updateSpy).not.toHaveBeenCalled();
  });

  it('C1: clicking Save mutates exactly once (no double-fire from blur+click)', async () => {
    render$();
    const inputEl = await openEdit();
    fireEvent.change(inputEl, { target: { value: '42' } });
    // Click Save — both blur and click fire, but the handler must save exactly once.
    const saveBtn = screen.getByRole('button', { name: /save/i });
    // Simulate the natural sequence: focus stays on input, then click on Save
    // first blurs the input, then clicks the button.
    fireEvent.blur(inputEl);
    fireEvent.click(saveBtn);
    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalled();
    });
    expect(updateSpy).toHaveBeenCalledTimes(1);
    expect(updateSpy).toHaveBeenCalledWith({ id: 'm1', patch: { input_pct: 42 } });
  });

  it('success path: saving shows "Progress updated" success toast with milestone name', async () => {
    render$();
    const inputEl = await openEdit();
    fireEvent.change(inputEl, { target: { value: '85' } });
    fireEvent.click(screen.getByRole('button', { name: /save/i }));
    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith({ id: 'm1', patch: { input_pct: 85 } });
    });
    const toast = await findToastAnnouncement('status', /Progress updated/);
    expect(toast).toHaveTextContent(/Progress updated/);
    expect(toast).toHaveTextContent(/Engineering design/);
  });

  it('error path: mutation rejection shows warning toast with classified error and retains draft for retry (PGB-016)', async () => {
    updateSpy.mockRejectedValue(new Error('Network error'));
    render$();
    const inputEl = await openEdit();
    fireEvent.change(inputEl, { target: { value: '90' } });
    fireEvent.click(screen.getByRole('button', { name: /save/i }));
    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith({ id: 'm1', patch: { input_pct: 90 } });
    });
    const toast = await findToastAnnouncement('alert', /Update failed/);
    expect(toast).toHaveTextContent(/Update failed/);
    expect(toast).toHaveTextContent(/Network error/);

    // PGB-016: Editor remains open with draft preserved and persistent error displayed
    expect(screen.getByLabelText('Edit progress override')).toBeInTheDocument();
    expect((screen.getByLabelText('Edit progress override') as HTMLInputElement).value).toBe('90');
    expect(screen.getByText('Update failed: Network error')).toBeInTheDocument();

    // User can retry saving
    updateSpy.mockResolvedValueOnce(undefined);
    fireEvent.click(screen.getByRole('button', { name: /save/i }));
    await waitFor(() => {
      expect(screen.queryByLabelText('Edit progress override')).not.toBeInTheDocument();
    });
  });

  it('PGB-009: opening inline edit preserves fractional input_pct without rounding', async () => {
    milestoneState.data = [
      { ...milestone, input_pct: 33.33 },
      secondMilestone,
    ];
    render$();
    const inputEl = (await openEdit()) as HTMLInputElement;
    expect(inputEl.value).toBe('33.33');
  });
});

describe('MilestoneStrip progress edit by keyboard (#2084, #2082)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    updateSpy.mockResolvedValue(undefined);
    milestoneState.data = [milestone, secondMilestone];
    mockRole = 'Project Manager';
  });

  it('Tab to Cancel and Enter keeps the saved value', async () => {
    const user = userEvent.setup();
    render$();
    const input = await openEdit();
    await user.clear(input);
    await user.type(input, '42');
    await user.tab();
    expect(screen.getByRole('button', { name: 'Save' })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(screen.queryByLabelText('Edit progress override')).not.toBeInTheDocument();
    expect(updateSpy).not.toHaveBeenCalled();
  });

  it('Tab to Save and Enter saves once', async () => {
    const user = userEvent.setup();
    render$();
    const input = await openEdit();
    await user.clear(input);
    await user.type(input, '42');
    await user.tab();
    await user.keyboard('{Enter}');
    await waitFor(() => expect(screen.queryByLabelText('Edit progress override')).not.toBeInTheDocument());
    expect(updateSpy).toHaveBeenCalledTimes(1);
  });

  it('a refused value is announced, tied to the field, and Save moves focus to it', async () => {
    const user = userEvent.setup();
    render$();
    const input = await openEdit();
    await user.clear(input);
    await user.type(input, '101');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect((await screen.findByText('Progress must be between 0 and 100')).closest('[role="alert"]')).not.toBeNull();
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAccessibleDescription('Progress must be between 0 and 100');
    await waitFor(() => expect(input).toHaveFocus());
  });

  it('leaving the editor with a refused value shows the error but does not pull focus back', async () => {
    render$();
    const input = await openEdit();
    fireEvent.change(input, { target: { value: '101' } });
    const outside = screen.getByRole('button', { name: 'Edit progress for Procurement' });
    act(() => outside.focus());
    expect((await screen.findByText('Progress must be between 0 and 100')).closest('[role="alert"]')).not.toBeNull();
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(outside).toHaveFocus();
  });
});
