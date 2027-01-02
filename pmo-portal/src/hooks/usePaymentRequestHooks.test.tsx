import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { CLIENT_FUNCTIONS } from '@/src/lib/paymentRequests/contract.testkit';

const calls = vi.hoisted(() => [] as [string, unknown[]][]);
const session = vi.hoisted(() => ({ orgId: 'org-1' as string | undefined }));
vi.mock('@/src/lib/repositories', () => {
  const recorder = (group: string) => new Proxy({}, { get: (_target, method: string) => (...args: unknown[]) => { calls.push([`${group}.${method}`, args]); return Promise.resolve({ rows: [] }); } });
  return { repositories: { paymentRequests: recorder('paymentRequests'), paymentLists: recorder('paymentLists'), accountingReferences: recorder('accountingReferences') } };
});
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: session.orgId ? { id: 'u1', org_id: session.orgId } : null }) }));

import * as hooks from './useProcurementRecords';

const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
const wrap = (qc: QueryClient) => ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;

/** Each read with its key and the repository call it makes. */
const READS: [string, () => unknown, readonly unknown[], string, unknown[]][] = [
  ['settings', () => hooks.usePaymentRequestSettings(), ['payment-requests', 'org-1', 'settings'], 'paymentRequests.readSettings', []],
  ['list', () => hooks.usePaymentRequests({ group: 'mine' }), ['payment-requests', 'org-1', 'list', { group: 'mine' }], 'paymentRequests.list', [{ group: 'mine' }, null]],
  ['request', () => hooks.usePaymentRequest('r'), ['payment-requests', 'org-1', 'request', 'r'], 'paymentRequests.get', ['r']],
  ['context', () => hooks.usePaymentRequestContext({ procurementId: 'p' }), ['payment-requests', 'org-1', 'context', { procurementId: 'p' }], 'paymentRequests.context', [{ procurementId: 'p' }]],
  ['fast track bills', () => hooks.useFastTrackBills(), ['payment-requests', 'org-1', 'fast-track-bills'], 'paymentRequests.fastTrackBills', []],
  ['bill files', () => hooks.usePaymentRequestBillFiles('p'), ['payment-requests', 'org-1', 'bill-files', 'p'], 'paymentRequests.billFiles', ['p']],
  ['import result', () => hooks.usePaymentRequestImportResult('b'), ['payment-requests', 'org-1', 'import-result', 'b'], 'paymentRequests.importResult', ['b']],
  ['lists', () => hooks.usePaymentLists(), ['payment-lists', 'org-1', 'list'], 'paymentLists.list', [null]],
  ['one list', () => hooks.usePaymentList('l'), ['payment-lists', 'org-1', 'detail', 'l'], 'paymentLists.get', ['l']],
  ['candidates', () => hooks.usePaymentListCandidates('l', 'alpha'), ['payment-lists', 'org-1', 'candidates', 'l', 'alpha'], 'paymentLists.candidates', ['l', 'alpha', null]],
  ['counts', () => hooks.usePaymentRequestCounts('2026-12-01'), ['payment-requests', 'org-1', 'counts', '2026-12-01'], 'accountingReferences.krCounts', ['2026-12-01']],
];

beforeEach(() => { calls.length = 0; session.orgId = 'org-1'; });

describe('payment request reads', () => {
  it.each(READS)('%s has a fixed key with the organisation and makes one call', async (_name, useRead, key, method, args) => {
    const qc = client();
    renderHook(useRead, { wrapper: wrap(qc) });
    await waitFor(() => expect(calls).toEqual([[method, args]]));
    expect(qc.getQueryCache().getAll().map((query) => query.queryKey)).toEqual([key]);
  });

  it.each(READS)('%s does not ask without an organisation', async (_name, useRead) => {
    session.orgId = undefined;
    renderHook(useRead, { wrapper: wrap(client()) });
    await act(async () => { await Promise.resolve(); });
    expect(calls).toEqual([]);
  });

  it('a record that is not chosen yet is not read', async () => {
    renderHook(() => [hooks.usePaymentRequest(undefined), hooks.usePaymentList(undefined), hooks.usePaymentRequestBillFiles(undefined), hooks.usePaymentRequestImportResult(undefined), hooks.usePaymentListCandidates(undefined, '')], { wrapper: wrap(client()) });
    await act(async () => { await Promise.resolve(); });
    expect(calls).toEqual([]);
  });
});

