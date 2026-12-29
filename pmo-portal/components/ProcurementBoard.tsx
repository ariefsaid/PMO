import { useMaySeePrices } from '@/src/hooks/useHidePrices';
import { projectDisplayName } from '@/src/lib/projectDisplayName';
import React from 'react';
import { Kanban, KanbanCard, KanbanColumn } from '@/src/components/blocks/Kanban';
import { formatCurrency } from '@/src/lib/format';
import type { ProcurementWithRefs } from '@/src/lib/db/procurements';
import type { NeedsYouReason } from '@/pages/procurement/blocks/needsYou';
import { useTranslation } from 'react-i18next';
import { figureForListRow, totalsByCurrency, type ProcurementListRole } from '@/src/lib/procurement/listModel';
import { MoneyTotalLines } from '@/pages/procurement/list/MoneyTotalLines';

interface ProcurementBoardProps {
  procurements: ProcurementWithRefs[];
  /** Open the procurement's drawer over the board. A modified click opens its page in a new tab instead. */
  onOpen: (procurement: ProcurementWithRefs) => void;
  /** Currently-open procurement id — highlights its card. */
  selectedId?: string;
  /** Amount visibility follows the same frontend role scope as the Procurement list. */
  viewerRole?: ProcurementListRole;
  /** Needs-you rationale is shown on every board card while that tab is active. */
  needsYouReasons?: ReadonlyMap<string, { result: NeedsYouReason; text: string }>;
  /** The org's currency, so an empty column's total reads "Rp 0" rather than a bare 0. */
  homeCurrency?: string;
}

type BoardStageKey = 'request' | 'approved' | 'ordered' | 'received' | 'invoiced' | 'paid';

const BOARD_STAGES: Array<{
  key: BoardStageKey;
  label: string;
  fallback: string;
  statuses: readonly string[];
}> = [
  { key: 'request', label: 'board.request', fallback: 'Request', statuses: ['Draft', 'Requested'] },
  { key: 'approved', label: 'board.approved', fallback: 'Approved', statuses: ['Approved', 'Vendor Quoted', 'Quote Selected'] },
  { key: 'ordered', label: 'board.ordered', fallback: 'Ordered', statuses: ['Ordered'] },
  { key: 'received', label: 'board.received', fallback: 'Received', statuses: ['Received'] },
  // #2497: a supplier invoice not yet paid is billed, not paid; it gets its own column.
  { key: 'invoiced', label: 'board.invoiced', fallback: 'Invoiced', statuses: ['Vendor Invoiced'] },
  { key: 'paid', label: 'board.paid', fallback: 'Paid', statuses: ['Paid'] },
];

/** Initial-letter avatar tile for the requester (categorical, non-interactive). */
const Initial: React.FC<{ name: string | undefined }> = ({ name }) => {
  const initial = (name ?? '?').trim().charAt(0).toUpperCase() || '?';
  return (
    <span
      aria-hidden
      title={name ?? undefined}
      className="grid size-[22px] shrink-0 place-items-center rounded-full bg-secondary text-sm font-bold text-muted-foreground"
    >
      {initial}
    </span>
  );
};

