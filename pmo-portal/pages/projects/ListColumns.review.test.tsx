import { describe, expect, it, vi } from 'vitest';
import type { TFunction } from 'i18next';
import { figureAgreementFixture } from '@/src/test/fixtures/figureAgreement';
import type { ProjectWithRefs } from '@/src/lib/db/projects';
import { projectTableColumns } from './projectTableColumns';
import { incidentColumns } from '@/pages/incidents/list/incidentListConfig';
import { columnMinSize } from '@/src/hooks/useTableColumnSizing';

const t = ((_key: string, fallback?: string) => typeof fallback === 'string' ? fallback : _key) as TFunction;

describe('list column widths', () => {
  it('leaves room for the action menu with every Projects data column visible', () => {
    const project = figureAgreementFixture.projects.primary as unknown as ProjectWithRefs;
    const { tableColumns } = projectTableColumns({
      filtered: [project], availability: { [project.id]: { hasBudget: true, hasBudgetUsed: true, hasDelivery: true, hasActual: true, restricted: false } },
      deliverySummary: {}, deliveryPending: false, deliveryError: false, projectMoney: {}, moneyPending: false, moneyError: false,
      canViewMoney: true, viewerId: null, isAtRiskActual: () => false, onOpen: vi.fn(), t,
    });
    expect(tableColumns.map(column => column.key)).toEqual(['project', 'pm', 'status', 'contract', 'actual', 'progress', 'budget-used']);
    expect(tableColumns.reduce((sum, column) => sum + Math.max(column.size ?? 0, columnMinSize(column) ?? 0), 40)).toBeLessThanOrEqual(1160);
  });

  it('leaves room for the action menu with every incident column visible', () => {
    const columns = incidentColumns({ t, tStatus: t, assigneeName: new Map() });
    expect(columns.reduce((sum, column) => sum + Math.max(column.size ?? 0, columnMinSize(column) ?? 0), 40)).toBeLessThanOrEqual(1160);
  });
});