describe('payment request writes', () => {
  const write = async (pick: () => { mutateAsync: (input: never) => Promise<unknown> }, input: unknown) => {
    const qc = client();
    const refreshed: unknown[] = [];
    vi.spyOn(qc, 'invalidateQueries').mockImplementation(async (filter) => { refreshed.push(filter?.queryKey); });
    const { result } = renderHook(pick, { wrapper: wrap(qc) });
    await act(async () => { await result.current.mutateAsync(input as never); });
    return refreshed;
  };

  it.each([
    ['saveDraft', { fields: { amount: 1 }, requestId: 'r' }, [{ amount: 1 }, { requestId: 'r' }]], ['attach', { requestId: 'r' }, [{ requestId: 'r' }]],
    ['upload', { requestId: 'r', file: 'f' }, [{ orgId: 'org-1', requestId: 'r', file: 'f' }]], ['detach', { documentId: 'd', fileId: 'f' }, ['d', 'f']],
    ['send', 'r', ['r']], ['cancel', { id: 'r', reason: 'x' }, ['r', 'x']], ['decide', { stepId: 's', decision: 'approve', seen: 'h' }, [{ stepId: 's', decision: 'approve', seen: 'h' }]],
    ['recordMatchLines', { requestId: 'r', lines: [], seen: 'h' }, ['r', [], 'h']], ['takeOver', 'r', ['r']], ['linkOrder', { id: 'r', procurementId: 'p' }, ['r', 'p']],
    ['moveRoute', { id: 'r', handling: 'urgent', reason: 'x' }, ['r', 'urgent', 'x']], ['setFirstPaymentTax', { invoiceId: 'b', withheldType: null, withheldAmount: 0 }, ['b', null, 0]],
    ['saveSettings', { enabled: true }, [{ enabled: true }]], ['saveRequiredDocument', { kind: 'goods', name: 'x' }, [{ kind: 'goods', name: 'x' }]], ['archiveRequiredDocument', 'd', ['d']],
    ['saveStepPeople', { step: 'tax', userIds: [], expectedUserIds: ['u'] }, ['tax', [], ['u']]], ['refreshHolders', undefined, []],
    ['erpBillFacts', 'r', ['r']], ['importPreview', [], [[]]], ['importSave', { rows: [] }, [{ rows: [] }]],
  ] as const)('a request write calls paymentRequests.%s', async (method, input, args) => {
    const refreshed = await write(() => hooks.usePaymentRequestMutations()[method] as never, input);
    expect(calls).toEqual([[`paymentRequests.${method}`, args]]);
    // A preview and the facts for the connected system change nothing.
    if (['erpBillFacts', 'importPreview'].includes(method)) expect(refreshed).toEqual([]);
    else expect(refreshed).toContainEqual(['payment-requests', 'org-1']);
  });

  it.each([
    ['create', { title: 't', plannedDate: null }, ['t', null]], ['addFromPurchases', { listId: 'l', purchaseIds: ['p'] }, ['l', ['p']]], ['addItems', { listId: 'l', items: [] }, ['l', []]],
    ['remove', { lineId: 'n', comment: 'Withdrawn' }, ['n', 'Withdrawn']], ['move', { lineId: 'n', position: 2 }, ['n', 2]], ['setDate', { lineId: 'n', plannedDate: null }, ['n', null]], ['setPlannedDate', { listId: 'l', plannedDate: null }, ['l', null]], ['send', { listId: 'l', deciderId: 'u' }, ['l', 'u']],
    ['recall', 'l', ['l']], ['decide', { lineId: 'n', decision: 'pay' }, ['n', 'pay', undefined]], ['markRestPay', 'l', ['l']], ['recordPayment', { lineId: 'n' }, [{ lineId: 'n' }]],
  ] as const)('a list write calls paymentLists.%s and refreshes the lists', async (method, input, args) => {
    const refreshed = await write(() => hooks.usePaymentListMutations()[method] as never, input);
    expect(calls).toEqual([[`paymentLists.${method}`, args]]);
    expect(refreshed).toContainEqual(['payment-lists', 'org-1']);
  });

  it.each([
    ['set', { entity: 'bill', entityId: 'b', reference: 'x' }, ['bill', 'b', 'x']], ['importPreview', [], [[]]], ['importSave', [], [[]]], ['exportRows', { from: 'a', to: 'b' }, ['a', 'b', undefined]],
  ] as const)('a reference write calls accountingReferences.%s', async (method, input, args) => {
    await write(() => hooks.useAccountingReferenceMutations()[method] as never, input);
    expect(calls).toEqual([[`accountingReferences.${method}`, args]]);
  });

  it('a decision refreshes what waits for the person and the purchase that gets the bill', async () => {
    const refreshed = await write(() => hooks.usePaymentRequestMutations().decide as never, { stepId: 's', decision: 'approve' });
    expect(refreshed).toEqual(expect.arrayContaining([['payment-requests', 'org-1'], ['waiting-decisions', 'org-1'], ['procurement', 'org-1'], ['procurements', 'org-1']]));
  });

  it('a payment from a list refreshes the purchases and the claims', async () => {
    const refreshed = await write(() => hooks.usePaymentListMutations().recordPayment as never, { lineId: 'n' });
    expect(refreshed).toEqual(expect.arrayContaining([['procurement', 'org-1'], ['procurements', 'org-1'], ['expense-claims', 'org-1']]));
  });
});

it('every function of the contract has a hook', () => {
  const covered = new Set(READS.map(([, , , method]) => method));
  const source = Object.entries(CLIENT_FUNCTIONS).flatMap(([group, methods]) => Object.keys(methods).map((method) => `${group}.${method}`));
  const { result } = renderHook(() => ({ paymentRequests: hooks.usePaymentRequestMutations(), paymentLists: hooks.usePaymentListMutations(), accountingReferences: hooks.useAccountingReferenceMutations() }), { wrapper: wrap(client()) });
  for (const [group, mutations] of Object.entries(result.current)) for (const method of Object.keys(mutations)) covered.add(`${group}.${method}`);
  expect(source.filter((name) => !covered.has(name))).toEqual([]);
});
