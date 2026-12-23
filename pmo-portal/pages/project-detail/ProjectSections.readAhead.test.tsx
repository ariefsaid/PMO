import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { renderWithQueryClient } from '@/test/renderWithQueryClient';
import type { ProjectWithRefs } from '@/src/lib/db/projects';

vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Admin', effectiveRole: 'Admin' }) }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => true }));
vi.mock('./IssuesReadAhead', () => ({ IssuesReadAhead: ({ projectId }: { projectId: string }) => <div data-testid="issues-read-ahead">{projectId}</div> }));
vi.mock('./OverviewReadAhead', () => ({ OverviewReadAhead: ({ projectId }: { projectId: string }) => <div data-testid="read-ahead">{projectId}</div> }));
vi.mock('./lazyProjectChunks', () => {
  const stub = Object.assign(() => null, { preload: () => Promise.resolve() });
  return { BudgetTab: stub, BillingTab: stub, ContractCascade: stub, DocumentsTab: stub, MaterialsTab: stub, OrdersTab: stub, IssuesTab: stub, ProcurementTab: stub, OverviewContent: stub, TasksTab: stub, WorkOrdersTab: stub, preloadProjectTab: () => {} };
});

import ProjectSections from './ProjectSections';

const project = { id: 'p1', name: 'P', status: 'Ongoing Project', currency: 'USD' } as ProjectWithRefs;
const view = (props: { isPipeline?: boolean; area?: 'overview' | 'tasks' | 'issues'; overviewPending?: boolean }) => renderWithQueryClient(
  <MemoryRouter><ProjectSections project={project} area={props.area ?? 'overview'} setArea={() => {}} isPipeline={props.isPipeline ?? false} header={null} overviewPending={props.overviewPending ?? true} /></MemoryRouter>,
);

describe('Overview reads start while the summary read is pending', () => {
  it('(P) the read-ahead mounts for a delivery project on Overview while the summary is pending', () => {
    view({});
    expect(screen.getByTestId('read-ahead')).toHaveTextContent('p1');
  });
  it('(N) another tab starts no Overview reads', () => {
    view({ area: 'tasks' });
    expect(screen.queryByTestId('read-ahead')).toBeNull();
  });
  it('(N) a deal has no cost or delivery blocks to feed', () => {
    view({ isPipeline: true });
    expect(screen.queryByTestId('read-ahead')).toBeNull();
  });
});

describe('Issues read starts with the project record', () => {
  it('(P) the Issues tab mounts the read-ahead', () => {
    view({ area: 'issues', overviewPending: false });
    expect(screen.getByTestId('issues-read-ahead')).toHaveTextContent('p1');
  });
  it('(N) another tab does not', () => {
    view({ area: 'tasks', overviewPending: false });
    expect(screen.queryByTestId('issues-read-ahead')).toBeNull();
  });
});
