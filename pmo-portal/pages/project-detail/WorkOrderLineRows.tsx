import React from 'react';
import { useTranslation } from 'react-i18next';
import { NumberField } from '@/src/components/blocks/fields';
import { FieldError } from '@/src/components/blocks/form';
import { Button } from '@/src/components/blocks/ActionButton';
import { StatusBadge } from '@/src/components/blocks/StatusBadge';
import { formatNumberExact } from '@/src/lib/format';
import type { BoqItemRow } from '@/src/lib/db/progressBilling';
import type { HighlightPart } from '@/src/hooks/useLocalSearch';

/**
 * One contract line inside the lines window (#3851). `AddRow` is a result of the search on the first tab:
 * a quantity and Add, or "already on this order". `OrderRow` is a line of the order on the second tab.
 * Both are memoised and take plain values, so a keystroke in one field draws that row only.
 */

export type LineStatus = 'saved' | 'edited' | 'new' | 'failed' | 'waiting' | null;

const Marked: React.FC<{ parts: HighlightPart[] }> = ({ parts }) => (
  <>
    {parts.map((part, index) => (part.hit
      ? <mark key={index} className="rounded-sm bg-warning/15 text-inherit">{part.text}</mark>
      : <React.Fragment key={index}>{part.text}</React.Fragment>))}
  </>
);

/** The same facts under every line, in both tabs: contract quantity, then what is still open. */
const Facts: React.FC<{ item: BoqItemRow; balance: number | undefined; testId: string }> = ({ item, balance, testId }) => {
  const { t } = useTranslation('project');
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-sm text-muted-foreground">
      <span>{t('projectTabs:contractQuantities.workOrders.contractLines.contractQty', 'Contract {{qty}} {{unit}}', { qty: formatNumberExact(Number(item.quantity)), unit: item.unit })}</span>
      <span data-testid={testId}>
        {balance === undefined
          ? t('projectTabs:contractQuantities.workOrders.contractLines.balanceUnknown', 'Balance unavailable')
          : t('projectTabs:contractQuantities.workOrders.contractLines.balance', 'Not yet ordered {{qty}} {{unit}}', { qty: formatNumberExact(balance), unit: item.unit })}
      </span>
    </div>
  );
};

const Over: React.FC<{ over: number | null; item: BoqItemRow }> = ({ over, item }) => {
  const { t } = useTranslation('project');
  if (over === null) return null;
  return (
    <p className="text-sm font-medium text-warning-foreground" data-testid={`lines-over-${item.id}`}>
      {t('projectTabs:contractQuantities.workOrders.contractLines.overOrdered', 'Over-ordered by {{qty}} {{unit}}, more than the contract balance.', { qty: formatNumberExact(over), unit: item.unit })}
    </p>
  );
};

/** The unit stays on one line beside the field; a long one (Meter.Weld) never breaks inside it. */
const Unit: React.FC<{ unit: string }> = ({ unit }) => <span className="shrink-0 whitespace-nowrap text-sm text-muted-foreground">{unit}</span>;

const fieldLabel = (item: BoqItemRow) => `${item.item_code} — ${item.description} (${item.unit})`;

export interface AddRowProps {
  item: BoqItemRow;
  balance: number | undefined;
  value: string;
  over: number | null;
  error: string | undefined;
  /** The quantity already on this order (saved or staged), as text. Null = not on the order. */
  onOrder: string | null;
  codeParts: HighlightPart[];
  textParts: HighlightPart[];
  disabled: boolean;
  onChange: (id: string, value: string) => void;
  onAdd: (id: string) => void;
  onView: (id: string) => void;
}

