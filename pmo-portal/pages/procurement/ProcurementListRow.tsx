import { buttonClasses } from '@/src/components/blocks/ActionButton/buttonClasses';
import { InlinePreviewPanel } from '@/src/components/blocks/InlinePreviewPanel';
import { projectDisplayName } from '@/src/lib/projectDisplayName';
/**
 * Fix #5 — Inline expand/preview for the procurement list (AC-FIX5-PREVIEW-*).
 *
 * Reuses the expand + DecisionSupportPanel + line-items pattern from
 * ProcurementApprovalRow, but READ-ONLY (no approve/reject actions).
 * Each row can expand in-place to preview budget impact + line items,
 * then navigate to the full detail page via "View full request".
 *
 * The row header mirrors the DataTable columns (title, code, project, requester,
 * value, status pill, lifecycle stepper) so the preview list feels like the table.
 */
import React, { useId, useState } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { ProjectNameLink } from '@/src/components/blocks/ProjectNameLink';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { ListState } from '@/src/components/blocks/ListState';
import { ProcurementStatusPill } from '@/src/components/procurement/ProcurementStatusPill';
import { trackProcurementDetailOpened } from '@/src/lib/analytics';
import { useProcurementDetail } from '@/src/hooks/useProcurementDetail';
import { useListReturn } from '@/src/hooks/useListReturn';
import { nextStepText } from '@/src/components/procurement/nextStepText';
import { deriveProcurementRow } from '@/src/lib/procurement/rowDerivations';
import type { ProcurementWithRefs } from '@/src/lib/db/procurements';
import { formatCurrency, formatNumberExact } from '@/src/lib/format';
import { DecisionSupportPanel } from '@/src/components/procurement/DecisionSupportPanel';
import type { ProcurementStatus } from '@/src/lib/db/procurementLifecycle';
import { useMaySeePrices } from '@/src/hooks/useHidePrices';
import { FIGURE_LINE_CLASS } from '@/src/components/blocks/figures';

const TERMINAL = new Set<string>(['Paid', 'Rejected', 'Cancelled']);

/** UIP-007: one comparative desktop template, shared by the header and every row. */
const columnGrid = 'grid grid-cols-2 gap-3 md:grid-cols-12';
// #2497: the same columns, in the same order, as the table view: purchase · project · requester · amount · status.
const columnFields = [
  { key: 'request', span: 'col-span-2 md:col-span-4' },
  { key: 'project', span: 'col-span-2 md:col-span-2' },
  { key: 'requester', span: 'md:col-span-2' },
  { key: 'value', span: 'md:col-span-2 md:text-right' },
  { key: 'status', span: 'md:col-span-2 md:pl-4' },
] as const;
/** #2699: without amounts the value column goes and the first column takes its two spans. */
const spanOf = (key: (typeof columnFields)[number]['key'], maySeePrices: boolean): string =>
  !maySeePrices && key === 'request' ? 'col-span-2 md:col-span-6' : columnFields.find((c) => c.key === key)!.span;

export const ProcurementListColumns: React.FC = () => {
  const { t } = useTranslation();
  const maySeePrices = useMaySeePrices();
  const labels = {
    request: t('procurement.columns.request', 'Procurement'),
    project: t('procurement.columns.project', 'Project'),
    requester: t('procurement.columns.requester', 'Requester'),
    value: t('procurement.columns.value', 'Value'),
    status: t('procurement.columns.status', 'Status'),
  };
  return (
    <div data-testid="procurement-list-columns" aria-hidden="true" className={`${columnGrid} hidden items-center border-b border-border px-3.5 py-3 text-sm font-semibold text-muted-foreground md:grid`}>
      {columnFields.filter(({ key }) => maySeePrices || key !== 'value').map(({ key }) => <span key={key} className={spanOf(key, maySeePrices)}>{labels[key]}</span>)}
    </div>
  );
};

/** list-working-set-return (#682): captures the list URL + scroll before opening a record. */
export type OpenRecord = (recordPath: string) => boolean;

export interface ProcurementListRowBaseProps {
  row: ProcurementWithRefs;
  /** The list-owned opener. Passed in so a row never subscribes to the router itself (#2104). */
  openRecord: OpenRecord;
}

export interface ProcurementListRowProps {
  row: ProcurementWithRefs;
  /** Optional: a list that already owns the return-context hook passes it down; a standalone row
   *  falls back to its own `useListReturn` (#2104). */
  openRecord?: OpenRecord;
}

/**
 * AC-FIX5-PREVIEW-01/02/03: a procurement list row with an in-place expand toggle.
 * Clicking the disclosure chevron reveals a read-only preview panel:
 *   • DecisionSupportPanel (budget impact — lazy, only when expanded)
 *   • Line items list
 *   • "View full request" link → /procurement/:id (no force-drill required)
 */
/**
 * The expanded preview panel — rendered as a separate component so that
 * `useProcurementDetail` is only called when the panel is actually mounted
 * (expanded). This keeps the hook call unconditional within the component
 * while avoiding a QueryClient dependency in the always-rendered row header.
 */
