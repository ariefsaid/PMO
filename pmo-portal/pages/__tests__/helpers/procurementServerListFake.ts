/**
 * Test stand-in for `@/src/hooks/useProcurementServerList` (PERF-1130): answers the server list's reads from the rows
 * a test already hands the (mocked) `useProcurements` / `useErpPurchases`, computed by the browser-formula oracle that
 * the 2877 differential holds the SQL to. A page test keeps asserting what the person sees for its fixture rows.
 *
 *   vi.mock('@/src/hooks/useProcurementServerList', () => import('@/pages/__tests__/helpers/procurementServerListFake'));
 */
import { useCallback } from 'react';
import { useProcurements } from '@/src/hooks/useProcurements';
import { useErpPurchases } from '@/src/hooks/useErpPurchases';
import { useAuth } from '@/src/auth/useAuth';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { useMayOrderPurchases } from '@/src/hooks/useOrderJobRoles';
import { usePurchaseCaseRead } from '@/src/hooks/usePurchaseCaseRead';
import { useMaySeePrices } from '@/src/hooks/useHidePrices';
import { browserProcurementList, type OracleFilters } from '@/src/lib/procurement/__tests__/serverListOracle';
import type { ProcurementWithRefs } from '@/src/lib/db/procurements';
import type { ProcurementListFigures, ProcurementListPage, ProcurementListSort, ProcurementPageRow } from '@/src/lib/db/procurementList';
import type { ProcurementErpDocument } from '@/src/lib/procurement/rowDerivations';

const NONE: never[] = [];
/** One answer per input, so a re-render hands back the same objects (as react-query's structural sharing does). */
const answers = new WeakMap<object, Map<string, unknown>>();
function remembered<T>(inputs: { rows: object; documents: unknown; viewer: object }, key: unknown[], make: () => T): T {
  let byKey = answers.get(inputs.rows);
  if (!byKey) answers.set(inputs.rows, (byKey = new Map()));
  // Mocks often hand a fresh documents array per call: key on its content, not its identity.
  const text = JSON.stringify([inputs.viewer, inputs.documents, ...key]);
  if (!byKey.has(text)) byKey.set(text, make());
  return byKey.get(text) as T;
}

type Filters = OracleFilters & { scope?: 'page'; id?: string; categoryLabels?: Record<string, string> };

function useInputs() {
  const proc = useProcurements({ withRefs: true, withSharedDetails: true });
  const erp = useErpPurchases(undefined);
  const { realRole } = useEffectiveRole();
  const { currentUser } = useAuth();
  const viewer = {
    role: realRole ?? null,
    userId: currentUser?.id ?? null,
    mayOrder: useMayOrderPurchases(),
    mayReadAllCases: usePurchaseCaseRead(),
    maySeePrices: useMaySeePrices(),
  };
  const rows = (proc.data ?? NONE) as ProcurementWithRefs[];
  const documents = ((erp?.data ?? NONE) as ProcurementErpDocument[]);
  return { proc, rows, documents, viewer };
}

type Inputs = ReturnType<typeof useInputs>;

function compute(inputs: Inputs, filters: Filters, sort?: ProcurementListSort) {
  const labels = filters.categoryLabels;
  return browserProcurementList(inputs.rows, inputs.documents, inputs.viewer, filters, sort, labels ? (category) => labels[category ?? ''] ?? category ?? '' : undefined);
}

function withDocuments(inputs: Inputs, row: ProcurementWithRefs): ProcurementPageRow {
  return remembered(inputs, ['row', row.id], () => drawn(inputs, row));
}

function drawn(inputs: Inputs, row: ProcurementWithRefs): ProcurementPageRow {
  const linked = inputs.viewer.maySeePrices ? inputs.documents.filter((document) => document.procurementId === row.id) : [];
  return { ...row, linkedDocuments: linked };
}

function page(inputs: Inputs, filters: Filters, sort: ProcurementListSort | undefined, offset: number, limit: number | null): ProcurementListPage {
  return remembered(inputs, ['page', filters, sort ?? null, offset, limit], () => computePage(inputs, filters, sort, offset, limit));
}

function computePage(inputs: Inputs, filters: Filters, sort: ProcurementListSort | undefined, offset: number, limit: number | null): ProcurementListPage {
  const byId = new Map(inputs.rows.map((row) => [row.id, row]));
  if (filters.id) {
    const result = compute(inputs, {}, undefined);
    const inScope = result.derivation.has(filters.id) && byId.has(filters.id);
    return { total: inScope ? 1 : 0, rows: inScope ? [withDocuments(inputs, byId.get(filters.id)!)] : [] };
  }
  const result = compute(inputs, filters, sort);
  const ids = filters.scope === 'page' ? result.pageIds : result.tableIds;
  const window = limit === null ? ids.slice(offset) : ids.slice(offset, offset + limit);
  return { total: ids.length, rows: window.map((id) => withDocuments(inputs, byId.get(id)!)) };
}

function figures(inputs: Inputs, filters: Filters): ProcurementListFigures {
  return remembered(inputs, ['figures', filters], () => computeFigures(inputs, filters));
}

function computeFigures(inputs: Inputs, filters: Filters): ProcurementListFigures {
  const result = compute(inputs, filters);
  const projects = new Map<string, { value: string; name: string; short_name: string | null }>();
  for (const row of result.all) {
    if (row.project_id && row.project) projects.set(row.project_id, { value: row.project_id, name: row.project.name, short_name: row.project.short_name ?? null });
  }
  const { options, ...rest } = result.figures;
  return { ...rest, options: { ...options, projects: [...projects.values()] } } as ProcurementListFigures;
}

const query = <T,>(inputs: Inputs, data: T) => ({
  data: inputs.proc.isPending || inputs.proc.isError ? undefined : data,
  isPending: Boolean(inputs.proc.isPending),
  isError: Boolean(inputs.proc.isError),
  isFetching: false,
  refetch: inputs.proc.refetch ?? (() => Promise.resolve()),
});

const idle = { data: undefined, isPending: true, isError: false, isFetching: false, refetch: () => Promise.resolve() };

export function useProcurementListFigures(filters: Filters, enabled = true) {
  const inputs = useInputs();
  return enabled ? query(inputs, figures(inputs, filters)) : idle;
}

export function useProcurementListPage(filters: Filters, sort: ProcurementListSort | undefined, offset: number, limit: number, enabled = true) {
  const inputs = useInputs();
  return enabled ? query(inputs, page(inputs, filters, sort, offset, limit)) : idle;
}

export function useProcurementListAll(filters: Filters, enabled: boolean) {
  const inputs = useInputs();
  return enabled ? query(inputs, page(inputs, { ...filters, scope: 'page' }, undefined, 0, null)) : idle;
}

export function useProcurementListLoader() {
  const inputs = useInputs();
  return useCallback(async (filters: Filters, sort?: ProcurementListSort, offset = 0, limit: number | null = null) => page(inputs, filters, sort, offset, limit), [inputs]);
}

export function useProcurementListRow(id: string | null, enabled: boolean) {
  const inputs = useInputs();
  return enabled && id ? query(inputs, page(inputs, { id }, undefined, 0, 1).rows[0] ?? null) : idle;
}
