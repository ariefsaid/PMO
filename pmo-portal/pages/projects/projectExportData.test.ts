import { describe, expect, it, vi } from 'vitest';

const { money, delivery } = vi.hoisted(() => ({ money: vi.fn(), delivery: vi.fn() }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { projectMoney: { collection: money }, milestone: { deliverySummaryForProjects: delivery } } }));
import { readProjectExportData } from './projectExportData';
import { projectTableColumns } from './projectTableColumns';
import { buildExportRows } from '@/src/lib/export';
import { figureAgreementFixture } from '@/src/test/fixtures/figureAgreement';
import type { ProjectWithRefs } from '@/src/lib/db/projects';
import type { TFunction } from 'i18next';

describe('project export data', () => {
  it('reads every filtered row when exporting, including rows beyond the displayed page', async () => {
    const ids = Array.from({ length: 501 }, (_, i) => `p${i}`);
    money.mockImplementation(async (chunk: string[]) => Object.fromEntries(chunk.map((id) => [id, { value: id }])));
    delivery.mockResolvedValue({ p500: { deliveryPct: 32 } });
    const result = await readProjectExportData(ids, true);
    expect(money.mock.calls.map(([chunk]) => chunk.length)).toEqual([500, 1]);
    expect(delivery).toHaveBeenCalledWith(ids);
    expect(result.money.p500).toEqual({ value: 'p500' });
    expect(result.delivery.p500).toEqual({ deliveryPct: 32 });
  });
  it('does not request money for a role without the money read', async () => {
    money.mockClear();
    delivery.mockResolvedValue({});
    const result = await readProjectExportData(['p1'], false);
    expect(money).not.toHaveBeenCalled();
    expect(result.money).toEqual({});
  });
  it('exports the same filtered rows and values as the previous full-set read', async () => {
    const rows = Array.from({ length: 51 }, (_, i) => ({ ...figureAgreementFixture.projects.primary, id: `p${i}`, name: `Project ${i}` })) as unknown as ProjectWithRefs[];
    const allMoney = Object.fromEntries(rows.map((row) => [row.id, { ledgerBasis: 'pmo', hasActiveBudget: true, activeBudgetAmount: '100.00', activeBudgetCurrency: row.currency, actuals: { currency: row.currency, total: '25.00', complete: true, excludesRestrictedRows: false, categories: [] }, budgetPosition: { currency: row.currency, budgetCurrency: row.currency, spent: '25.00', activeBudgetAmount: '100.00' } }]));
    const allDelivery = Object.fromEntries(rows.map((row, i) => [row.id, { deliveryPct: i, committedSpend: 0, budget: 100 }]));
    money.mockImplementation(async (ids: string[]) => Object.fromEntries(ids.map((id) => [id, allMoney[id]])));
    delivery.mockResolvedValue(allDelivery);
    const downloaded = await readProjectExportData(rows.map((row) => row.id), true);
    const t = ((_key: string, fallback: string) => fallback) as TFunction;
    const columns = (projectMoney: typeof downloaded.money, deliverySummary: typeof downloaded.delivery) => projectTableColumns({
      filtered: rows, projectMoney, deliverySummary, deliveryPending: false, deliveryError: false,
      moneyPending: false, moneyError: false, canViewMoney: true, isAtRiskActual: () => false, onOpen: vi.fn(), t,
    }).exportColumns;
    expect(buildExportRows(rows, columns(downloaded.money, downloaded.delivery))).toEqual(buildExportRows(rows, columns(allMoney as never, allDelivery)));
  });
});
