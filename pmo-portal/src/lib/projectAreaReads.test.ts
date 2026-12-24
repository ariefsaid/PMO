import { afterEach, describe, expect, it } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import { projectAreaReads } from './projectAreaReads';
import { setHidePricesActive, setPricesHidden } from './priceReadPath';
import type { EarlyIdentity } from './earlyPrimaryRead';
import type { Role } from '@/src/auth/AuthContext';

const identity = (profileRole: Role): EarlyIdentity => ({ userId: 'u1', orgId: 'o1', role: profileRole, profileRole, token: 't', invitePending: false, isCurrent: () => true });
const keys = (role: Role, area?: string, search = '') =>
  projectAreaReads(new QueryClient(), identity(role), 'p1', area, new URLSearchParams(search)).map((read) => read.queryKey);
const pricesKnown = () => { setHidePricesActive(true); setPricesHidden(false, true); };

afterEach(() => { setHidePricesActive(null); setPricesHidden(true, false); });

describe('the reads a project section needs start with the navigation', () => {
  it('(P) Procurement starts its rows and their accounting documents together', () => {
    expect(keys('Finance', 'procurement')).toEqual([['procurements', 'o1', 'by-project-rows', 'p1'], ['erp-purchases', 'o1', 'p1']]);
  });
  it('(N) an Engineer starts no accounting documents', () => {
    expect(keys('Engineer', 'procurement')).toEqual([['procurements', 'o1', 'by-project-rows', 'p1']]);
  });
  it('(P) Issues starts its first page and count with the list keys', () => {
    expect(keys('Admin', 'issues')).toEqual([['incidents', 'o1', 'page', 'all', '', 'any', 'p1', '', 1, 50], ['incidents', 'o1', 'count', 'p1', '']]);
  });
  it('(N) a filtered Issues address starts no unfiltered read', () => {
    expect(keys('Admin', 'issues', 'status=Open')).toEqual([]);
  });
  it('(P) Overview starts the summary, tasks, invoices and purchases for a money role', () => {
    pricesKnown();
    const heads = keys('Admin').map((key) => key[0]);
    expect(heads).toEqual(['tasks', 'project-overview-read', 'salesInvoices', 'procurements']);
    expect(keys('Admin', 'overview')).toEqual(keys('Admin'));
  });
  it('(N) the summary carries prices, so it does not start before the price answer', () => {
    setHidePricesActive(null);
    expect(keys('Admin').map((key) => key[0])).not.toContain('project-overview-read');
  });
  it('(N) an Engineer Overview starts no invoice or purchase read', () => {
    pricesKnown();
    const heads = keys('Engineer').map((key) => key[0]);
    expect(heads).not.toContain('salesInvoices');
    expect(heads).not.toContain('procurements');
  });
  it('(N) a section with its own reads starts none here', () => {
    expect(keys('Admin', 'documents')).toEqual([]);
  });
  it('(P) Tasks starts its tab read and the phases with the keys the tab hooks use', () => {
    expect(keys('Engineer', 'tasks')).toEqual([['tasks', 'o1', 'p1', 'tab'], ['milestones', 'o1', 'p1']]);
  });
  it('(P) Budget starts its lines and versions for Admin, Executive and Finance once prices are known', () => {
    pricesKnown();
    for (const role of ['Admin', 'Executive', 'Finance'] as const) expect(keys(role, 'budget')).toEqual([['budget', 'o1', 'p1'], ['budget-versions', 'o1', 'p1']]);
  });
  it('(N) Budget starts nothing before the price answer', () => {
    setHidePricesActive(null);
    expect(keys('Admin', 'budget')).toEqual([]);
  });
  it('(N) Budget starts nothing for a Project Manager (the lens waits for the project row) or an Engineer', () => {
    pricesKnown();
    expect(keys('Project Manager', 'budget')).toEqual([]);
    expect(keys('Engineer', 'budget')).toEqual([]);
  });
});
