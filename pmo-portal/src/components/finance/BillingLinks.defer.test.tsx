import React from 'react';
import { expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { AfterFirstDataContext } from '@/src/components/shell/afterFirstDataContext';

const read = vi.hoisted(() => vi.fn(async () => ({ hasBoardClaims: true, hasPlanCandidates: true, hasPlanSettings: false })));
vi.mock('@/src/lib/repositories', () => ({ repositories: { billingStages: { readEntryLinks: read } } }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { org_id: 'org-1' } }) }));

import { BillingBoardLink } from './BillingBoardLink';
import { BillingPlanLink } from './BillingPlanLink';

it('defers the receivables billing links read until first content', async () => {
  const client = new QueryClient();
  const wrap = (ready: boolean) => <QueryClientProvider client={client}><MemoryRouter><AfterFirstDataContext.Provider value={ready}><BillingBoardLink /><BillingPlanLink /></AfterFirstDataContext.Provider></MemoryRouter></QueryClientProvider>;
  const view = render(wrap(false));
  expect(read).not.toHaveBeenCalled();
  view.rerender(wrap(true));
  await waitFor(() => expect(read).toHaveBeenCalledTimes(1));
  expect(await screen.findByTestId('receivables-billing-board-link')).toBeInTheDocument();
  expect(screen.getByTestId('receivables-billing-plan-link')).toBeInTheDocument();
});
