import { ListFrame } from '@/src/components/blocks/FramedList';
import { useMaySeePrices } from '@/src/hooks/useHidePrices';
import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import type { ProcurementWithRefs } from '@/src/lib/db/procurements';
import { ProcurementListColumns, ProcurementListRowBase, type OpenRecord } from '../ProcurementListRow';
import { groupProcurements, totalsByCurrency, type ProcurementListRole } from '@/src/lib/procurement/listModel';
import { MoneyTotalLines } from './MoneyTotalLines';
import { NeedsYouReason } from './NeedsYouReason';

interface ProcurementGroupedViewProps {
  rows: ProcurementWithRefs[];
  role: ProcurementListRole;
  reasonText: ReadonlyMap<string, string>;
  /** Opens the purchase's drawer over the list (#2054). */
  onOpen: (procurementId: string) => void;
  /** The purchase whose drawer is open: its row is marked. */
  openId?: string | null;
}

const RECORD_PATH = '/procurement/';

const GROUPS = [
  { key: 'needs-approval', label: 'group.needsApproval', fallback: 'Needs approval' },
  { key: 'in-progress', label: 'group.inProgress', fallback: 'In progress' },
  { key: 'invoiced', label: 'group.invoiced', fallback: 'Invoiced, not paid' },
  { key: 'done', label: 'group.done', fallback: 'Done' },
] as const;

/**
 * #2104 — the memoised row. The grouped list re-renders on every page render (a search commit, a
 * return-context URL change); a row whose own record object is unchanged must not re-render its
 * subtree, because there can be ~1k of them.
 */
const GroupedProcurementRow = React.memo(ProcurementListRowBase);

export const ProcurementGroupedView: React.FC<ProcurementGroupedViewProps> = ({ rows, role, reasonText, onOpen, openId }) => {
  const { t } = useTranslation('procurementList');
  const maySeePrices = useMaySeePrices();
  // #2104: the page's opener is re-minted on every URL change. Hand the rows a function whose identity never changes
  // and which reads the CURRENT opener at click time, so opening the drawer re-renders no row.
  const onOpenRef = useRef(onOpen);
  useEffect(() => {
    onOpenRef.current = onOpen;
  }, [onOpen]);
  const openRow = useCallback<OpenRecord>((recordPath) => {
    const id = recordPath.slice(RECORD_PATH.length);
    // A click on the row body focuses nothing: focus the title, so closing the drawer lands back on this row.
    document.querySelector<HTMLElement>(`[data-list-return-focus="procurement:${id}"]`)?.focus({ preventScroll: true });
    onOpenRef.current(id);
    return true;
  }, []);

  const sections = useMemo(() => groupProcurements(rows).map((group) => {
    const basis = group.key === 'invoiced' ? 'pay' : 'most-real';
    return { group, basis, totals: totalsByCurrency(group.rows, role, basis) };
  }), [rows, role]);

  return (
    <ListFrame clip role="group" aria-label={t('grouped.label', 'Procurements grouped by next step')}>
      {sections.map(({ group, basis, totals }, index) => {
        const tooltip = t(role === 'Engineer' ? 'money.engineer' : basis === 'pay' ? 'money.pay' : 'money.mostReal',
          role === 'Engineer'
            ? 'Request amount only. Supplier invoice and payment amounts are not shown.'
            : basis === 'pay'
              ? 'Supplier invoices use the unpaid balance. Kept in each procurement currency.'
              : 'Most real amount per procurement: paid, then supplier invoice, then purchase order, then request. Summed by currency.');
        const label = t(GROUPS[index].label, GROUPS[index].fallback);
        return (
          <section key={group.key} aria-labelledby={`group-title-${group.key}`} className={index > 0 ? 'border-t border-border' : ''}>
            <header className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-3 md:px-4">
              <div className="flex min-w-0 items-baseline gap-2.5">
                <h2 id={`group-title-${group.key}`} className="text-[14px] font-semibold">{label}</h2>
                <span data-testid={`group-count-${group.key}`} className="tabular text-sm text-muted-foreground">{group.rows.length}</span>
              </div>
              {maySeePrices && <MoneyTotalLines totals={totals} tooltip={tooltip} testId={`group-total-${group.key}`} className="items-end" />}
            </header>
            {group.rows.length > 0 ? (
              <div>
                <ProcurementListColumns />
                {group.rows.map((row) => (
                  <div
                    key={row.id}
                    aria-current={row.id === openId || undefined}
                    className={`border-b border-border last:border-b-0 ${row.id === openId ? 'bg-surface-selected' : ''}`}
                    onClickCapture={(event) => {
                      // The row's own links already open a new tab on a modified click; its body does the same.
                      if (!(event.metaKey || event.ctrlKey || event.shiftKey)) return;
                      const target = event.target as HTMLElement;
                      if (!target.closest('[data-row-activate]') || target.closest('a, button')) return;
                      event.stopPropagation();
                      window.open(`${RECORD_PATH}${row.id}`, '_blank', 'noopener');
                    }}
                  >
                    {reasonText.has(row.id) && <NeedsYouReason id={row.id} text={reasonText.get(row.id) as string} />}
                    <GroupedProcurementRow row={row} openRecord={openRow} />
                  </div>
                ))}
              </div>
            ) : (
              <p className="px-3.5 pb-3 text-sm text-muted-foreground">{t('group.empty', 'No procurements in this group.')}</p>
            )}
          </section>
        );
      })}
    </ListFrame>
  );
};
