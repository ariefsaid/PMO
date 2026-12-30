import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/src/components/shadcn/cn';
import { Dialog, DialogOverlay, DialogPopup, DialogPortal, DialogTitle } from '@/src/components/shadcn/dialog';
import { overlayBackdropClassName, overlayBackdropStyle, overlayMobileContainerClassName } from '@/src/components/blocks/OverlaySurface';
import { useIsDesktop } from '@/src/hooks/useIsDesktop';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { LinkButton } from './LinkButton';
import { StageField, type StageLoad } from './StageField';
import { DataTable, type Column } from '@/src/components/templates/table';
import { TextArea, TextField } from '@/src/components/blocks/fields';
import { RecordMenu } from '@/src/components/templates/RecordMenu';
import type { DsrContractItem, DsrLineChange } from '@/src/lib/db/dailySiteReports';
import type { LineColumn } from '@/src/lib/db/dsrLineColumns';
import type { FormLine } from './siteReportForm';
import { lineSummary } from './lineFields';
import type { CheckDiff } from './siteReportCheck';
import { lineLabel, lineLabelKey } from './lineLabel';
import { FramedListItem } from '@/src/components/blocks/FramedList';
import { LineLabelBadge } from './LineLabelBadge';

const NO_HIDDEN: ReadonlySet<string> = new Set();

/**
 * The lines at the check (pictures sr-check and sr-phone). The checked quantity is an open field on every line. The contract item, the stage and the removal
 * are in the row menu. A line without a contract item shows its picker at once. The reported quantity is read-only and empty for an added line.
 * A removed line stays, struck through, with "Restore". One reason field sits under the lines and counts the changes. Nothing here writes: the screen sends
 * the changes when the checker marks the report as checked, and the database decides.
 */
export interface SiteReportCheckLinesProps {
  lines: FormLine[];
  onChange: (lines: FormLine[]) => void;
  /** Which lines carry an unsaved change of this check, by index. */
  changed: CheckDiff['changed'];
  itemById: Map<string, DsrContractItem>;
  savedUnit: (line: FormLine) => string | undefined;
  renderItemPicker: (index: number, line: FormLine) => React.ReactNode;
  lineChanges: DsrLineChange[];
  /** After a refused mark: lines that still have a quantity and no item, and lines whose quantity is not a positive number. */
  missingItem: ReadonlySet<number>;
  badQuantity: ReadonlySet<number>;
  reason: string;
  onReason: (v: string) => void;
  reasonError?: string;
  changeCount: number;
  /** The organisation's line columns and the section name of a line, for the summary line under the work. */
  columns?: LineColumn[];
  sectionName?: (line: FormLine) => string | null;
  stagesByLine?: Record<string, string[]>;
  stagesLoad?: StageLoad;
  onStagesRetry?: () => void;
  onStageNeed?: () => void;
}

const isFree = (l: FormLine) => !l.workOrderLineId && l.description !== undefined;
/** An activity line: the foreman's words, no contract item and no quantity. It has no checked quantity. */
const isActivity = (l: FormLine) => isFree(l) && l.quantity.trim() === '';