const ExpandedPanel: React.FC<{
  row: ProcurementWithRefs;
  panelId: string;
  /** list-working-set-return (#682, AC-LRC-005): the row's shared link click handler, so the "View full
   * request" footer link carries the same validated Procurement return context as the row/title. */
  onLinkClick: React.MouseEventHandler<HTMLAnchorElement>;
}> = ({ row, panelId, onLinkClick }) => {
  const { t } = useTranslation();
  const detail = useProcurementDetail(row.id);
  const maySeePrices = useMaySeePrices();

  return (
    <InlinePreviewPanel
      id={panelId}
      role="region"
      aria-label={t('procurement.preview.region', 'Preview for {{title}}', { title: row.title })}
    >
      {detail.isPending ? (
        <ListState variant="loading" rows={3} />
      ) : detail.isError ? (
        <ListState
          variant="error"
          title={t('procurement:preview.loadErrorTitle', 'Procurement details could not be loaded.')}
          sub={t('procurement.preview.loadErrorSub', 'Something went wrong fetching the preview.')}
          onRetry={() => detail.refetch()}
        />
      ) : detail.data ? (
        <>
          {/* Budget impact */}
          {maySeePrices && <DecisionSupportPanel
            projectId={detail.data.project_id}
            totalValue={detail.data.total_value}
            projectName={detail.data.project ? projectDisplayName(detail.data.project) : undefined}
            projectLegalName={detail.data.project?.name}
            projectStatus={detail.data.project?.status}
            status={detail.data.status}
            currency={detail.data.currency}
          />}

          {/* Line items */}
          {detail.data.items.length > 0 && (
            <div className="mb-3">
              <h4 className="mb-1.5 text-sm font-semibold text-muted-foreground">
                {t('procurement.preview.lineItems', 'Line items')}
              </h4>
              <ul className="space-y-1" aria-label={t('procurement.preview.lineItems', 'Line items')}>
                {detail.data.items.map((item) => {
                  const lineTotal = maySeePrices ? (item.amount ?? item.quantity * item.rate) : 0;
                  return (
                    <li
                      key={item.id}
                      className="flex items-baseline justify-between gap-2 text-sm"
                    >
                      <span className="truncate">{item.name}</span>
                      <span className="tabular text-muted-foreground shrink-0">
                        {/* #2089: the quantity renders in the viewer's locale, grouped. */}
                        {maySeePrices && item.rate != null ? <>{formatNumberExact(item.quantity)} × {formatCurrency(item.rate, detail.data.currency)} ={' '}
                        <span className="font-medium text-foreground">
                          {formatCurrency(lineTotal, detail.data.currency)}
                        </span></> : formatNumberExact(item.quantity)}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {/* Navigation footer (AC-FIX5-PREVIEW-03): View full request */}
          <div className="mt-2 flex justify-end">
            <Link
              to={`/procurement/${row.id}`}
              onClick={onLinkClick}
              className={buttonClasses('outline', 'sm')}
            >
              {t('procurement.preview.viewFullRequest', 'View procurement case')}
              <Icon name="chev" aria-hidden />
            </Link>
          </div>
        </>
      ) : null}
    </InlinePreviewPanel>
  );
};

/**
 * #2104 — the router-free row. Everything it needs about navigation arrives as a prop, so the row
 * holds no `location`/`navigate` subscription: a URL change re-renders the LIST, not each of its
 * (up to ~1k) rows. The grouped list memoises this component.
 */
export const ProcurementListRowBase: React.FC<ProcurementListRowBaseProps> = ({ row, openRecord }) => {
  const { t } = useTranslation();
  const maySeePrices = useMaySeePrices();
  const { t: tp } = useTranslation('procurement');
  const panelId = `proc-list-panel-${useId()}`;
  const [expanded, setExpanded] = useState(false);
  const status = row.status as ProcurementStatus;
  const nextStep = TERMINAL.has(status) ? null : nextStepText(status, false, tp);
  // Days in the current stage, as the table says it (not time since the request was created).
  const age = deriveProcurementRow(row, []).age;
  // Native modified/new-tab clicks keep the plain href (no return context to carry into a separate
  // browsing context) — only a plain left-click is intercepted to route through the shared opener
  // (AC-LRC-005), matching the row-click behaviour.
  const onLinkClick: React.MouseEventHandler<HTMLAnchorElement> = (e) => {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
      return;
    }
    e.preventDefault();
    openRecord(`/procurement/${row.id}`);
  };

  return (
    <div className="border-b border-border last:border-b-0">
      {/* Row summary — always visible.
          AC-ROWCLICK-PROCLIST: this is a NAVIGATION list, so a whole-row click
          opens the detail page (/procurement/:id) — not just the title link. The
          disclosure chevron, the title <Link>, and the project-name link are
          interactive and excluded by the closest() guard (the chevron keeps its
          expand behaviour; the inner links keep their own declarative href). The
          title <Link> stays the keyboard/AT affordance — the row click is a
          pointer convenience layered on top. */}
      <div
        data-row-activate
        onClick={(e) => {
          if (
            (e.target as HTMLElement).closest(
              'button, a, select, input, textarea, label, [role="menuitem"], [contenteditable]'
            )
          )
            return;
          trackProcurementDetailOpened('/procurement/:procurementId', 'list');
          openRecord(`/procurement/${row.id}`);
        }}
        className={`${columnGrid} cursor-pointer items-start px-3.5 py-3 text-sm text-muted-foreground transition-colors hover:bg-accent/60`}>
        <div className={`${spanOf('request', maySeePrices)} flex min-w-0 items-start gap-2`}>
        {/* Disclosure toggle (AC-FIX5-PREVIEW-01) */}
        <Button
          variant="ghost"
          size="icon"
          aria-expanded={expanded}
          aria-controls={panelId}
          aria-label={t('procurement.preview.toggle', 'Show preview for {{title}}', { title: row.title })}
          onClick={() => setExpanded((v) => !v)}
          className={
            expanded
              ? '[&_svg]:rotate-90 [&_svg]:transition-transform'
              : '[&_svg]:transition-transform'
          }
        >
          <Icon name="chev" />
        </Button>

        {/* Request info — title is a Link so clicking the row title navigates (AC-NAV-006) */}
        <div className="min-w-0 flex-1">
          <Link
            to={`/procurement/${row.id}`}
            data-list-return-focus={`procurement:${row.id}`}
            onClick={onLinkClick}
            className="block line-clamp-1 break-words font-semibold text-sm text-foreground hover:underline rounded"
            title={row.title}
          >
            {row.title}
          </Link>
          {(row.code || row.pr_number || (maySeePrices ? row.vendor?.name : undefined)) && (
            <div className="line-clamp-1 break-words text-sm text-muted-foreground">
              {(row.code || row.pr_number) && <span className="record-id">{row.code || row.pr_number}</span>}{(row.code || row.pr_number) && (maySeePrices ? row.vendor?.name : undefined) && ' · '}{(maySeePrices ? row.vendor?.name : undefined)}
            </div>
          )}
        </div>

        </div>
        <dl className="contents">
          <div className={`${spanOf('project', maySeePrices)} min-w-0 break-words`}>
            <dt className="font-semibold md:sr-only">{t('procurement.columns.project', 'Project')}</dt>
            <dd><ProjectNameLink projectId={row.project_id} name={row.project ? projectDisplayName(row.project) : null} legalName={row.project?.name} className="line-clamp-2 whitespace-normal break-words" /></dd>
          </div>
          <div className={`${spanOf('requester', maySeePrices)} min-w-0 break-words`}>
            <dt className="font-semibold md:sr-only">{t('procurement.columns.requester', 'Requester')}</dt>
            <dd>{row.requested_by?.full_name ?? '—'}</dd>
          </div>
          {maySeePrices && <div data-procurement-value className={`${spanOf('value', maySeePrices)} min-w-0 tabular`}>
            <dt className="font-semibold md:sr-only">{t('procurement.columns.value', 'Value')}</dt>
            <dd className={`${FIGURE_LINE_CLASS} font-medium text-foreground`}>{row.total_value == null ? '—' : formatCurrency(row.total_value, row.currency)}</dd>
          </div>}
          <div className={`${spanOf('status', maySeePrices)} min-w-0`}>
            <dt className="font-semibold md:sr-only">{t('procurement.columns.status', 'Status')}</dt>
            <dd className="space-y-1">
              <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <ProcurementStatusPill status={status} />
                {nextStep && <span className="whitespace-nowrap tabular">{age === 0 ? tp('procurement.inStageToday', 'Today') : tp('procurement.inStageDays', { count: age, defaultValue_one: '{{count}} day', defaultValue_other: '{{count}} days' })}</span>}
              </span>
              {nextStep && (
                <span data-testid="procurement-next-step" className="block break-words text-sm text-muted-foreground">
                  {nextStep}
                </span>
              )}
            </dd>
          </div>
        </dl>
      </div>

      {/* Expanded preview panel (AC-FIX5-PREVIEW-02): ExpandedPanel mounts only when
          expanded so useProcurementDetail is not called on the collapsed row. */}
      {expanded && <ExpandedPanel row={row} panelId={panelId} onLinkClick={onLinkClick} />}
    </div>
  );
};

/**
 * Standalone row: owns the list-return hook for callers that render a single row outside a list
 * (the row's own tests and any one-off preview). Lists render {@link ProcurementListRowBase} with
 * an opener they hold once, so their rows never subscribe to the router (#2104).
 */
export const ProcurementListRow: React.FC<ProcurementListRowProps> = ({ row, openRecord }) => {
  const { openRecord: rowListReturn } = useListReturn({ list: 'procurement' });
  return <ProcurementListRowBase row={row} openRecord={openRecord ?? rowListReturn} />;
};
