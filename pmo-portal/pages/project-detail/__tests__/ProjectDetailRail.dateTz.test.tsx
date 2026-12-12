/**
 * Ported from the deleted tabs/__tests__/OverviewTab.dateTz.test.tsx (it always tested the rail).
 * AC-W2-3-02: record-rail start/end dates do NOT day-shift in behind-UTC timezones.
 *
 * L3-RECORD moved the identifying fields out of OverviewTab and into the persistent
 * ProjectDetailRail. The oracle stays the same: date-only YYYY-MM-DD values must render
 * the correct local calendar day via `formatDate`, never the UTC-shifted previous day.
 */
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { resetActiveLocale, setActiveLocale } from '@/src/lib/locale/activeLocale';
import { render, screen } from '@testing-library/react';
import React from 'react';
import { MemoryRouter } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';

vi.mock('@/src/auth/useFeature', () => ({ useFeature: () => true })); // #3023: the status control and deal actions read the sales-pipeline entitlement; on = the behaviour this test pins
vi.mock('@/src/auth/usePermission', () => ({
  usePermission: () => () => false,
}));
vi.mock('@/src/hooks/useProjects', () => ({
  useProjectMutations: () => ({ updateHeader: { mutateAsync: vi.fn(), isPending: false } }),
}));
vi.mock('@/src/hooks/useProjectTransitions', () => ({
  useProjectTransition: () => ({
    mutate: vi.fn(),
    mutateAsync: vi.fn(),
    isError: false,
    error: null,
    isPending: false,
  }),
  // ProjectStatusControl composes the win-eligibility preflight (3700397d9); these date-rendering
  // tests stub it so the rail renders without a QueryClient.
  useProjectWinEligibility: () => ({ data: 'allowed' }),
}));

import ProjectDetailRail from '../ProjectDetailRail';
import type { ProjectWithRefs } from '@/src/lib/db/projects';
import { formatDay } from '@/src/lib/format';
// ProjectErpLink reads the org's ERP binding through react-query; it has its own test (AC-SETUP-001).
vi.mock('@/pages/project-detail/ProjectErpLink', () => ({ ProjectErpLink: () => null }));
vi.mock('@/pages/project-detail/ProjectApprovalPins', () => ({ ProjectApprovalPins: () => null }));

function makeProject(overrides: Partial<ProjectWithRefs> = {}): ProjectWithRefs {
  return {
    id: 'proj-tz',
    org_id: 'org-001',
    name: 'TZ Test',
    status: 'Ongoing Project',
    contract_value: 500000,
    budget: 0,
    spent: 0,
    code: null,
    customer_contract_ref: null,
    client_id: null,
    client: null,
    project_manager_id: null,
    pm: null,
    contract_date: null,
    archived_at: null,
    ...overrides,
  } as unknown as ProjectWithRefs;
}

const renderRail = (project: ProjectWithRefs) =>
  render(
    <MemoryRouter>
      <ToastProvider>
        <ProjectDetailRail project={project} />
      </ToastProvider>
    </MemoryRouter>,
  );

describe('AC-W2-3-02: ProjectDetailRail start/end dates — no UTC day-shift', () => {
  // A behind-UTC viewer is where a date-only value used to slip to the previous day.
  beforeEach(() => setActiveLocale({ locale: 'en', numberLocale: 'en-US', timezone: 'America/Los_Angeles' }));
  afterEach(() => resetActiveLocale());

  it('renders start_date 2026-06-14 as "Jun 14, 2026" (not Jun 13 behind UTC)', () => {
    renderRail(makeProject({ start_date: '2026-06-14', end_date: '2026-12-31' }));

    expect(screen.getByText(formatDay('2026-06-14'))).toBeInTheDocument();
    expect(screen.queryByText('Jun 13, 2026')).not.toBeInTheDocument();
  });

  it('renders end_date 2026-12-31 as "Dec 31, 2026" (not Dec 30 behind UTC)', () => {
    renderRail(makeProject({ start_date: '2026-01-01', end_date: '2026-12-31' }));

    expect(screen.getByText(formatDay('2026-12-31'))).toBeInTheDocument();
    expect(screen.queryByText('Dec 30, 2026')).not.toBeInTheDocument();
  });
});
