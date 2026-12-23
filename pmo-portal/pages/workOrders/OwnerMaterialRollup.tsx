import React from 'react';
import { Link, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { ListPage } from '@/src/components/templates/ListPage';
import { ProjectSearchField } from '@/src/components/projects/ProjectSearchField';
import { Icon } from '@/src/components/blocks/Icon';
import { ListState } from '@/src/components/blocks/ListState';
import { DataTable, PaginationFooter, type Column } from '@/src/components/templates/table';
import { parsePageParam, useClampPage } from '@/src/hooks/usePageParam';
import { useMaterialRollup, useOrderNumbers, useSectionStages } from '@/src/hooks/useOwnerMaterial';
import { useWorkOrderProjectChoices } from '@/src/hooks/useWorkOrderProjectChoices';
import { MATERIAL_PAGE_SIZE, type MaterialRollupRow } from '@/src/lib/repositories/ownerMaterial';
import { useTerms } from '@/src/lib/i18n/terms';
import { isDenied, locationLabel, pct } from '@/src/lib/ownerMaterialFormat';
import { usePageSize } from '@/src/hooks/usePageSize';

/**
 * The Materials view of Work Orders (#3010): one row per work order of a project with the server's stage percentages
 * (requested, owner set-aside, received, issued, closing) and its conservative reconciliation step; a row opens its
 * locations with each location's step and a link to its stages. Nothing here is computed in the browser, and no
 * quantity is totalled across units (the rollup carries percentages only). One page request per page, paged by the address.
 */
export const OwnerMaterialRollup: React.FC<{ sectionNavigation?: React.ReactNode }> = ({ sectionNavigation }) => {
  const { t } = useTranslation('ownerMaterial');
  const terms = useTerms();
  const [params, setParams] = useSearchParams();
  const choices = useWorkOrderProjectChoices(true);
  // The project in the address, else the only one the reader can see; with several and none chosen, the reader is asked.
  const projectId = (choices.data ?? []).find((p) => p.value === params.get('project'))?.value ?? (choices.data?.length === 1 ? choices.data[0].value : undefined);
  const page = parsePageParam(params.get('mpage') ?? '');
  const [pageSize, setPageSize] = usePageSize(MATERIAL_PAGE_SIZE, { sizeKey: 'mpageSize', pageKey: 'mpage' });
  const edit = (fn: (n: URLSearchParams) => void, options?: { replace: boolean }) => setParams((c) => { const n = new URLSearchParams(c); fn(n); return n; }, options);
  const setPage = (next: number, options?: { replace: boolean }) => edit((n) => { if (next > 1) n.set('mpage', String(next)); else n.delete('mpage'); }, options);
  const q = useMaterialRollup(projectId, page, ...(pageSize === MATERIAL_PAGE_SIZE ? [] : [pageSize] as const));
  useClampPage(page, q.data?.total, pageSize, setPage);
  // The rollup carries one number per work order; people know an order by the owner's number, so both are read for the page.
  const numbers = useOrderNumbers((q.data?.rows ?? []).map((r) => r.workOrderId));
  const names = (r: MaterialRollupRow): OrderNames => orderNames(r, numbers.data?.find((n) => n.workOrderId === r.workOrderId));
  const open = params.get('open');
  // Only a work order on this page opens; an unknown id in the address reads nothing.
  const expandedId = (q.data?.rows ?? []).some((r) => r.workOrderId === open) ? open : undefined;
  const locations = useSectionStages(expandedId ?? undefined);
  const toggle = (id: string) => edit((n) => { if (open === id) n.delete('open'); else n.set('open', id); });

  const note = (key: string, node: React.ReactNode): RollupTableRow => ({ key, testId: '', order: node, sections: null, requested: null, setAside: null, received: null, issued: null, closing: null, step: null });
  const rows: RollupTableRow[] = (q.data?.rows ?? []).flatMap((r) => {
    const namesOf = names(r);
    const list: RollupTableRow[] = [{
      key: r.workOrderId,
      testId: `omr-row-${r.workOrderId}`,
      order: (
        <span className="block">
          <button type="button" onClick={() => toggle(r.workOrderId)} aria-expanded={expandedId === r.workOrderId} className="flex min-h-8 w-full items-start gap-2 text-left focus-visible:outline-2 focus-visible:outline-ring"
            aria-label={expandedId === r.workOrderId ? t('rollup.collapse', 'Hide locations of {{wo}}', { wo: namesOf.label }) : t('rollup.expand', 'Locations of {{wo}}', { wo: namesOf.label })}>
            <Icon name="chev" aria-hidden className={`mt-1 size-3.5 shrink-0 ${expandedId === r.workOrderId ? 'rotate-90' : ''}`} />
            <span className="min-w-0">
              <Identity row={r} names={namesOf} />
              <Unplaced n={r.unallocatedMovementCount} />
              <Partial n={r.partialSectionCount} scope="order" />
            </span>
          </button>
        </span>
      ),
      sections: <span data-testid="omr-sections">{r.sectionCount}</span>,
      requested: <span data-testid="omr-requested">{pct(r.requestedPct)}</span>,
      setAside: <span data-testid="omr-set-aside">{pct(r.setAsidePct)}</span>,
      received: <span data-testid="omr-received">{pct(r.receivedPct)}</span>,
      issued: <span data-testid="omr-issued">{pct(r.issuedPct)}</span>,
      closing: <span data-testid="omr-closing">{pct(r.closingPct)}</span>,
      step: <span data-testid="omr-step">{r.reconciliationStep ? `${r.reconciliationStep} · ${pct(r.reconciliationPct)}` : '—'}</span>,
    }];
    if (expandedId !== r.workOrderId) return list;
    if (locations.isPending) list.push(note(`loading-${r.workOrderId}`, <ListState variant="loading" rows={2} />));
    else if (locations.isError) list.push(note(`error-${r.workOrderId}`, <ListState variant="error" title={t('rollup.locationsError', 'The locations could not be loaded.')} onRetry={() => void locations.refetch()} />));
    else if ((locations.data ?? []).length === 0) list.push(note(`empty-${r.workOrderId}`, <span className="text-control text-muted-foreground">{t('rollup.noLocations', 'No locations yet.')}</span>));
    else for (const s of locations.data ?? []) {
      list.push({
        key: `location-${s.sectionId}`,
        testId: `omr-location-${s.sectionId}`,
        order: (
          <span className="block pl-6">
            <span className="block text-foreground">{locationLabel(s.code, s.name)}</span>
            <Partial n={s.skippedSourceRows} scope="location" />
            <Link to={`/work-orders/${r.workOrderId}/material?section=${s.sectionId}`} className="inline-flex min-h-8 items-center text-control text-primary-text hover:underline">
              {t('rollup.openStages', 'Open stages')}
            </Link>
          </span>
        ),
        sections: <span data-testid="omr-loc-lines">{t('rollup.lines', { count: s.lineCount, defaultValue_one: '{{count}} line', defaultValue_other: '{{count}} lines' })}</span>,
        requested: <span data-testid="omr-loc-requested">{pct(s.requestedPct)}</span>,
        setAside: pct(s.setAsidePct),
        received: <span data-testid="omr-loc-received">{pct(s.receivedPct)}</span>,
        issued: pct(s.issuedPct),
        closing: pct(s.closingPct),
        step: <span data-testid="omr-location-step">{s.step ? `${s.step} · ${pct(s.stepPct)}` : t('notStarted', 'Not started')}</span>,
      });
    }
    return list;
  });

  const columns: Column<RollupTableRow>[] = [
    { key: 'workOrder', header: t('rollup.workOrder', 'Work order'), stickyLeft: true, size: 240, cell: (r) => r.order },
    { key: 'sections', header: t('rollup.sections', 'Locations'), align: 'num', size: 96, keepWhenBlank: true, cell: (r) => r.sections },
    { key: 'requested', header: t('col.requested', 'Requested'), align: 'num', size: 96, keepWhenBlank: true, cell: (r) => r.requested },
    { key: 'setAside', header: t('col.setAside', 'Owner set-aside'), align: 'num', size: 112, keepWhenBlank: true, cell: (r) => r.setAside },
    { key: 'received', header: t('col.received', 'Received'), align: 'num', size: 96, keepWhenBlank: true, cell: (r) => r.received },
    { key: 'issued', header: t('col.issued', 'Issued'), align: 'num', size: 96, keepWhenBlank: true, cell: (r) => r.issued },
    { key: 'closing', header: t('col.closing', 'Closing stock'), align: 'num', size: 112, keepWhenBlank: true, cell: (r) => r.closing },
    { key: 'step', header: t('reconciliation', 'Material reconciliation'), size: 200, keepWhenBlank: true, cell: (r) => r.step },
  ];

  let body: React.ReactNode;
  if (choices.isError) body = <ListState variant="error" title={t('rollup.error', 'The material rollup could not be loaded.')} onRetry={() => void choices.refetch()} />;
  else if (choices.isSuccess && !projectId) body = <p className="p-[var(--panel-inset)] text-control text-muted-foreground" data-testid="omr-choose">{choices.data?.length ? t('rollup.chooseProject', 'Choose a project to see its material.') : t('rollup.noProject', 'No project to show.')}</p>;
  else if (choices.isPending || q.isPending) body = <div className="p-[var(--panel-inset)]"><ListState variant="loading" rows={5} /></div>;
  else if (q.isError && isDenied(q.error)) body = <p role="alert" className="p-[var(--panel-inset)] text-control text-muted-foreground" data-testid="omr-denied">{t('rollup.denied', "You can't view the material rollup.")}</p>;
  else if (q.isError) body = <div className="p-[var(--panel-inset)]"><ListState variant="error" title={t('rollup.error', 'The material rollup could not be loaded.')} onRetry={() => void q.refetch()} /></div>;
  else if (q.data.total === 0) body = <p className="p-[var(--panel-inset)] text-control text-muted-foreground" data-testid="omr-empty">{t('rollup.empty', 'No work order of this project has material planned.')}</p>;
  else body = (
    <>
      <DataTable<RollupTableRow>
        embedded
        sortable={false}
        rows={rows}
        columns={columns}
        rowKey={(r) => r.key}
        rowTestId={(r) => r.testId}
        tableId="owner-material-rollup"
        accessibleName={t('rollup.tableLabel', 'Material progress by work order')}
      />
      <PaginationFooter pagination={{ page, pageSize, onPageChange: (p) => setPage(p), onPageSizeChange: setPageSize }} total={q.data.total} shown={q.data.rows.length} />
    </>
  );

  // The list frame every list uses, so the Materials tab keeps the SPK tab's frame and padding.
  return (
    <ListPage forceFrame bodyInset={false} title={terms.clientWorkOrder} sectionNavigation={sectionNavigation}
      filters={(choices.data?.length ?? 0) > 1 ? (
        <div className="w-full sm:w-72">
          <ProjectSearchField label={t('rollup.project', 'Project')} hideLabel value={projectId ?? ''} noneLabel={t('rollup.chooseProjectShort', 'Choose a project')} required
            selected={(choices.data ?? []).filter((p) => p.value === projectId).map((p) => ({ id: p.value, name: p.label }))[0] ?? null}
            onChange={(v) => edit((n) => { n.set('project', v); n.delete('mpage'); n.delete('open'); })} />
        </div>
      ) : undefined}>
      <section aria-label={t('rollup.title', 'Materials')} data-testid="owner-material-rollup">{body}</section>
    </ListPage>
  );
};

/** One row of the rollup table: a work order, a location under it, or the note that says why neither is there. */
interface RollupTableRow {
  key: string;
  /** The row's `data-testid`; empty for a note row, which no selector names. */
  testId: string;
  order: React.ReactNode;
  sections: React.ReactNode;
  requested: React.ReactNode;
  setAside: React.ReactNode;
  received: React.ReactNode;
  issued: React.ReactNode;
  closing: React.ReactNode;
  step: React.ReactNode;
}

interface OrderNames { label: string; ours: string | null }
/** The owner's order number leads; our own number follows when it is a different one. Without the number read, the rollup's own. */
const orderNames = (row: MaterialRollupRow, n: { clientPoNumber: string | null; woNumber: string | null } | undefined): OrderNames => {
  const label = n?.clientPoNumber ?? row.number ?? row.title;
  return { label, ours: n?.woNumber && n.woNumber !== label ? n.woNumber : null };
};

/** What the unplaced-movements count is, plainly: stock movements of this work order that no location's figures include. */
const Unplaced: React.FC<{ n: number }> = ({ n }) => {
  const { t } = useTranslation('ownerMaterial');
  return n > 0 ? <span className="block text-control text-muted-foreground" data-testid="omr-unplaced">{t('rollup.unallocated', { count: n, defaultValue_one: '{{count}} stock movement is in no location\'s figures', defaultValue_other: '{{count}} stock movements are in no location\'s figures' })}</span> : null;
};

/** Contract v2.4: a work order or location with source rows skipped at load is marked, from the server's counts. */
const Partial: React.FC<{ n: number; scope: 'order' | 'location' }> = ({ n, scope }) => {
  const { t } = useTranslation('ownerMaterial');
  if (n <= 0) return null;
  return (
    <span className="block text-control text-muted-foreground" data-testid={scope === 'order' ? 'omr-partial' : 'omr-loc-partial'}>
      {scope === 'order' ? t('rollup.partialOrder', { count: n, defaultValue_one: '{{count}} location partly loaded', defaultValue_other: '{{count}} locations partly loaded' }) : t('rollup.partialLocation', 'Partly loaded')}
    </span>
  );
};

const Identity: React.FC<{ row: MaterialRollupRow; names: OrderNames }> = ({ row, names }) => (
  <>
    <span className="block font-medium text-foreground" data-testid="omr-order-number">{names.label}</span>
    {names.ours && <span className="block text-control text-muted-foreground" data-testid="omr-own-number">{names.ours}</span>}
    <span className="block text-control text-muted-foreground">{row.title}</span>
  </>
);
