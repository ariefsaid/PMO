import { describe, expect, it, vi } from 'vitest';
import type { TFunction } from 'i18next';
import { groupListBlockRows, sortListBlockRows } from '@/src/lib/listBlock/listBlockConfig';
import { companiesListBlockConfig } from './companiesListConfig';

const t = ((key: string, fallback?: string) => fallback ?? key) as unknown as TFunction;

const companies = [
  { id: 'c1', name: 'Northwind', short_name: null, type: 'Client', client_number_segment: null, supply_risk_status: null, vendor_code: null, address: null, payment_terms_days: null },
  { id: 'c2', name: 'Alpha Supply', short_name: 'ALP', type: 'Vendor', client_number_segment: null, supply_risk_status: null, vendor_code: null, address: null, payment_terms_days: null },
];

const config = (over: Partial<Parameters<typeof companiesListBlockConfig>[0]> = {}) => companiesListBlockConfig({
  t,
  typeLabels: { Internal: 'Internal', Client: 'Client', Vendor: 'Supplier' },
  value: 'All',
  search: '',
  rows: companies as never,
  total: 2,
  columns: [],
  canImport: true,
  fetchAllRows: vi.fn(async () => companies as never),
  ...over,
});

describe('companies list config (floor)', () => {
  it('keeps the All/Internal/Client/Vendor segment with the directory’s own words', () => {
    const type = config().filters[0];
    expect(type.key).toBe('type');
    expect(type.options?.map((option) => option.label)).toEqual(['All', 'Internal', 'Client', 'Supplier']);
    expect(type.value).toBe('All');
  });

  it('names the directory Suppliers while the Vendor filter is on', () => {
    expect(config({ value: 'Vendor' }).title).toBe('Suppliers');
    expect(config().title).toBe('Companies');
  });

  it('keeps search server-side over the two fields the read indexes', () => {
    expect(config().search?.server).toBe(true);
    expect(config().search?.keys).toEqual(['name', 'short_name']);
  });

  it('exports the whole matching directory, not the one server page on screen', async () => {
    const fetchRows = vi.fn(async () => companies as never);
    const exported = config({ fetchAllRows: fetchRows }).export;
    expect(exported?.entity).toBe('Companies');
    expect(exported?.fetchRows).toBe(fetchRows);
    await exported?.fetchRows?.();
    expect(fetchRows).toHaveBeenCalledTimes(1);
  });

  it('offers import only where the person may create a company', () => {
    expect(config().imports?.map((entry) => entry.entity)).toEqual(['company']);
    expect(config({ canImport: false }).imports).toEqual([]);
  });

  it('sorts and groups by name and type', () => {
    const { sorts, groups } = config();
    expect(sortListBlockRows(companies as never, sorts, { key: 'name', dir: 'asc' }).map((row) => (row as { id: string }).id)).toEqual(['c2', 'c1']);
    expect(groupListBlockRows(companies as never, groups, 'type').map((group) => group.key)).toEqual(['Client', 'Supplier']);
  });
});
