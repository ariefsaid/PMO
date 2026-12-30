import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Trash2Icon } from 'lucide-react';
import { cn } from '@/src/components/shadcn/cn';
import { Dialog, DialogOverlay, DialogPopup, DialogPortal, DialogTitle } from '@/src/components/shadcn/dialog';
import { overlayBackdropClassName, overlayBackdropStyle, overlayMobileContainerClassName } from '@/src/components/blocks/OverlaySurface';
import { useIsDesktop } from '@/src/hooks/useIsDesktop';
import { Button } from '@/src/components/blocks/ActionButton';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { InsetSection } from '@/src/components/blocks/RecordSection';
import { SelectField, TextArea, TextField } from '@/src/components/blocks/fields';
import type { DsrContractItem, DsrLineChange } from '@/src/lib/db/dailySiteReports';
import type { LineColumn } from '@/src/lib/db/dsrLineColumns';
import type { FormLine, SiteReportFormErrors } from './siteReportForm';
import { lineLabel, lineLabelKey } from './lineLabel';
import { lineSummary } from './lineFields';
import { SiteReportLineFields } from './SiteReportLineFields';

/**
 * The progress lines of a report being written or corrected (second story of the daily sales epic). A summary row for each line,
 * one open editor below the row being changed, and two ways to add: a line for a contract item, and a line that writes the work
 * without an item. A line sent before keeps its id and its first reported quantity: the author can change it, remove it (it stays,
 * struck through, with its reported quantity) and restore it. A line the checker removed offers no action.
 * The contract item picker, the section list and the revenue figure come from the report screen, which owns their data.
 */
export interface SiteReportLinesProps {
  lines: FormLine[];
  onChange: (lines: FormLine[]) => void;
  errors: SiteReportFormErrors;
  errorText: (key: string) => string | undefined;
  itemById: Map<string, DsrContractItem>;
  /** The unit of a saved line, when the item is not loaded. */
  savedUnit: (line: FormLine) => string | undefined;
  renderItemPicker: (index: number, line: FormLine) => React.ReactNode;
  sections: { value: string; label: string }[];
  hasSections: boolean;
  /** The amount of a line for people who may see money, or null. */
  amountNode: (index: number, line: FormLine) => React.ReactNode;
  /** The check step lets a line carry a quantity without an item. The setting arrives with the next part: until then false. */
  quantityWithoutItem?: boolean;
  lineChanges: DsrLineChange[];
  viewerIsAuthor: boolean;
  /** No contract item can be chosen (the work order has none): only a written line is offered. */
  noItems?: boolean;
  /** The organisation's line columns, live and archived. A live one is offered in the editor, and any with a value shows in the row. */
  columns?: LineColumn[];
}

const isFree = (l: FormLine) => !l.workOrderLineId && l.description !== undefined;
/** A line that was sent before: it has a first reported quantity or time. */
const wasSent = (l: FormLine) => l.reportedQuantity !== undefined;