export const SiteReportCheckLines: React.FC<SiteReportCheckLinesProps> = ({
  lines, onChange, changed, itemById, savedUnit, renderItemPicker, lineChanges, missingItem, badQuantity, reason, onReason, reasonError, changeCount, columns = [], sectionName, stagesByLine, stagesLoad, onStagesRetry, onStageNeed,
}) => {
  const { t } = useTranslation('siteReport');
  const isDesktop = useIsDesktop();
  const [sheet, setSheet] = useState<number | null>(null);
  /** Rows whose contract item or stage field the checker opened from the row menu. */
  const [opened, setOpened] = useState<Record<string, 'item' | 'stage' | undefined>>({});
  /** What a removed line held, so that restoring it in the same check gives the same number back. */
  const before = useRef(new Map<string, string>());
  const listRef = useRef<HTMLDivElement>(null);
  // The stages of an item are read when the checker opens its stage field or its sheet, not with the page.
  useEffect(() => {
    const open = new Set<number>();
    if (sheet !== null) open.add(sheet);
    lines.forEach((l, i) => { if (opened[l.id ?? `new-${i}`] === 'stage') open.add(i); });
    if ([...open].some((i) => itemById.get(lines[i]?.workOrderLineId ?? '')?.catalogue_item_id)) onStageNeed?.();
  }, [sheet, opened, lines, itemById, onStageNeed]);
  const patch = (i: number, p: Partial<FormLine>) => onChange(lines.map((l, j) => (j === i ? { ...l, ...p } : l)));
  const unitOf = (l: FormLine) => itemById.get(l.workOrderLineId)?.unit || savedUnit(l) || l.reportedUnit || '';
  const nameOf = (l: FormLine) => (l.workOrderLineId
    ? (itemById.get(l.workOrderLineId)?.description ?? t('progress.itemUnavailable', 'Contract item unavailable'))
    : (l.description ?? '').trim() ? `“${(l.description ?? '').trim()}”` : t('lines.newLine', 'New line'));
  const keyOf = (l: FormLine, i: number) => l.id ?? `new-${i}`;
  const remove = (i: number) => {
    const l = lines[i];
    setSheet(null);
    window.setTimeout(() => listRef.current?.focus(), 0);
    // A line that was never sent goes away. A line whose send may have landed (it carries the marker) stays as removed, so the next save removes the stored one.
    if (!l.id && !l.sent) { onChange(lines.filter((_, j) => j !== i)); return; }
    if (l.id) before.current.set(l.id, l.quantity);
    patch(i, { removed: true, quantity: l.quantity === '' ? '' : '0' });
  };
  const restore = (i: number) => {
    const l = lines[i];
    patch(i, { removed: false, quantity: (l.id ? before.current.get(l.id) : undefined) ?? l.reportedQuantity ?? '' });
  };
  const add = (free = false) => { onChange([...lines, free ? { workOrderLineId: '', subStage: '', quantity: '', description: '', origin: 'checker' } : { workOrderLineId: '', subStage: '', quantity: '', origin: 'checker' }]); if (!isDesktop) setSheet(lines.length); };
  /** Work the checker writes without a contract item: still being typed, so its words are an open field. */
  const isNewFree = (l: FormLine) => !l.id && isFree(l) && !l.removed;
  const workField = (l: FormLine, i: number) => (
    <TextField label={t('lines.work', 'Work')} hideLabel value={l.description ?? ''} maxLength={500} placeholder={t('lines.workPlaceholder', 'Write the work')} onChange={(v) => patch(i, { description: v })} data-testid={`dsr-check-work-${i}`} />
  );

  const stagesOf = (l: FormLine) => (stagesByLine ? (stagesByLine[l.workOrderLineId] ?? []) : undefined);
  const stageDisabled = (l: FormLine) => (stagesOf(l)?.length ?? 0) === 0 && !itemById.get(l.workOrderLineId)?.catalogue_item_id && !l.subStage;
  const labelOf = (l: FormLine, i: number): { text: string; tone: 'grey' | 'blue' } | null => {
    const live = changed.get(i);
    if (live) return { text: live === 'added' ? t('lines.mode.checker.added', 'Added') : live === 'removed' ? t('lines.mode.checker.removed', 'Removed') : t('lines.mode.checker.changed', 'Changed'), tone: 'grey' };
    const tag = lineLabel(lineChanges, l, false, 'checker');
    return tag.key ? { text: t(lineLabelKey(tag.key), tag.fallback), tone: 'grey' } : (l.removed ? { text: t('lines.mode.checker.removed', 'Removed'), tone: 'grey' } : null);
  };

  const quantityField = (l: FormLine, i: number, name: string, unit: string, hide: boolean) => (
    <TextField label={hide ? t('lines.checkedFor', { defaultValue: 'Checked quantity, {{name}}', name }) : `${t('check.checked', 'Checked quantity')}${unit ? ` (${unit})` : ''}`} hideLabel={hide} inputMode="decimal" value={l.quantity}
      className={cn('text-right tabular-nums', l.reportedQuantity != null && l.reportedQuantity !== '' && l.quantity.trim() !== '' && Number(l.quantity) !== Number(l.reportedQuantity) && 'font-semibold')}
      error={badQuantity.has(i) ? t('form.positive', 'More than 0, up to 3 decimals') : undefined}
      onChange={(v) => patch(i, { quantity: v })} data-testid={`dsr-check-quantity-${i}`} />
  );
  const itemWarning = (i: number) => (
    <p className="text-sm text-warning-foreground" data-testid={`dsr-check-needs-item-${i}`}>
      {t('lines.needsItem', 'Required before the report is marked as checked')}
    </p>
  );
  const rowMenu = (l: FormLine, i: number, name: string) => (
    <RecordMenu ariaLabel={t('lines.rowMenu', { defaultValue: 'Actions for {{name}}', name })} items={[
      ...(l.workOrderLineId ? [{ key: 'item', label: t('lines.chooseItem', 'Change contract item'), onSelect: () => setOpened((o) => ({ ...o, [keyOf(l, i)]: 'item' })) }] : []),
      { key: 'stage', label: t('lines.changeStage', 'Change stage'), onSelect: () => setOpened((o) => ({ ...o, [keyOf(l, i)]: 'stage' })), disabled: stageDisabled(l) },
      { key: 'remove', label: t('lines.removeLine', 'Remove line'), danger: true, onSelect: () => remove(i) },
    ]} />
  );
  const stageField = (l: FormLine, i: number) => <StageField value={l.subStage} stages={stagesOf(l)} catalogue={Boolean(itemById.get(l.workOrderLineId)?.catalogue_item_id)} load={stagesLoad} onRetry={onStagesRetry} onChange={(v) => patch(i, { subStage: v })} label={t('lines.stage', 'Stage')} />;

  type CheckRow = { l: FormLine; i: number };
  const tableColumns: Column<CheckRow>[] = [
    { key: 'work', header: t('check.work', 'Work'), cell: ({ l, i }) => {
      const name = nameOf(l);
      const label = labelOf(l, i);
      const noItem = !l.workOrderLineId;
      const detail = lineSummary(l, columns, sectionName?.(l) ?? null);
      const note = (l.remark ?? '').trim();
      const key = keyOf(l, i);
      return (
        <div>
          <div className="flex flex-wrap items-center gap-2">
            {isNewFree(l) ? <div className="min-w-0 flex-1">{workField(l, i)}</div> : <span className={cn('break-words font-medium text-foreground', l.removed && 'line-through')}>{name}</span>}
            {label && <LineLabelBadge tone={label.tone} testId={`dsr-check-label-${i}`}>{label.text}</LineLabelBadge>}
          </div>
          {detail && <p className="text-muted-foreground" data-testid={`dsr-line-summary-${i}`}>{detail}</p>}
          {note && <p className="text-muted-foreground" data-testid={`dsr-line-note-${i}`}>{note}</p>}
          {isActivity(l) && !l.removed && <p className="text-muted-foreground">{t('lines.noQuantity', 'No quantity')}</p>}
          {noItem && !l.removed && !isActivity(l) && !isNewFree(l) && (
            <div className="mt-2 max-w-md space-y-1">{renderItemPicker(i, l)}{itemWarning(i)}</div>
          )}
          {!noItem && !l.removed && opened[key] === 'item' && <div className="mt-2 max-w-md">{renderItemPicker(i, l)}</div>}
          {!l.removed && opened[key] === 'stage' && <div className="mt-2 max-w-xs">{stageField(l, i)}</div>}
        </div>
      );
    } },
    { key: 'reported', header: t('check.reported', 'Reported'), kind: 'number', cell: ({ l, i }) => (
      <span className="tabular-nums" data-testid={`dsr-check-reported-${i}`}>{l.reportedQuantity != null && l.reportedQuantity !== '' ? Number(l.reportedQuantity) : '—'}</span>
    ) },
    { key: 'checked', header: t('check.checked', 'Checked quantity'), kind: 'number', size: 150, cell: ({ l, i }) => {
      const name = nameOf(l);
      return l.removed ? <span>{l.quantity === '' ? '—' : Number(l.quantity)}</span>
        : isActivity(l) ? '—' : quantityField(l, i, name, unitOf(l), true);
    } },
    { key: 'unit', header: t('progress.unit', 'Unit'), cell: ({ l }) => unitOf(l) || '' },
    { key: 'actions', header: <span className="sr-only">{t('lines.actions', 'Actions')}</span>, kind: 'actions', cell: ({ l, i }) => (l.removed
      ? <LinkButton onClick={() => restore(i)} data-testid={`dsr-check-restore-${i}`}>{t('lines.restore', 'Restore')}</LinkButton>
      : rowMenu(l, i, nameOf(l))) },
  ];

  return (
    <div ref={listRef} tabIndex={-1} className="space-y-3 outline-none" data-testid="dsr-check-lines">
      {lines.length > 0 && (isDesktop ? (
        <div data-testid="dsr-check-table">
          <DataTable tableId="site-report-check-lines" embedded sortable={false} hiddenColumns={NO_HIDDEN} accessibleName={t('progress.title', 'Progress')}
            rows={lines.map((l, i) => ({ l, i }))} rowKey={(r) => keyOf(r.l, r.i)} rowTestId={(r) => `dsr-check-line-${r.i}`} columns={tableColumns} />
        </div>
      ) : (
        <ul className="space-y-3" data-testid="dsr-check-cards">
          {lines.map((l, i) => {
            const name = nameOf(l);
            const unit = unitOf(l);
            const label = labelOf(l, i);
            const noItem = !l.workOrderLineId;
            const reported = l.reportedQuantity != null && l.reportedQuantity !== '' ? `${Number(l.reportedQuantity)} ${unit}`.trim() : '—';
            const checked = l.quantity === '' ? '—' : `${Number(l.quantity)} ${unit}`.trim();
            return (
              <FramedListItem inset surface key={keyOf(l, i)} data-testid={`dsr-check-line-${i}`} className="p-4">
                <button type="button" className="w-full text-left" disabled={l.removed ? true : false} onClick={() => setSheet(i)} aria-label={t('lines.openLine', { defaultValue: 'Open {{name}}', name })}>
                  <span className="flex items-start justify-between gap-2">
                    <span className={cn('break-words font-medium text-foreground', l.removed && 'line-through')}>{name}</span>
                    {label && <LineLabelBadge tone={label.tone} testId={`dsr-check-label-${i}`}>{label.text}</LineLabelBadge>}
                  </span>
                  {lineSummary(l, columns, sectionName?.(l) ?? null) && <span className="mt-1 block text-muted-foreground">{lineSummary(l, columns, sectionName?.(l) ?? null)}</span>}
                  {(l.remark ?? '').trim() && <span className="mt-1 block text-muted-foreground">{(l.remark ?? '').trim()}</span>}
                  {isActivity(l) ? <span className="mt-1 block text-muted-foreground">{t('lines.noQuantity', 'No quantity')}</span> : (
                    <span className="mt-1 flex items-baseline justify-between gap-3 text-muted-foreground">
                      <span>{t('check.reportedValue', { defaultValue: 'Reported {{value}}', value: reported })}</span>
                      <span className="text-foreground">{t('check.checkedValue', { defaultValue: 'Checked {{value}}', value: checked })}</span>
                    </span>
                  )}
                </button>
                {noItem && !l.removed && !isActivity(l) && <div className="mt-2 space-y-1">{renderItemPicker(i, l)}{itemWarning(i)}</div>}
                {l.removed && <LinkButton onClick={() => restore(i)} data-testid={`dsr-check-restore-${i}`}>{t('lines.restore', 'Restore')}</LinkButton>}
              </FramedListItem>
            );
          })}
        </ul>
      ))}
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" onClick={() => add(false)} data-testid="dsr-check-add"><Icon name="plus" aria-hidden />{t('lines.addLine', 'Add line')}</Button>
        <Button variant="ghost" onClick={() => add(true)} data-testid="dsr-check-add-free">{t('lines.writeWork', 'Write work without an item')}</Button>
      </div>
      {changeCount > 0 && (
        <TextArea
          label={t('check.reasonFor', { defaultValue: 'Reason for {{count}} changes', count: changeCount })}
          required value={reason} onChange={onReason} maxLength={500} rows={3} error={reasonError} data-testid="dsr-check-reason" />
      )}
      {!isDesktop && sheet !== null && lines[sheet] && (() => {
        const i = sheet; const l = lines[i]; const unit = unitOf(l); const name = nameOf(l);
        return (
          <Dialog open modal="trap-focus" onOpenChange={(next) => { if (!next) setSheet(null); }}>
            <DialogPortal>
              <div className="fixed inset-0 z-[800] flex items-end">
                <DialogOverlay data-testid="dsr-line-sheet-scrim" className={cn('z-[800] bg-transparent supports-backdrop-filter:backdrop-blur-none', overlayBackdropClassName)} style={overlayBackdropStyle} />
                <DialogPopup aria-modal="true" data-testid={`dsr-check-sheet-${i}`} className={cn(overlayMobileContainerClassName, 'max-h-[90dvh] overflow-y-auto')}>
                  <div aria-hidden className="mx-auto mt-3 mb-3 h-1 w-10 rounded-full bg-border" />
                  <DialogTitle className="px-[var(--space-content-inset)] pb-2 text-lg font-semibold text-popover-foreground">{name}</DialogTitle>
                  <div className="space-y-3 px-[var(--space-content-inset)] pb-4">
                    {isNewFree(l) ? workField(l, i) : <>
                    {renderItemPicker(i, l)}
                    {stageField(l, i)}
                    <div className="grid grid-cols-2 gap-3">
                      <TextField label={`${t('check.reported', 'Reported')}${unit ? ` (${unit})` : ''}`} value={l.reportedQuantity != null && l.reportedQuantity !== '' ? String(Number(l.reportedQuantity)) : ''} disabled onChange={() => undefined} />
                      {quantityField(l, i, name, unit, false)}
                    </div></>}
                  </div>
                  <div className="flex gap-2 border-t border-border px-[var(--space-content-inset)] py-3 *:flex-1">
                    <Button variant="outline" className="h-11" onClick={() => remove(i)}>{t('lines.delete', 'Delete line')}</Button>
                    <Button className="h-11" onClick={() => setSheet(null)}>{t('lines.done', 'Done')}</Button>
                  </div>
                </DialogPopup>
              </div>
            </DialogPortal>
          </Dialog>
        );
      })()}
    </div>
  );
};
