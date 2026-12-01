import { describe, expect, it } from 'vitest';
import type { TFunction } from 'i18next';
import type { PipelineProject } from '@/src/lib/db/dashboard';
import { countActiveListBlockFilters, groupListBlockRows, queryListBlockRows, sortListBlockRows } from '@/src/lib/listBlock/listBlockConfig';
import { pipelineListBlockConfig } from './pipelineListConfig';

const t = ((key: string, fallback?: string) => fallback ?? key) as unknown as TFunction;

const deal = (over: Partial<PipelineProject> & { id: string; name: string }): PipelineProject => ({
  short_name: null,
  client_name: null,
  status: 'Tender Submitted',
  contract_value: 0,
  currency: 'IDR',
  tax_treatment: null,
  win_probability: 0.5,
  ...over,
});

const deals = [
  deal({ id: 'd1', name: 'Northwind ERP', client_name: 'Northwind', contract_value: 1_200_000, go_probability: 0.5, get_probability: 0.5, pm_name: 'Sari', last_update: '2026-11-02' }),
  deal({ id: 'd2', name: 'Regional services', client_name: null, contract_value: 800_000, go_probability: 0.25, pm_name: null, last_update: '2026-11-10' }),
  deal({ id: 'd3', name: 'Garuda depot', client_name: 'Garuda', contract_value: 400_000, status: 'Negotiation', pm_name: 'Budi', last_update: '2026-10-01' }),
];

const config = (over: Partial<Parameters<typeof pipelineListBlockConfig>[0]> = {}) => pipelineListBlockConfig({
  t,
  allDeals: deals,
  filtered: deals,
  boardRows: [deals[0], deals[2]],
  columns: [],
  exportColumns: [],
  scope: 'Open',
  scopeLabels: { All: 'All', Open: 'Open', Won: 'Won', Lost: 'Lost', 'Needs attention': 'Needs attention' },
  classification: {},
  view: 'table',
  stageLabel: (status) => status,
  views: [{ value: 'board', label: 'Board' }, { value: 'table', label: 'Table' }],
  ...over,
});

describe('sales pipeline list config (floor)', () => {
  it('keeps the scope segment and names every scope the page offers today', () => {
    const scope = config().filters.find((filter) => filter.key === 'scope');
    expect(scope?.kind).toBe('segment');
    expect(scope?.value).toBe('Open');
    expect(scope?.options?.map((option) => option.value)).toEqual(['All', 'Open', 'Won', 'Lost', 'Needs attention']);
  });

  it('keeps the five classification filters, applied by the page model rather than twice', () => {
    const keys = config({ classification: { sector: 'Mining', awardType: 'tender' } }).filters.map((filter) => filter.key);
    expect(keys).toEqual(['scope', 'serviceLine', 'sector', 'location', 'awardType', 'biddingEntity']);
    const sector = config({ classification: { sector: 'Mining' } }).filters.find((filter) => filter.key === 'sector');
    expect(sector?.value).toBe('Mining');
    expect(sector?.server).toBe(true);
    // Scope Open + sector + award type: the three choices the person made on this screen.
    expect(countActiveListBlockFilters(config({ classification: { sector: 'Mining', awardType: 'tender' } }).filters)).toBe(3);
  });

  it('keeps board and table as the two layouts', () => {
    expect(config().layouts?.map((layout) => layout.value)).toEqual(['board', 'table']);
  });

  it('searches the eight deal fields the page searches today', () => {
    const search = config().search;
    expect(search?.server).toBe(false);
    expect(search?.keys).toHaveLength(8);
    expect(queryListBlockRows(deals, search, 'northwind').map((row) => row.id)).toEqual(['d1']);
    expect(queryListBlockRows(deals, search, 'PMO-26').map((row) => row.id)).toEqual([]);
  });

  it('sorts by value, weighted value, chance and owner, and groups by stage', () => {
    const sorts = config().sorts;
    expect(sorts.map((sort) => sort.key)).toEqual(['deal', 'customer', 'stage', 'value', 'weighted', 'probability', 'owner', 'updated']);
    expect(sortListBlockRows(deals, sorts, { key: 'value', dir: 'desc' }).map((row) => row.id)).toEqual(['d1', 'd2', 'd3']);
    // Weighted: 1.2m×.5×.5 = 300k · 800k×.25×1 = 200k · 400k×.5×1 = 200k.
    expect(sortListBlockRows(deals, sorts, { key: 'weighted', dir: 'desc' }).map((row) => row.id)).toEqual(['d1', 'd2', 'd3']);
    const byStage = groupListBlockRows(deals, config().groups, 'stage');
    expect(byStage.map((group) => group.key)).toEqual(['Tender Submitted', 'Negotiation']);
  });

  it('exports the table rows in table view and the board rows in board view', () => {
    expect(config({ view: 'table' }).export?.rows.map((row) => row.id)).toEqual(['d1', 'd2', 'd3']);
    expect(config({ view: 'board' }).export?.rows.map((row) => row.id)).toEqual(['d1', 'd3']);
  });

  it('states why import and saved views are absent instead of dropping them silently', () => {
    const controls = config().exceptions?.map((exception) => exception.control);
    expect(controls).toEqual(['import', 'savedViews']);
  });
});