const AddRowBase: React.FC<AddRowProps> = ({ item, balance, value, over, error, onOrder, codeParts, textParts, disabled, onChange, onAdd, onView }) => {
  const { t } = useTranslation('project');
  return (
    <li className="flex flex-col gap-1.5 border-b border-border pb-3 last:border-b-0" data-testid={`lines-result-${item.id}`}>
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="flex min-w-0 flex-1 basis-40 flex-col gap-0.5">
          <p className="break-words text-sm"><span className="font-semibold"><Marked parts={codeParts} /></span>{' '}<Marked parts={textParts} /></p>
          <Facts item={item} balance={balance} testId={`lines-balance-${item.id}`} />
        </div>
        {onOrder !== null ? (
          <div className="flex flex-wrap items-center gap-2 text-sm sm:w-80">
            <span className="text-muted-foreground">{`${t('projectTabs:contractQuantities.workOrders.contractLines.alreadyOn', 'Already on this work order')} · ${onOrder} ${item.unit}`}</span>
            <Button type="button" variant="ghost" size="sm" onClick={() => onView(item.id)}
              aria-label={t('projectTabs:contractQuantities.workOrders.contractLines.viewRow', 'View {{item}} on this work order', { item: item.item_code })}>
              {t('projectTabs:contractQuantities.workOrders.contractLines.view', 'View')}
            </Button>
          </div>
        ) : (
          // Fixed columns (field, unit, button) so the fields line up from row to row; a phone stacks them as one row.
          <div className="flex items-center gap-2 max-sm:w-full sm:grid sm:grid-cols-[9rem_5.5rem_4.5rem]" data-testid={`lines-add-controls-${item.id}`}>
            <div className="min-w-0 max-sm:flex-1">
              <NumberField id={`wo-add-${item.id}`} label={fieldLabel(item)} hideLabel value={value} disabled={disabled}
                className="max-sm:min-h-11"
                onChange={(next) => onChange(item.id, next)}
                // Enter adds this line; it never submits the window (#2080).
                onKeyDown={(e) => {
                  if (e.key !== 'Enter') return;
                  e.preventDefault();
                  onAdd(item.id);
                }}
                localeAware />
            </div>
            <Unit unit={item.unit} />
            <Button type="button" variant="outline" size="sm" disabled={disabled} className="max-sm:min-h-11"
              aria-label={t('projectTabs:contractQuantities.workOrders.contractLines.addRow', 'Add {{item}}', { item: item.item_code })}
              onClick={() => onAdd(item.id)}>
              {t('projectTabs:contractQuantities.workOrders.contractLines.add', 'Add')}
            </Button>
          </div>
        )}
      </div>
      <Over over={over} item={item} />
      {error && <FieldError>{error}</FieldError>}
    </li>
  );
};
export const AddRow = React.memo(AddRowBase);

const STATUS_TONE = { saved: 'positive', edited: 'info', new: 'info', failed: 'danger', waiting: 'positive' } as const;

export interface OrderRowProps {
  item: BoqItemRow;
  balance: number | undefined;
  /** Typed text, or the saved quantity. */
  value: string;
  /** No fields: the read-only and frozen windows. */
  readOnly: boolean;
  status: LineStatus;
  over: number | null;
  error: string | undefined;
  /** The latest confirmed BAST quantity on this order's line, if any: the lower limit. */
  accepted: number | null;
  /** A line saved on the server (it can be removed). False = staged here only (it can be released). */
  onServer: boolean;
  disabled: boolean;
  onChange: (id: string, value: string) => void;
  /** Enter in a changed field saves that line alone. */
  onEnter: (id: string) => void;
  onRemove: (id: string) => void;
  onRelease: (id: string) => void;
  onRetry: (id: string) => void;
}

