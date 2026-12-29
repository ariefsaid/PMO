import { afterEach, describe, expect, it } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import { projectAreaReads, projectTabCountReads } from './projectAreaReads';
import { setHidePricesActive, setPricesHidden } from './priceReadPath';
import type { EarlyIdentity } from './earlyPrimaryRead';
import type { Role } from '@/src/auth/AuthContext';

const identity = (profileRole: Role): EarlyIdentity => ({ userId: 'u1', orgId: 'o1', role: profileRole, profileRole, token: 't', invitePending: false, isCurrent: () => true });
const keys = (role: Role, area?: string, search = '', scope?: 'inScope' | 'outOfScope') =>
  projectAreaReads(new QueryClient(), identity(role), 'p1', area, new URLSearchParams(search))
    .filter((read) => !(scope === 'inScope' && read.outsideMoneyScope) && !(scope === 'outOfScope' && read.afterMoneyScope)).map((read) => read.queryKey);
const pricesKnown = () => { setHidePricesActive(true); setPricesHidden(false, true); };

afterEach(() => { setHidePricesActive(null); setPricesHidden(true, false); });

describe('the reads a project section needs start with the navigation', () => {
  it('(P) Procurement starts its rows and their accounting documents together', () => {
    expect(keys('Finance', 'procurement')).toEqual([['procurements', 'o1', 'by-project-rows', 'p1'], ['erp-purchases', 'o1', 'p1']]);
  });
  it('(P) the purchase reads of a Project Manager wait for the scope answer, so they never run on a project outside it', () => {
    expect(keys('Project Manager', 'procurement', '', 'inScope').map((key) => key[0])).toEqual(['money-projects', 'procurements', 'erp-purchases']);
    expect(keys('Project Manager', 'procurement', '', 'outOfScope').map((key) => key[0])).toEqual(['money-projects', 'tasks', 'milestones']);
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
  it('(P) Activity starts the reads of the Overview it draws behind its drawer (#3757)', () => {
    pricesKnown();
    expect(keys('Admin', 'activity')).toEqual(keys('Admin', 'overview'));
    expect(keys('Engineer', 'history')).toEqual(keys('Engineer', 'overview'));
  });
  it('(P) an old address starts the reads of the section it opens', () => {
    pricesKnown();
    for (const old of ['billing', 'work-orders']) expect(keys('Admin', old)).toEqual(keys('Admin', 'contract'));
    for (const old of ['schedule', 'team', 'stock', 'margin', 'boq']) expect(keys('Admin', old)).toEqual(keys('Admin', 'overview'));
    expect(keys('Admin', 'billing').length).toBeGreaterThan(0);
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
  it('(P) Budget starts its versions (not the unused total) for Admin, Executive and Finance once prices are known', () => {
    pricesKnown();
    for (const role of ['Admin', 'Executive', 'Finance'] as const) expect(keys(role, 'budget')).toEqual([['budget-versions', 'o1', 'p1']]);
  });
  it('(N) Budget starts nothing before the price answer', () => {
    setHidePricesActive(null);
    expect(keys('Admin', 'budget')).toEqual([]);
  });
  it('(P) Budget starts the money scope and then the versions for a Project Manager', () => {
    pricesKnown();
    expect(keys('Project Manager', 'budget', '', 'inScope')).toEqual([['money-projects', 'u1'], ['budget-versions', 'o1', 'p1']]);
  });
  it('(P) Contract starts the money scope and then the contract summary for a Project Manager, after the price answer', () => {
    pricesKnown();
    expect(keys('Project Manager', 'contract', '', 'inScope').map((key) => key[0])).toEqual(['money-projects', 'project-overview-read', 'salesInvoices', 'work-order-billing', 'work-orders', 'project-drawdown', 'work-order-lines', 'work-order-acceptances', 'progress-claims', 'billing-reconciliation']);
    setHidePricesActive(null);
    expect(keys('Project Manager', 'contract', '', 'inScope').map((key) => key[0])).toEqual(['money-projects']);
  });
  it('(P) Contract starts the contract summary, invoices and order billing at once for the roles that see every project\'s money', () => {
    pricesKnown();
    for (const role of ['Admin', 'Executive', 'Finance'] as const) {
      const reads = projectAreaReads(new QueryClient(), { ...identity(role), managerId: 'm1' }, 'p1', 'contract', new URLSearchParams());
      expect(reads.map((read) => [read.queryKey, Boolean(read.afterMoneyScope)])).toEqual([[['project-overview-read', 'o1', 'p1', { money: true, commitments: false, budget: false }], false], [['salesInvoices', 'o1', 'p1'], false], [['work-order-billing', 'o1', 'p1'], false],
        // The contract value waits for the orders too: they used to start only once the section had been drawn (#3512).
        [['work-orders', 'o1', 'p1', 'u1', role, 'm1'], false],
        // The parts lower on the section ask for these keys; they used to start only after the top was drawn (#3757).
        [['project-drawdown', 'o1', 'p1'], false], [['work-order-lines', 'o1', 'project', 'p1'], false], [['work-order-acceptances', 'o1', 'p1'], false], [['progress-claims', 'o1', 'p1'], false], [['billing-reconciliation', 'o1', 'p1', null, 'page', 0], false]]);
    }
  });
  it('(P) an address that names a claim starts the drawer reads with the first reads of the page (#3512)', () => {
    pricesKnown();
    const drawer = [['claim-billing-trace', 'o1', 'c1', 'p1'], ['project-documents', 'o1', 'p1']];
    for (const type of ['billingClaim', 'workOrderClaim']) {
      for (const tab of ['contract', 'billing', 'work-orders']) expect(keys('Finance', tab, `open=c1&openType=${type}`)).toEqual(expect.arrayContaining(drawer));
      const manager = projectAreaReads(new QueryClient(), identity('Project Manager'), 'p1', 'contract', new URLSearchParams(`open=c1&openType=${type}`));
      expect(manager.filter((read) => ['claim-billing-trace', 'project-documents'].includes(String(read.queryKey[0]))).map((read) => read.afterMoneyScope)).toEqual([true, true]);
    }
  });
  it('(N) an address that names no claim starts no drawer read', () => {
    pricesKnown();
    for (const search of ['', 'openType=billingClaim', 'open=c1', 'open=c1&openType=contractBoq']) {
      const heads = keys('Finance', 'contract', search).map((key) => key[0]);
      expect(heads).not.toContain('claim-billing-trace');
      expect(heads).not.toContain('project-documents');
    }
    setHidePricesActive(null);
    expect(keys('Finance', 'contract', 'open=c1&openType=billingClaim')).toEqual([]);
  });
  it('(N) Contract starts nothing before the price answer', () => {
    setHidePricesActive(null);
    expect(keys('Admin', 'contract')).toEqual([]);
  });
  it('(P) Orders starts its table with the key of the page hook, with money only for the roles that may see it', () => {
    pricesKnown();
    expect(keys('Admin', 'orders')).toEqual([['work-order-plan-vs-actual', 'o1', 'project-table', 'p1', 'u1', 'Admin', true, true], ['milestones', 'o1', 'p1'], ['project-budget-positions', 'o1', 'p1']]);
    expect(keys('Engineer', 'orders')).toEqual([['work-order-plan-vs-actual', 'o1', 'project-table', 'p1', 'u1', 'Engineer', false, false], ['milestones', 'o1', 'p1']]);
    const manager = projectAreaReads(new QueryClient(), identity('Project Manager'), 'p1', 'orders', new URLSearchParams());
    // On a project outside their scope the same table starts without the money figures.
    expect(manager.map((read) => [read.queryKey.slice(-2), Boolean(read.afterMoneyScope), Boolean(read.outsideMoneyScope)])).toEqual([
      [['money-projects', 'u1'], false, false], [[true, true], true, false], [[false, false], false, true],
    ]);
  });
  it('(N) Orders starts nothing before the price answer', () => {
    setHidePricesActive(null);
    expect(keys('Admin', 'orders')).toEqual([]);
  });
  it('(P) the figures of a Project Manager wait for the scope answer, the scope read itself does not', () => {
    pricesKnown();
    const reads = projectAreaReads(new QueryClient(), identity('Project Manager'), 'p1', 'budget', new URLSearchParams());
    expect(reads.filter((read) => !read.outsideMoneyScope).map((read) => Boolean(read.afterMoneyScope))).toEqual([false, true]);
  });
  it('(P) an Engineer who opens Budget or Contract lands on the Overview, so its tasks and phases start', () => {
    pricesKnown();
    for (const area of ['budget', 'contract']) expect(keys('Engineer', area)).toEqual([['tasks', 'o1', 'p1'], ['milestones', 'o1', 'p1']]);
  });
  it('(N) an Engineer role that has the Contract section starts no Overview read there', () => {
    const reads = projectAreaReads(new QueryClient(), { ...identity('Engineer'), builtInRoleKey: 'quantity_surveyor' }, 'p1', 'contract', new URLSearchParams());
    expect(reads).toEqual([]);
  });
  it('(P) a Project Manager outside the project lands on the Overview from Budget, Contract and Procurement', () => {
    for (const area of ['budget', 'contract', 'procurement']) {
      const outside = projectAreaReads(new QueryClient(), identity('Project Manager'), 'p1', area, new URLSearchParams()).filter((read) => read.outsideMoneyScope);
      expect(outside.map((read) => read.queryKey)).toEqual([['tasks', 'o1', 'p1'], ['milestones', 'o1', 'p1']]);
    }
    expect(keys('Admin', 'procurement').map((key) => key[0])).not.toContain('tasks');
  });
  // Outside the scope the server refuses the money summary, so asking for it first cost a failed read and a second one (#3785).
  it('(P) the Overview of a Project Manager asks for money only after the scope answer', () => {
    pricesKnown();
    const reads = projectAreaReads(new QueryClient(), identity('Project Manager'), 'p1', 'overview', new URLSearchParams());
    expect(reads.map((read) => [read.queryKey[0], Boolean(read.afterMoneyScope), Boolean(read.outsideMoneyScope)])).toEqual([
      ['money-projects', false, false], ['tasks', false, false],
      ['project-overview-read', true, false], ['salesInvoices', true, false], ['procurements', true, false],
      ['project-overview-read', false, true],
    ]);
    // The page looks for the summary under one key, whatever its scope.
    expect(reads.at(-1)?.queryKey).toEqual(reads[2].queryKey);
  });
});

describe('the tab counts start with the navigation (#2133)', () => {
  it('(P) one read for a role that sees purchases on every project', () => {
    for (const role of ['Admin', 'Executive', 'Finance', 'Engineer'] as const) {
      expect(projectTabCountReads(identity(role), 'p1').map((read) => [read.queryKey, Boolean(read.afterMoneyScope), Boolean(read.outsideMoneyScope)]))
        .toEqual([[['project-tab-counts', 'o1', 'p1', true], false, false]]);
    }
  });
  it('(N) a Project Manager outside the project does not ask for its purchases, so each answer to the scope starts one read', () => {
    expect(projectTabCountReads(identity('Project Manager'), 'p1').map((read) => [read.queryKey, Boolean(read.afterMoneyScope), Boolean(read.outsideMoneyScope)]))
      .toEqual([[['project-tab-counts', 'o1', 'p1', true], true, false], [['project-tab-counts', 'o1', 'p1', false], false, true]]);
  });
});
