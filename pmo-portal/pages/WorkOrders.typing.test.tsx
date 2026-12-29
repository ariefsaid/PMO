import { describe, it, expect, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import React from 'react';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { ImpersonationProvider } from '@/src/auth/impersonation';
import { renderWithQueryClient } from '@/test/renderWithQueryClient';

const h = vi.hoisted(() => ({ renders: 0, views: [] as string[] }));
const state = vi.hoisted(() => ({ rows: [] as unknown[], read: { isPending: false, isError: false } }));
vi.mock('@/src/hooks/useWorkOrderDashboard', () => ({
  COST_PROJECT_CAP: 6,
  useWorkOrderDashboard: () => {
    h.renders += 1;
    return { rows: state.rows, ...state.read, refetch: () => undefined, figuresPending: false, figuresError: false, retryFigures: () => undefined, canBilling: true, costState: 'shown', disciplines: [] };
  },
}));
vi.mock('./work-orders/workOrdersListView', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./work-orders/workOrdersListView')>();
  return { ...actual, applyWorkOrderListView: (rows: never, view: { q: string }) => { h.views.push(view.q); return actual.applyWorkOrderListView(rows, view as never); } };
});
vi.mock('@/src/hooks/useWorkOrderProjectChoices', () => ({ useWorkOrderProjectChoices: () => ({ isSuccess: false, isError: false, data: undefined }) }));
vi.mock('@/src/hooks/useWorkOrderLists', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/src/hooks/useWorkOrderLists')>(),
  useWorkOrderLists: () => ({ areas: [], groups: [], liveAreas: [], liveGroups: [], hasLists: false }),
}));

import WorkOrders from './WorkOrders';

describe('#3733 typing in the work order search box', () => {
  it('filters the list once for the typed word, not once for each letter', async () => {
    state.rows = [{ id: 'w1', wo_number: 'WO-1', title: 'Pipe laying', status: 'Issued', project_id: 'p1', project_name: 'Depot', end_date: null, disciplineIds: [], progress: 0, billing: null, cost: null, openSteps: 0, late: 0 }];
    renderWithQueryClient(<ImpersonationProvider realRole="Admin"><MemoryRouter initialEntries={['/work-orders']}><ToastProvider><WorkOrders /></ToastProvider></MemoryRouter></ImpersonationProvider>);
    await screen.findByRole('searchbox');
    h.views.length = 0; h.renders = 0;
    await userEvent.type(screen.getByRole('searchbox'), 'yard');
    await vi.waitFor(() => expect(h.views.at(-1)).toBe('yard'));
    expect(new Set(h.views)).toEqual(new Set(['yard']));
  });
});

describe('#3541 first content of the work order list', () => {
  it.each([
    ['slow', { isPending: true, isError: false }, 'pending'],
    ['empty', { isPending: false, isError: false }, 'ready'],
    ['failed', { isPending: false, isError: true }, undefined],
  ])('%s work order read', (_name, read, expected) => {
    state.rows = []; state.read = read;
    renderWithQueryClient(<ImpersonationProvider realRole="Admin"><MemoryRouter initialEntries={['/work-orders']}><ToastProvider><WorkOrders /></ToastProvider></MemoryRouter></ImpersonationProvider>);
    expect(document.querySelector('[data-first-content]')?.getAttribute('data-first-content')).toBe(expected);
  });
});
