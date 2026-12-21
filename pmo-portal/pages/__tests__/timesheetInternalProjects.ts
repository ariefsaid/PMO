import { vi } from 'vitest';

// These page fixtures have no work orders or disciplines. Keep the real validation logic
// in the dedicated eligibility tests and avoid network reads in the page fixtures.
vi.mock('@/src/hooks/useWorkOrders', () => ({ useProjectWorkOrders: () => ({ data: [] }) }));
vi.mock('@/src/hooks/useWorkOrderCosts', () => ({ useCostDisciplines: () => ({ data: [] }) }));
vi.mock('@/pages/timesheets/useTimesheetSpkRequirements', () => ({
  useTimesheetSpkRequirements: (_user: unknown, rows: { projectId: string }[]) => ({
    requirements: Object.fromEntries(rows.map(({ projectId }) => [projectId, 'optional'])),
    ordersByProject: Object.fromEntries(rows.map(({ projectId }) => [projectId, []])),
    missing: [], unavailable: false,
  }),
}));