/** A compact procurement card with a computed amount, its basis, and any current action reason. */
const PrCard: React.FC<{
  pr: ProcurementWithRefs;
  selected: boolean;
  role: ProcurementListRole;
  reason?: string;
  maySeePrices: boolean;
  onActivate: () => void;
}> = ({ pr, selected, role, reason, maySeePrices, onActivate }) => {
  const { t } = useTranslation('procurementList');
  const figure = figureForListRow(pr, role);
  const amount = figure.unknown || figure.amount === null ? '—' : formatCurrency(figure.amount, pr.currency);
  const amountKind = figure.kind ? t(`money.kind.${figure.kind}`, figure.kind) : t('money.unavailable', 'Amount unavailable');
  const tooltip = t(role === 'Engineer' ? 'money.engineer' : 'money.mostReal', role === 'Engineer'
    ? 'Request amount only. Supplier invoice and payment amounts are not shown.'
    : 'Most real amount: paid, then supplier invoice, then purchase order, then request.');

  return (
    <KanbanCard
      selected={selected}
      onActivate={onActivate}
      onClickCapture={(event) => {
        if (!(event.metaKey || event.ctrlKey || event.shiftKey)) return;
        event.stopPropagation();
        window.open(`/procurement/${pr.id}`, '_blank', 'noopener');
      }}
      aria-label={t('board.open', { title: pr.title, defaultValue: `Open ${pr.title}` })}
    >
      <div className="line-clamp-2 text-sm font-semibold leading-snug" title={pr.title}>
        {pr.title}
      </div>
      {(pr.code || pr.pr_number) && (
        <div className="mt-0.5 block truncate record-id">
          {pr.code || pr.pr_number}
        </div>
      )}
      {maySeePrices && <span
        title={tooltip}
        aria-label={`${amount} ${amountKind}. ${tooltip}`}
        tabIndex={0}
        className="mt-2 inline-flex flex-col text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="text-[15px] font-semibold tabular">{amount}</span>
        <span className="text-sm text-muted-foreground">{amountKind}</span>
      </span>}
      {reason && <div className="mt-2 text-sm font-medium text-warning-foreground">{reason}</div>}
      <div className="mt-2.5 flex items-start gap-2 border-t border-border/70 pt-2">
        <Initial name={pr.requested_by?.full_name} />
        {/* Keep the card as a single activation target; project navigation remains on the detail page. */}
        <span
          aria-label={pr.project?.name ? `Project: ${projectDisplayName(pr.project)}` : undefined}
          title={pr.project && projectDisplayName(pr.project) !== pr.project.name ? pr.project.name : undefined}
          className="line-clamp-2 min-w-0 break-words text-sm text-muted-foreground"
        >
          {pr.project ? projectDisplayName(pr.project) : '—'}
        </span>
      </div>
    </KanbanCard>
  );
};

/** Six workflow columns. Rejected and cancelled records remain available in Table and Grouped views. */
const ProcurementBoard: React.FC<ProcurementBoardProps> = ({
  procurements,
  onOpen,
  selectedId,
  viewerRole,
  needsYouReasons,
  homeCurrency,
}) => {
  const { t } = useTranslation('procurementList');
  const maySeePrices = useMaySeePrices();
  const byStage = new Map<BoardStageKey, ProcurementWithRefs[]>(BOARD_STAGES.map(({ key }) => [key, []]));
  for (const procurement of procurements) {
    const stage = BOARD_STAGES.find(({ statuses }) => statuses.includes(procurement.status));
    if (stage) byStage.get(stage.key)?.push(procurement);
  }

  return (
    // Six stages share the 1440 content width (no sideways scroll); narrower screens keep the board's own scroll.
    <Kanban aria-label={t('board.label', 'Procurement by stage')} className="xl:[grid-auto-columns:minmax(176px,1fr)]!">
      {BOARD_STAGES.map(({ key, label, fallback }) => {
        const items = byStage.get(key) ?? [];
        const totals = totalsByCurrency(items, viewerRole);
        const tooltip = t(viewerRole === 'Engineer' ? 'money.engineer' : 'money.mostReal', viewerRole === 'Engineer'
          ? 'Request amount only. Supplier invoice and payment amounts are not shown.'
          : 'Most real amount per procurement: paid, then supplier invoice, then purchase order, then request. Summed by currency.');
        const stageTitle = t(label, fallback);
        return (
          <div key={key} data-testid={`prstage-${key}`} className="flex min-w-0 flex-col">
            <KanbanColumn
              title={stageTitle}
              dotColor={key === 'paid' ? 'hsl(var(--success))' : 'hsl(var(--mark-neutral))'}
              count={items.length}
              totals={maySeePrices && <MoneyTotalLines totals={totals} tooltip={tooltip} testId={`prstage-${key}-totals`} className="items-end" zeroCurrency={homeCurrency} />}
              emptyMessage={t('board.empty', { stage: stageTitle, defaultValue: `No procurements at ${stageTitle}` })}
            >
              {items.map((procurement) => (
                <PrCard
                  key={procurement.id}
                  pr={procurement}
                  selected={procurement.id === selectedId}
                  role={viewerRole}
                  maySeePrices={maySeePrices}
                  reason={needsYouReasons?.get(procurement.id)?.text}
                  onActivate={() => onOpen(procurement)}
                />
              ))}
            </KanbanColumn>
          </div>
        );
      })}
    </Kanban>
  );
};

export default ProcurementBoard;
