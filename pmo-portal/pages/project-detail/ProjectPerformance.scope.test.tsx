import React from 'react';
import { render, screen } from '@testing-library/react';
import { beforeEach, it, expect, vi } from 'vitest';
import { ProjectMoneyScopeContext } from '@/src/hooks/useProjectMoneyScope';
import { ProjectPerformance, ProjectPerformancePrefetch } from './ProjectPerformance';
import { AfterFirstDataContext } from '@/src/components/shell/afterFirstDataContext';
const h = vi.hoisted(() => ({ read: vi.fn(() => ({ isPending: true })) }));
vi.mock('@/src/components/performance/PerformanceGate', () => ({ PerformanceGate: ({ children }: { children: React.ReactNode }) => children }));
vi.mock('@/src/hooks/useWorkOrderPerformance', () => ({ useProjectPerformance: h.read }));
beforeEach(() => h.read.mockClear());
it('waits until first content before reading the lower performance panel', () => {
  const page = (ready: boolean) => <AfterFirstDataContext.Provider value={ready}>
    <ProjectMoneyScopeContext.Provider value={true}>
      <ProjectPerformancePrefetch projectId="own" /><ProjectPerformance projectId="own" />
    </ProjectMoneyScopeContext.Provider>
  </AfterFirstDataContext.Provider>;
  const view = render(page(false));
  expect(h.read).not.toHaveBeenCalled();
  view.rerender(page(true));
  expect(h.read).toHaveBeenCalledWith('own', true);
  expect(screen.getByTestId('project-performance')).toBeInTheDocument();
});
it('AC-PS1-002 leaves performance absent for a project outside the manager money scope', () => {
  render(<ProjectMoneyScopeContext.Provider value={false}><ProjectPerformance projectId="other" /></ProjectMoneyScopeContext.Provider>);
  expect(h.read).not.toHaveBeenCalled();
  expect(screen.queryByTestId('project-performance')).not.toBeInTheDocument();
});
it('continues to read performance for a project inside the money scope', () => {
  render(<ProjectMoneyScopeContext.Provider value={true}><ProjectPerformance projectId="own" /></ProjectMoneyScopeContext.Provider>);
  expect(h.read).toHaveBeenCalledWith('own', true);
  expect(screen.getByTestId('project-performance')).toBeInTheDocument();
});
it('PERF-1129: the early start makes the same read for a project in scope, and none outside it', () => {
  const { unmount } = render(<ProjectMoneyScopeContext.Provider value={true}><ProjectPerformancePrefetch projectId="own" /></ProjectMoneyScopeContext.Provider>);
  expect(h.read).toHaveBeenCalledWith('own', true);
  expect(screen.queryByTestId('project-performance')).not.toBeInTheDocument();
  unmount();
  h.read.mockClear();
  render(<ProjectMoneyScopeContext.Provider value={false}><ProjectPerformancePrefetch projectId="other" /></ProjectMoneyScopeContext.Provider>);
  expect(h.read).not.toHaveBeenCalled();
});
