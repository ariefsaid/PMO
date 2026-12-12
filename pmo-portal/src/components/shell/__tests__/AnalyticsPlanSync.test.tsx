import React from 'react';
import { expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import { AfterFirstDataContext } from '../afterFirstDataContext';

const plan = vi.hoisted(() => vi.fn());
vi.mock('@/src/hooks/useOrgPlanGroup', () => ({ useOrgPlanGroup: plan }));
import { AnalyticsPlanSync } from '../ShellSyncs';

it('waits for first content before enabling the analytics plan read', () => {
  const wrap = (ready: boolean) => <AfterFirstDataContext.Provider value={ready}><AnalyticsPlanSync /></AfterFirstDataContext.Provider>;
  const view = render(wrap(false));
  expect(plan).toHaveBeenLastCalledWith(false);
  view.rerender(wrap(true));
  expect(plan).toHaveBeenLastCalledWith(true);
});