const OrderRowBase: React.FC<OrderRowProps> = ({ item, balance, value, readOnly, status, over, error, accepted, onServer, disabled, onChange, onEnter, onRemove, onRelease, onRetry }) => {
  const { t } = useTranslation('project');
  const statusText = status === null ? null
    : status === 'saved' || status === 'waiting' ? t('projectTabs:contractQuantities.workOrders.contractLines.statusSaved', 'Saved')
      : status === 'edited' ? t('projectTabs:contractQuantities.workOrders.contractLines.statusEdited', 'Changed, not saved')
          : status === 'new' ? t('projectTabs:contractQuantities.workOrders.contractLines.statusNew', 'New, not saved')
            : t('projectTabs:contractQuantities.workOrders.contractLines.statusFailed', 'Failed to save');
  const mine = !readOnly;
  return (
    <li className="flex flex-col gap-1.5 border-b border-border pb-3 last:border-b-0" data-testid={`lines-order-${item.id}`}>
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="flex min-w-0 flex-1 basis-40 flex-col gap-1">
          <p className="break-words text-sm"><span className="font-semibold">{item.item_code}</span>{' '}{item.description}</p>
          <Facts item={item} balance={balance} testId={`lines-balance-${item.id}`} />
          {accepted !== null && mine && (
            <p className="text-sm text-muted-foreground">{t('projectTabs:contractQuantities.workOrders.contractLines.acceptedFloor', 'A confirmed BAST accepted {{qty}} {{unit}}: the lower limit', { qty: formatNumberExact(accepted), unit: item.unit })}</p>
          )}
          {statusText && <StatusBadge tone={STATUS_TONE[status as keyof typeof STATUS_TONE]}>{statusText}</StatusBadge>}
        </div>
        {readOnly ? (
          <div className="flex items-center gap-2 text-sm sm:grid sm:grid-cols-[9rem_5.5rem]">
            <span className="sr-only">{fieldLabel(item)}</span>
            <span className="tabular text-right font-semibold" data-testid={`lines-readonly-${item.id}`}>{value === '' ? '—' : value}</span>
            <Unit unit={item.unit} />
          </div>
        ) : (
          <div className="flex items-center gap-2 max-sm:w-full sm:grid sm:grid-cols-[9rem_5.5rem_7rem]" data-testid={`lines-controls-${item.id}`}>
            <div className="min-w-0 max-sm:flex-1">
              <NumberField id={`wo-line-${item.id}`} label={fieldLabel(item)} hideLabel value={value} disabled={disabled || status === 'waiting'}
                className="max-sm:min-h-11"
                onChange={(next) => onChange(item.id, next)}
                // Enter saves this line alone; it never submits the window, whose submit saves every change (#2080).
                onKeyDown={(e) => {
                  if (e.key !== 'Enter') return;
                  e.preventDefault();
                  onEnter(item.id);
                }}
                localeAware />
            </div>
            <Unit unit={item.unit} />
            <div className="flex flex-wrap items-center gap-1">
            {status === 'failed' && (
              <Button type="button" variant="outline" size="sm" disabled={disabled}
                aria-label={t('projectTabs:contractQuantities.workOrders.contractLines.retryRow', 'Try again: {{item}}', { item: item.item_code })}
                onClick={() => onRetry(item.id)}>
                {t('projectTabs:contractQuantities.workOrders.contractLines.retry', 'Try again')}
              </Button>
            )}
            {onServer ? (
              <Button type="button" variant="ghost" size="sm" disabled={disabled || status === 'waiting' || accepted !== null}
                className="text-destructive-text hover:bg-destructive/10 hover:text-destructive-text"
                aria-describedby={accepted !== null ? `wo-line-${item.id}-why` : undefined}
                aria-label={t('projectTabs:contractQuantities.workOrders.contractLines.removeRow', 'Remove {{item}}', { item: item.item_code })}
                onClick={() => onRemove(item.id)}>
                {t('projectTabs:contractQuantities.workOrders.contractLines.remove', 'Remove')}
              </Button>
            ) : status !== 'waiting' && (
              <Button type="button" variant="ghost" size="sm" disabled={disabled}
                aria-label={t('projectTabs:contractQuantities.workOrders.contractLines.releaseRow', 'Release {{item}}', { item: item.item_code })}
                onClick={() => onRelease(item.id)}>
                {t('projectTabs:contractQuantities.workOrders.contractLines.release', 'Release')}
              </Button>
            )}
            </div>
          </div>
        )}
      </div>
      <Over over={over} item={item} />
      {error && <FieldError>{error}</FieldError>}
      {/* The grey "lower limit" line says it to the eye. The full reason is for the screen reader, on the disabled Remove. */}
      {mine && onServer && accepted !== null && <span id={`wo-line-${item.id}-why`} className="sr-only">{t('projectTabs:contractQuantities.workOrders.contractLines.errors.removeAccepted', 'A confirmed BAST already accepted {{qty}} {{unit}}, so this allocation cannot be removed.', { qty: formatNumberExact(accepted), unit: item.unit })}</span>}
    </li>
  );
};
export const OrderRow = React.memo(OrderRowBase);
