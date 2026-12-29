import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import React from 'react';
import { ToastProvider } from '@/src/components/blocks/Toast';

/**
 * #2956: on an empty list the empty state carries the one New claim action, so it is the view's one filled
 * action. The Button primitive records the variant it is handed.
 */
const recorded = vi.hoisted(() => ({ buttons: [] as Array<{ variant: string; label: string }> }));

vi.mock('@/src/components/blocks/ActionButton', async () => {
  const ReactModule = await import('react');
  const labelOf = (node: React.ReactNode): string => {
    if (node == null || node === false) return '';
    if (typeof node === 'string' || typeof node === 'number') return String(node);
    if (Array.isArray(node)) return node.map(labelOf).join('');
    if (ReactModule.isValidElement(node)) return labelOf((node.props as { children?: React.ReactNode }).children);
    return '';
  };
  return {
    Button: ({
      variant = 'primary',
      loading,
      size: _size,
      iconOnly: _iconOnly,
      children,
      ...rest
    }: {
      variant?: string;
      loading?: boolean;
      size?: string;
      iconOnly?: boolean;
      children?: React.ReactNode;
    } & React.ButtonHTMLAttributes<HTMLButtonElement>) => {
      recorded.buttons.push({ variant, label: labelOf(children).trim() });
      return ReactModule.createElement(
        'button',
        { type: 'button', ...rest, disabled: Boolean(rest.disabled) || Boolean(loading) },
        children,
      );
    },
  };
});

const mockNavigate = vi.fn();
vi.mock('react-router', async (importOriginal) => {
  const real = await importOriginal<typeof import('react-router')>();
  return { ...real, useNavigate: () => mockNavigate };
});
const h = vi.hoisted(() => ({
  list: { data: { rows: [] as unknown[], truncated: false }, isPending: false, isError: false, refetch: vi.fn() },
  aging: { data: { rows: [] as unknown[], truncated: false }, isPending: false, isError: false, refetch: vi.fn() },
  totals: { data: {} as Record<string, unknown>, isPending: false, isError: false, refetch: vi.fn() },
  own: { data: { rows: [] as unknown[] } as unknown, isPending: false, isError: false, refetch: vi.fn() },
  create: { mutateAsync: vi.fn(), isPending: false },
  capture: { capture: vi.fn(), cleanupUnlinkedAttachment: vi.fn(), recovery: null as null | Record<string, unknown>, progress: null as number | null },
}));
vi.mock('@/src/hooks/useExpenseClaims', async () => {
  const { asPagedQuery } = await import('@/src/test/pagedQueryMock');
  return {
    useExpenseClaimPages: () => asPagedQuery(h.list),
    useExpenseAdvanceAging: () => h.aging,
    useExpenseAdvanceAgingTotals: () => h.totals,
    useOwnExpenseAdvances: () => h.own,
    useExpenseClaimMutations: () => ({ create: h.create }),
  };
});
vi.mock('@/src/hooks/useExpenseCapture', async () => {
  const ReactModule = await import('react');
  return {
    useExpenseCapture: () => {
      const [recovery, setRecovery] = ReactModule.useState(h.capture.recovery);
      const capture = async (input: unknown) => {
        try { return await h.capture.capture(input); }
        catch (error) { setRecovery(h.capture.recovery); throw error; }
      };
      return { ...h.capture, recovery, capture };
    },
  };
});
vi.mock('@/src/hooks/useProjects', () => ({ useProjectPickerOptions: () => ({ data: [] }) }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'org-1' } }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Engineer', effectiveRole: 'Engineer' }) }));
vi.mock('@/src/hooks/useImprest', () => ({ useImprestFloatChoices: () => ({ data: [] }) }));
vi.mock('@/src/hooks/useExpensePostingReadiness', () => ({ useExpensePostingReadiness: () => ({ state: 'ready', retry: vi.fn() }) }));

import ExpenseClaims from '../ExpenseClaims';

const renderPage = () => render(<MemoryRouter><ToastProvider><ExpenseClaims /></ToastProvider></MemoryRouter>);

beforeEach(() => {
  recorded.buttons.length = 0;
  mockNavigate.mockClear();
  h.list.data = { rows: [], truncated: false };
  h.list.isError = false;
});

describe('ExpenseClaims empty state', () => {
  it('#2956 the empty state carries the one New claim action, filled', async () => {
    renderPage();

    expect(screen.queryByRole('link', { name: 'New claim' })).toBeNull();
    const emptyAction = screen.getByRole('button', { name: 'New claim' });
    expect(recorded.buttons.filter((button) => button.label === 'New claim').every((button) => button.variant === 'primary')).toBe(true);
    // The header's secondary action keeps the outline variant too.
    expect(recorded.buttons.filter((button) => button.label === 'Request advance').every((button) => button.variant === 'outline')).toBe(true);
    expect(recorded.buttons.some((button) => button.label === 'Request advance')).toBe(true);
    await userEvent.click(emptyAction);
    expect(mockNavigate).toHaveBeenCalledWith('/expenses/new');
  });
});
