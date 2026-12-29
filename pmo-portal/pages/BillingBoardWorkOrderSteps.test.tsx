import React from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { AuthContext, type AuthContextValue } from '@/src/auth/AuthContext';

const step = { id: 's1', workOrderId: 'w1', projectId: 'p1', workOrderLabel: 'WO-0007', projectName: 'Tower A', position: 1, name: 'Survey sheet',
  ownerRoleKey: null, assigneeId: null, assigneeName: null, targetDays: null, optional: false, startedOn: '2026-03-01', doneOn: null, skippedOn: null, documents: [] };
vi.mock('@/src/hooks/useBillingSteps', () => ({ useBoardWorkOrderSteps: () => ({ data: [step], isPending: false, isError: false, isFetching: false, refetch: vi.fn() }) }));
vi.mock('@/src/hooks/useOrgRoleNames', () => ({ useBuiltInRoleName: () => (key: string) => key }));

import { BillingBoardWorkOrderSteps } from './BillingBoardWorkOrderSteps';

describe('BillingBoardWorkOrderSteps (#3861)', () => {
  it('separates the order number from the project, and the step number from the step', () => {
    render(<AuthContext.Provider value={{} as AuthContextValue}><MemoryRouter><BillingBoardWorkOrderSteps projectId={null} /></MemoryRouter></AuthContext.Provider>);
    expect(screen.getByRole('link')).toHaveTextContent('Work order WO-0007 · Tower A');
    expect(screen.getByRole('list', { name: 'WO-0007' })).toHaveTextContent(/^1\. Survey sheet/);
  });
});
