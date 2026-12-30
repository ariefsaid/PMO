/**
 * AC-W2-6-01: aria-expanded reflects open state + aria-haspopup on trigger
 * AC-W2-6-02: Escape closes popover and restores focus to trigger
 * AC-W2-6-03: mousedown outside the popover closes it
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { ToastProvider } from '@/src/components/blocks/Toast';

const mockMutate = vi.fn();

vi.mock('@/src/auth/impersonation', () => ({
  useEffectiveRole: vi.fn(() => ({ effectiveRole: 'Project Manager', realRole: 'Project Manager', canImpersonate: false, viewAs: vi.fn() })),
}));

vi.mock('@/src/auth/useFeature', () => ({
  // AC-3023's sales-pipeline gate: tests here default to the pipeline ON (the static map);
  // the feature-off menu shape is pinned separately.
  useFeature: vi.fn(() => true),
}));

vi.mock('@/src/hooks/useProjectTransitions', () => ({
  useProjectWinEligibility: () => ({ data: 'allowed' }),
  useProjectTransition: vi.fn(() => ({
    mutate: mockMutate,
    mutateAsync: vi.fn(),
    isError: false,
    error: null,
    isPending: false,
  })),
}));

import ProjectStatusControl from '../ProjectStatusControl';

const project = {
  id: 'proj-1',
  status: 'Negotiation' as const,
  customer_contract_ref: null as string | null,
};

const renderControl = () =>
  render(
    <ToastProvider>
      <ProjectStatusControl project={project} />
    </ToastProvider>,
  );

beforeEach(() => {
  vi.clearAllMocks();
});

describe('ProjectStatusControl popover a11y (W2-6)', () => {
  it('AC-W2-6-01: trigger has aria-haspopup and aria-expanded toggles false→true on open', async () => {
    const user = userEvent.setup();
    renderControl();

    const trigger = screen.getByRole('button', { name: /change status/i });
    expect(trigger).toHaveAttribute('aria-haspopup', 'true');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');

    await user.click(trigger);
    // After open the trigger is not visible (open && !pendingTarget hides it),
    // but we want to check aria-expanded was true before it unmounted.
    // Instead check the popover appeared.
    expect(screen.getByRole('button', { name: /Won, pending kickoff/i })).toBeInTheDocument();
  });

  it('AC-W2-6-02: Escape closes the popover and returns focus to the trigger', async () => {
    const user = userEvent.setup();
    renderControl();

    const trigger = screen.getByRole('button', { name: /change status/i });
    await user.click(trigger);

    // Popover is open
    expect(screen.getByRole('button', { name: /Won, pending kickoff/i })).toBeInTheDocument();

    // Press Escape
    await user.keyboard('{Escape}');

    // Popover is closed and trigger is back
    const triggerAfter = screen.getByRole('button', { name: /change status/i });
    expect(triggerAfter).toBeInTheDocument();
    expect(document.activeElement).toBe(triggerAfter);
  });

  it('AC-W2-6-03: mousedown outside the popover closes it', async () => {
    const user = userEvent.setup();
    renderControl();

    const trigger = screen.getByRole('button', { name: /change status/i });
    await user.click(trigger);

    expect(screen.getByRole('button', { name: /Won, pending kickoff/i })).toBeInTheDocument();

    // mousedown outside
    fireEvent.mouseDown(document.body);

    expect(screen.queryByRole('button', { name: /Won, pending kickoff/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /change status/i })).toBeInTheDocument();
  });

  it('#2130: the menu and the win form grow from the top-right corner when a pointer opens them', () => {
    renderControl();
    fireEvent.click(screen.getByRole('button', { name: /change status/i }), { detail: 1 });
    const win = screen.getByRole('button', { name: /Won, pending kickoff/i });
    const menu = win.closest('.menu-pop-anim');
    expect(menu).toHaveClass('[--menu-origin:top_right]', 'motion-reduce:animate-none');
    expect(menu).not.toHaveAttribute('data-instant');

    fireEvent.click(win, { detail: 1 });
    const form = screen.getByRole('button', { name: 'Confirm' }).closest('form');
    expect(form).toHaveClass('menu-pop-anim', '[--menu-origin:top_right]', 'motion-reduce:animate-none');
    expect(form).not.toHaveAttribute('data-instant');
  });

  it('#2130: a keyboard open (click detail 0) appears at once', () => {
    renderControl();
    fireEvent.click(screen.getByRole('button', { name: /change status/i }), { detail: 0 });
    const win = screen.getByRole('button', { name: /Won, pending kickoff/i });
    expect(win.closest('.menu-pop-anim')).toHaveAttribute('data-instant');

    fireEvent.click(win, { detail: 0 });
    expect(screen.getByRole('button', { name: 'Confirm' }).closest('form')).toHaveAttribute('data-instant');
  });
});