export const SiteReportLines: React.FC<SiteReportLinesProps> = ({
  lines, onChange, errors, errorText, itemById, savedUnit, renderItemPicker, sections, hasSections, amountNode, quantityWithoutItem = false, lineChanges, viewerIsAuthor, noItems = false, columns = [],
}) => {
  const { t } = useTranslation('siteReport');
  const [open, setOpen] = useState<number | null>(null);
  const isDesktop = useIsDesktop();
  const patch = (i: number, p: Partial<FormLine>) => onChange(lines.map((l, j) => (j === i ? { ...l, ...p } : l)));
  const unitOf = (l: FormLine) => itemById.get(l.workOrderLineId)?.unit || savedUnit(l) || l.reportedUnit || '';
  const remove = (i: number) => {
    const l = lines[i];
    setOpen(null);
    // A line sent before stays in the list, struck through, with its reported quantity. A line never sent just goes.
    if (wasSent(l)) patch(i, { removed: true, quantity: l.quantity === '' ? '' : '0' });
    else onChange(lines.filter((_, j) => j !== i));
  };
  const add = (free: boolean) => {
    onChange([...lines, free ? { workOrderLineId: '', subStage: '', quantity: '', description: '' } : { workOrderLineId: '', subStage: '', quantity: '' }]);
    setOpen(lines.length);
  };
  const withErrors = (i: number) => Object.keys(errors).some((k) => k.startsWith(`progress.${i}.`) && errorText(k) !== undefined);

  const editorFields = (i: number, line: FormLine, free: boolean, unit: string) => (
    <>
    {free ? (
      <>
        <TextArea label={t('lines.work', 'Work')} required value={line.description ?? ''} maxLength={500} rows={2}
          error={errorText(`progress.${i}.description`)}
          onChange={(v) => patch(i, { description: v })} />
        {quantityWithoutItem ? (
          <TextField label={`${t('lines.quantityOptional', 'Quantity done (optional)')}${unit ? ` (${unit})` : ''}`} inputMode="decimal" value={line.quantity}
            error={errorText(`progress.${i}.quantity`)} onChange={(v) => patch(i, { quantity: v })} />
        ) : null}
        <p className="text-sm text-muted-foreground">{t('lines.activityHelp', 'Without a quantity, this line is recorded as an activity and earns no revenue.')}</p>
      </>
    ) : (
      <div className={`grid gap-3 ${hasSections ? 'sm:grid-cols-2' : 'sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]'}`}>
        {renderItemPicker(i, line)}
        {hasSections && (
          <SelectField label={t('progress.section', 'Section')} value={line.sectionId ?? ''} onChange={(v) => patch(i, { sectionId: v })}
            options={[{ value: '', label: t('progress.outsideSections', 'Outside sections') }, ...sections]} />
        )}
        {(itemById.get(line.workOrderLineId)?.catalogue_item_id || line.subStage) ? (
          <TextField label={t('progress.stage', 'Sub-stage')} value={line.subStage} onChange={(v) => patch(i, { subStage: v })} />
        ) : <span aria-hidden />}
        <TextField label={`${t('progress.quantity', 'Quantity done')}${unit ? ` (${unit})` : ''}`} inputMode="decimal" value={line.quantity}
          error={errorText(`progress.${i}.quantity`)} onChange={(v) => patch(i, { quantity: v })} />
      </div>
    )}
    <SiteReportLineFields index={i} line={line} columns={columns.filter((c) => !c.archived_at)} errorText={errorText} onPatch={(p) => patch(i, p)} />
    </>
  );

  return (
    <div className="space-y-3" data-testid="dsr-lines">
      {lines.length > 0 && (
        <InsetSection as="div" variant="plain" flush>
        <ul className="divide-y divide-border" data-testid="dsr-line-list">
          {lines.map((line, i) => {
            const item = itemById.get(line.workOrderLineId);
            const free = isFree(line);
            const unit = unitOf(line);
            const name = free || !line.workOrderLineId
              ? ((line.description ?? '').trim() ? `“${(line.description ?? '').trim()}”` : t('lines.newLine', 'New line'))
              : (item?.description ?? t('progress.itemUnavailable', 'Contract item unavailable'));
            const label = lineLabel(lineChanges, line, viewerIsAuthor);
            const checkerRemoved = Boolean(line.removed) && label.party === 'checker';
            const hasQty = line.quantity.trim() !== '';
            const reported = line.reportedQuantity != null && line.reportedQuantity !== '' ? Number(line.reportedQuantity) : null;
            const changedQty = reported !== null && hasQty && Number(line.quantity) !== reported;
            const detail = lineSummary(line, columns, line.sectionId ? sections.find((s) => s.value === line.sectionId)?.label ?? null : null);
            return (
              <li key={line.id ?? `new-${i}`} data-testid={`dsr-line-${i}`} className={line.removed ? 'bg-muted/40' : undefined}>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-3">
                  <div className="min-w-0 flex-1">
                    <p className={`font-medium text-foreground ${line.removed ? 'line-through' : ''}`}>{name}</p>
                    <p className="text-sm text-muted-foreground">
                      {[free && !hasQty ? t('lines.noQuantity', 'No quantity') : '', detail].filter(Boolean).join(' · ')}
                    </p>
                    {changedQty && (
                      <p className="flex items-baseline justify-between gap-3 text-sm text-muted-foreground" data-testid={`dsr-line-reported-${i}`}>
                        <span>{t('lines.reportedWas', { defaultValue: 'Reported {{quantity}} {{unit}}', quantity: reported, unit }).trim()}</span>
                        <span className="tabular-nums font-medium text-foreground">{`${Number(line.quantity)} ${unit}`.trim()}</span>
                      </p>
                    )}
                    {label.key && <p className="text-sm text-muted-foreground" data-testid={`dsr-line-label-${i}`}>{t(lineLabelKey(label.key), label.fallback)}</p>}
                  </div>
                  {line.origin === 'checker' && !label.key && <StatusPill variant="neutral">{t('lines.addedByChecker', 'Added by checker')}</StatusPill>}
                  {line.removed && !label.key && <StatusPill variant="neutral">{t('lines.removed', 'Removed')}</StatusPill>}
                  {!changedQty && <span className="tabular-nums text-foreground">{hasQty ? `${Number(line.quantity)} ${unit}`.trim() : '—'}</span>}
                  {amountNode(i, line)}
                  {line.removed ? (
                    checkerRemoved
                      ? <span className="text-sm text-muted-foreground" data-testid={`dsr-line-locked-${i}`}>{t('lines.lockedByChecker', 'Removed by the checker')}</span>
                      : <Button variant="ghost" size="sm" onClick={() => { patch(i, { removed: false, quantity: '' }); setOpen(i); }}>{t('lines.restore', 'Restore')}</Button>
                  ) : (
                    <Button variant="ghost" size="sm" aria-expanded={open === i} onClick={() => setOpen(open === i ? null : i)}>{t('lines.change', 'Change')}</Button>
                  )}
                </div>
                {(open === i || (withErrors(i) && !line.removed)) && !line.removed && (isDesktop ? (
                  <div className="space-y-3 border-t border-border bg-muted/30 px-3 py-4" data-testid={`dsr-line-editor-${i}`}>
                    {editorFields(i, line, free, unit)}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Button variant="ghost" onClick={() => remove(i)}><Trash2Icon aria-hidden="true" />{t('lines.delete', 'Delete line')}</Button>
                      <Button variant="outline" onClick={() => setOpen(null)}>{t('lines.done', 'Done')}</Button>
                    </div>
                  </div>
                ) : (
                  <Dialog open modal="trap-focus" onOpenChange={(next) => { if (!next) setOpen(null); }}>
                    <DialogPortal>
                      <div className="fixed inset-0 z-[800] flex items-end">
                        <DialogOverlay data-testid="dsr-line-sheet-scrim" className={cn('z-[800] bg-transparent supports-backdrop-filter:backdrop-blur-none', overlayBackdropClassName)} style={overlayBackdropStyle} />
                        <DialogPopup aria-modal="true" data-testid={`dsr-line-sheet-${i}`} className={cn(overlayMobileContainerClassName, 'max-h-[90dvh] overflow-y-auto')}>
                          <div aria-hidden className="mx-auto mt-3 mb-3 h-1 w-10 rounded-full bg-border" />
                          <DialogTitle className="px-[var(--space-content-inset)] pb-2 text-lg font-semibold text-popover-foreground">{t('lines.sheetTitle', 'Progress line')}</DialogTitle>
                          <div className="space-y-3 px-[var(--space-content-inset)] pb-4">{editorFields(i, line, free, unit)}</div>
                          <div className="flex gap-2 border-t border-border px-[var(--space-content-inset)] py-3 *:flex-1">
                            <Button variant="outline" className="h-11" onClick={() => remove(i)}>{t('lines.delete', 'Delete line')}</Button>
                            <Button className="h-11" onClick={() => setOpen(null)}>{t('lines.done', 'Done')}</Button>
                          </div>
                        </DialogPopup>
                      </div>
                    </DialogPortal>
                  </Dialog>
                ))}
              </li>
            );
          })}
        </ul>
        </InsetSection>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {!noItems && <Button variant="outline" onClick={() => add(false)}>{t('progress.add', 'Add progress')}</Button>}
        <Button variant={noItems ? 'outline' : 'ghost'} onClick={() => add(true)}>{t('lines.writeWork', 'Write work without an item')}</Button>
      </div>
    </div>
  );
};
