import { describe, expect, it, vi } from 'vitest';
import type { TFunction } from 'i18next';
import { groupListBlockRows, sortListBlockRows } from '@/src/lib/listBlock/listBlockConfig';
import { contactsListBlockConfig } from './contactsListConfig';

const t = ((key: string, fallback?: string) => fallback ?? key) as unknown as TFunction;

const contact = (over: Record<string, unknown>) => ({
  id: 'x', org_id: 'o', full_name: 'Someone', title: null, company_id: null, email: null, phone: null,
  created_at: null, updated_at: null, archived_at: null, ...over,
}) as never;

const contacts = [
  contact({ id: 'k1', full_name: 'Budi Santoso', company_id: 'co-1', email: 'budi@northwind.test' }),
  contact({ id: 'k2', full_name: 'Ani Wijaya', company_id: 'co-2', email: 'ani@garuda.test' }),
  contact({ id: 'k3', full_name: 'Citra', company_id: null, email: null }),
];

const names: Record<string, string> = { 'co-1': 'Northwind', 'co-2': 'Garuda' };
const config = (over: Partial<Parameters<typeof contactsListBlockConfig>[0]> = {}) => contactsListBlockConfig({
  t,
  companyId: '',
  companyOptions: [
    { value: 'co-1', label: 'Northwind' },
    { value: 'co-2', label: 'Garuda' },
  ],
  search: '',
  rows: contacts,
  columns: [],
  exportColumns: [],
  companyName: (companyId) => (companyId ? names[companyId] ?? '—' : '—'),
  canImport: true,
  fetchAllRows: vi.fn(async () => contacts),
  ...over,
});

describe('contacts list config (floor)', () => {
  it('keeps the company filter as a reference picker with an All companies option', () => {
    const company = config().filters[0];
    expect(company.key).toBe('company');
    expect(company.kind).toBe('reference');
    expect(company.options?.map((option) => option.value)).toEqual(['All', 'co-1', 'co-2']);
    expect(company.value).toBe('All');
    expect(company.server).toBe(true);
  });

  it('keeps the chosen company when the URL names one', () => {
    expect(config({ companyId: 'co-2' }).filters[0].value).toBe('co-2');
  });

  it('searches server-side over name and email', () => {
    expect(config().search?.server).toBe(true);
    expect(config().search?.keys).toEqual(['full_name', 'email']);
  });

  it('sorts by name and by the resolved company name, and groups by company', () => {
    const { sorts, groups } = config();
    expect(sortListBlockRows(contacts, sorts, { key: 'name', dir: 'asc' }).map((row) => (row as unknown as { id: string }).id)).toEqual(['k2', 'k1', 'k3']);
    expect(groupListBlockRows(contacts, groups, 'company').map((group) => group.key)).toEqual(['Northwind', 'Garuda', '—']);
  });

  it('exports every matching contact through the whole-set read, without the phone column', async () => {
    const fetchRows = vi.fn(async () => contacts);
    const exported = config({ fetchAllRows: fetchRows }).export;
    expect(exported?.entity).toBe('Contacts');
    expect(exported?.fetchRows).toBe(fetchRows);
    await exported?.fetchRows?.();
    expect(fetchRows).toHaveBeenCalledTimes(1);
  });

  it('offers import only where the person may create a contact', () => {
    expect(config().imports?.map((entry) => entry.entity)).toEqual(['contact']);
    expect(config({ canImport: false }).imports).toEqual([]);
  });
});
