import React from 'react';
import { expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { AfterFirstDataContext } from '@/src/components/shell/afterFirstDataContext';

vi.mock('@/src/components/workOrders/CostAttributionFields', () => ({ CostAttributionFields: ({ enabled }: { enabled: boolean }) => <span data-enabled={String(enabled)}>Work order options</span> }));
import { TimesheetRowAttribution } from './TimesheetRowAttribution';

it('defers work order and discipline pickers below the grid until first content', () => {
  const rows = [{ projectId: 'p1', project: 'Project', attribution: { workOrderId: null, disciplineId: null } }];
  const wrap = (ready: boolean) => <AfterFirstDataContext.Provider value={ready}><TimesheetRowAttribution rows={rows} onChange={() => {}} /></AfterFirstDataContext.Provider>;
  const view = render(wrap(false));
  expect(screen.getByText('Work order options')).toHaveAttribute('data-enabled', 'false');
  view.rerender(wrap(true));
  expect(screen.getByText('Work order options')).toHaveAttribute('data-enabled', 'true');
});
