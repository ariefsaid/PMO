/** Server-composed approval card for a proposed write action. */
import React, { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { Icon } from '@/src/components/blocks/Icon';
import { formatNumberMax2 } from '@/src/lib/format';

export type ApprovalCardState = 'pending' | 'approving' | 'approved' | 'denied' | 'refused';

export interface ApprovalChipProps {
  /** Server-composed summary (NOT model-generated). Truncated to 120 chars if needed. */
  humanSummary: string;
  state: ApprovalCardState;
  structuredArgs?: object;
  refusalMessage?: string;
  onApprove: () => void;
  onDeny: () => void;
}

function truncate(value: string, max = 120): string {
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

function fieldTranslationKey(key: string): string | undefined {
  const normalized = key.replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase();
  const aliases: Record<string, string> = {
    project_id: 'project',
    work_order_id: 'workOrder',
    workorder: 'workOrder',
    needed_by: 'neededBy',
    budget_category: 'category',
    project: 'project',
    work_order: 'workOrder',
    category: 'category',
    title: 'title',
    date: 'date',
    amount: 'amount',
    type: 'type',
    status: 'status',
    note: 'note',
    reason: 'reason',
    lines: 'lines',
  };
  return aliases[normalized];
}

function displayValue(value: unknown, t: TFunction<'assistantPanel'>): string {
  if (typeof value === 'string') return truncate(value, 96);
  if (typeof value === 'number') return formatNumberMax2(value);
  if (typeof value === 'boolean') return value ? t('approval.yes', 'Yes') : t('approval.no', 'No');
  if (Array.isArray(value)) return t('approval.itemCount', { count: value.length, defaultValue_one: '{{count}} item', defaultValue_other: '{{count}} items' });
  if (value && typeof value === 'object') return t('approval.details', 'Details');
  return t('approval.emptyValue', '—');
}

export const ApprovalChip: React.FC<ApprovalChipProps> = ({
  humanSummary,
  state,
  structuredArgs,
  refusalMessage,
  onApprove,
  onDeny,
}) => {
  const { t } = useTranslation('assistantPanel');
  const [dismissed, setDismissed] = useState(false);
  const reviewButtonRef = useRef<HTMLButtonElement>(null);
  const entries = Object.entries(structuredArgs ?? {}).slice(0, 8);
  const isResolved = state === 'approved' || state === 'denied' || state === 'refused';
  const isInFlight = state === 'approving';
  const disabled = isInFlight || isResolved;

  return (
    <section
      role="group"
      aria-label={t('approval.label', 'Action approval required')}
      aria-live="assertive"
      className="overflow-hidden rounded-xl border border-border bg-card text-panel"
    >
      {dismissed ? (
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="mb-1 text-xs font-semibold text-muted-foreground">
              {state === 'approved'
                ? t('approval.approved', 'Approved ✓')
                : state === 'denied'
                  ? t('approval.denied', 'Denied')
                  : state === 'refused'
                    ? t('approval.refusedFallback', 'The change could not be completed.')
                    : t('approval.required', 'Decision required')}
            </p>
            <p className="break-words font-medium text-foreground">{truncate(humanSummary)}</p>
          </div>
          <button
            type="button"
            onClick={() => setDismissed(false)}
            ref={reviewButtonRef}
            className="min-h-9 shrink-0 rounded-md px-3 text-panel font-medium text-foreground hover:bg-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {t('approval.reopen', 'Review')}
          </button>
        </div>
      ) : (
        <>
          <div className={`px-3 py-1.5 text-xs font-medium ${state === 'approved' ? 'bg-status-success-surface text-success-text' : state === 'denied' || state === 'refused' ? 'bg-status-danger-surface text-destructive-text' : 'bg-muted text-muted-foreground'}`}>
            {state === 'approved' ? t('approval.approved', 'Approved ✓') : state === 'denied' ? t('approval.denied', 'Denied') : state === 'refused' ? t('approval.refusedFallback', 'The change could not be completed.') : t('approval.required', 'Decision required')}
          </div>
          <div className="p-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h3 className="break-words font-medium leading-[1.4] text-foreground">{truncate(humanSummary)}</h3>
            </div>
            <button
              type="button"
              onClick={() => {
                setDismissed(true);
                requestAnimationFrame(() => reviewButtonRef.current?.focus());
              }}
              aria-label={t('approval.dismiss', 'Dismiss approval card')}
              className="touch-target grid size-8 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Icon name="x" aria-hidden="true" className="size-4" />
            </button>
          </div>

          {entries.length > 0 && (
            <dl className="mt-2.5 divide-y divide-border border-y border-border">
              {entries.map(([key, value], index) => {
                const fieldKey = fieldTranslationKey(key);
                const label = fieldKey
                  ? t(`approval.fields.${fieldKey}`, { defaultValue: t('approval.detailIndex', { index: index + 1, defaultValue: 'Detail {{index}}' }) })
                  : t('approval.detailIndex', { index: index + 1, defaultValue: 'Detail {{index}}' });
                return (
                  <div key={key} className="grid min-h-8 grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] items-center gap-3 py-1 text-xs">
                    <dt className="text-muted-foreground">{label}</dt>
                    <dd className="break-words text-right text-foreground">{displayValue(value, t)}</dd>
                  </div>
                );
              })}
            </dl>
          )}

          {state === 'refused' && (
            <p role="alert" className="mt-3 rounded-md border border-border bg-muted px-3 py-2 text-panel text-foreground">
              {refusalMessage || t('approval.refusedFallback', 'The change could not be completed.')}
            </p>
          )}
          {isInFlight && <p role="status" className="mt-3 text-panel text-muted-foreground">{t('approval.approving', 'Approving…')}</p>}

          {!isResolved && (
            <div className="mt-2.5 flex justify-end gap-2">
              <button
                type="button"
                onClick={onDeny}
                disabled={disabled}
                className="h-7 rounded-sm border border-border px-3 text-xs font-medium text-foreground hover:bg-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 max-sm:h-11 max-sm:px-4"
              >
                {t('approval.deny', 'Deny')}
              </button>
              <button
                type="button"
                onClick={onApprove}
                disabled={disabled}
                className="h-7 rounded-sm bg-primary px-3 text-xs font-medium text-primary-foreground hover:bg-primary/90 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 max-sm:h-11 max-sm:px-4"
              >
                {t('approval.approve', 'Approve')}
              </button>
            </div>
          )}
          </div>
        </>
      )}
    </section>
  );
};
