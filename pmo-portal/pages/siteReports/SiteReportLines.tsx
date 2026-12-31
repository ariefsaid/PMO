import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronRightIcon, Trash2Icon } from 'lucide-react';
import { cn } from '@/src/components/shadcn/cn';
import { Dialog, DialogOverlay, DialogPopup, DialogPortal, DialogTitle } from '@/src/components/shadcn/dialog';
import { overlayBackdropClassName, overlayBackdropStyle, overlayMobileContainerClassName } from '@/src/components/blocks/OverlaySurface';
import { useIsDesktop } from '@/src/hooks/useIsDesktop';
import { Button } from '@/src/components/blocks/ActionButton';
import { LineLabelBadge } from './LineLabelBadge';
import { InsetSection } from '@/src/components/blocks/RecordSection';
import { SelectField, TextArea, TextField } from '@/src/components/blocks/fields';
import type { DsrContractItem, DsrLineChange } from '@/src/lib/db/dailySiteReports';
import type { LineColumn } from '@/src/lib/db/dsrLineColumns';
import type { FormLine, SiteReportFormErrors } from './siteReportForm';
import { lineLabel, lineLabelKey } from './lineLabel';
import { LinkButton } from './LinkButton';
import { StageField, type StageLoad } from './StageField';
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
  /** The stages of each catalogue item, by catalogue item id. An item with no entry has no stage. */
  stagesByLine?: Record<string, string[]>;
  stagesLoad?: StageLoad;
  onStagesRetry?: () => void;
  /** Tells the screen which catalogue item's stages a line being edited needs. */
  onStageNeed?: () => void;
  /** False until the line history has answered: a removed line then offers no Restore, as nobody knows yet who removed it. */
  changesReady?: boolean;
}

const COLS = 'grid-cols-[minmax(0,1fr)_5.5rem_6.5rem_4rem_4.5rem]';
const isFree = (l: FormLine) => !l.workOrderLineId && l.description !== undefined;
/** A line that was sent before: it has a first reported quantity or time. */
/** A line that was sent before, or a stored line the checker added: the author's Delete keeps it, struck through, with its label. */
const wasSent = (l: FormLine) => l.reportedQuantity !== undefined || (l.origin === 'checker' && Boolean(l.id));

export const SiteReportLines: React.FC<SiteReportLinesProps> = ({
  lines, onChange, errors, errorText, itemById, savedUnit, renderItemPicker, sections, hasSections, amountNode, quantityWithoutItem = false, lineChanges, viewerIsAuthor, noItems = false, columns = [], stagesByLine, stagesLoad, onStagesRetry, onStageNeed, changesReady = true,
}) => {
  const { t } = useTranslation('siteReport');
  const [open, setOpen] = useState<number | null>(null);
  // A report that was sent before shows Reported and Checked side by side (sr-returned).
  const sentMode = lines.some(wasSent);
  const listRef = useRef<HTMLUListElement>(null);
  // The stages of the item of the line being edited are read now, not with the page.
  useEffect(() => {
    if (open === null) return;
    const cat = itemById.get(lines[open]?.workOrderLineId ?? '')?.catalogue_item_id;
    if (cat) onStageNeed?.();
  }, [open, lines, itemById, onStageNeed]);
  const isDesktop = useIsDesktop();
  const patch = (i: number, p: Partial<FormLine>) => onChange(lines.map((l, j) => (j === i ? { ...l, ...p } : l)));
  const unitOf = (l: FormLine) => itemById.get(l.workOrderLineId)?.unit || savedUnit(l) || l.reportedUnit || l.unit || '';
  const remove = (i: number) => {
    const l = lines[i];
    setOpen(null);
    // The opener of the sheet goes away: focus returns to the list.
    window.setTimeout(() => listRef.current?.focus(), 0);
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
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField label={t('lines.quantityOptional', 'Quantity done (optional)')} inputMode="decimal" value={line.quantity}
              error={errorText(`progress.${i}.quantity`)} onChange={(v) => patch(i, { quantity: v })} />
            <TextField label={t('lines.unit', 'Unit')} value={line.unit ?? ''} maxLength={40} error={errorText(`progress.${i}.unit`)} onChange={(v) => patch(i, { unit: v })} />
          </div>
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
        <StageField value={line.subStage} catalogue={Boolean(itemById.get(line.workOrderLineId)?.catalogue_item_id)} load={stagesLoad} onRetry={onStagesRetry} stages={stagesByLine ? (stagesByLine[line.workOrderLineId] ?? []) : undefined} onChange={(v) => patch(i, { subStage: v })} />
        {wasSent(line) && line.reportedQuantity != null && line.reportedQuantity !== '' && (
          <TextField label={`${t('check.reported', 'Reported')}${unit ? ` (${unit})` : ''}`} value={String(Number(line.reportedQuantity))} disabled onChange={() => undefined} data-testid={`dsr-line-reported-field-${i}`} />
        )}
        <TextField label={`${quantityWithoutItem && wasSent(line) ? t('check.checked', 'Checked quantity') : t('progress.quantity', 'Quantity done')}${unit ? ` (${unit})` : ''}`} inputMode="decimal" value={line.quantity} className="text-right tabular-nums"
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
        {sentMode && isDesktop && (
          <div className={'grid gap-x-3 border-b border-border bg-surface px-3 py-2 text-muted-foreground ' + COLS} aria-hidden>
            <span>{t('check.work', 'Work')}</span>
            <span className="text-right">{t('check.reported', 'Reported')}</span>
            <span className="text-right">{t('check.checked', 'Checked quantity')}</span>
            <span>{t('progress.unit', 'Unit')}</span>
            <span />
          </div>
        )}
        <ul ref={listRef} tabIndex={-1} className="divide-y divide-border outline-none" data-testid="dsr-line-list">
          {lines.map((line, i) => {
            const item = itemById.get(line.workOrderLineId);
            const free = isFree(line);
            const unit = unitOf(line);
            const name = free || !line.workOrderLineId
              ? ((line.description ?? '').trim() ? `“${(line.description ?? '').trim()}”` : t('lines.newLine', 'New line'))
              : (item?.description ?? t('progress.itemUnavailable', 'Contract item unavailable'));
            const label = lineLabel(lineChanges, line, viewerIsAuthor);
            const checkerRemoved = Boolean(line.removed) && label.party === 'checker';
            const badge: { text: string; tone: 'grey' | 'blue' } | null = label.key ? { text: t(lineLabelKey(label.key), label.fallback), tone: label.tone }
              : line.origin === 'checker' ? { text: t('lines.addedByChecker', 'Added by checker'), tone: 'blue' }
              : line.removed ? { text: t('lines.removed', 'Removed'), tone: 'grey' } : null;
            const foremanWords = line.workOrderLineId && (line.description ?? '').trim() ? t('lines.writtenByForeman', { defaultValue: 'Written by the foreman: “{{words}}”', words: (line.description ?? '').trim() }) : null;
            const hasQty = line.quantity.trim() !== '';
            const reported = line.reportedQuantity != null && line.reportedQuantity !== '' ? Number(line.reportedQuantity) : null;
            const changedQty = reported !== null && hasQty && Number(line.quantity) !== reported;
            const detail = lineSummary(line, columns, line.sectionId ? sections.find((s) => s.value === line.sectionId)?.label ?? null : null);
            return (
              <li key={line.id ?? `new-${i}`} data-testid={`dsr-line-${i}`} className={line.removed ? 'bg-muted/40' : undefined}>
                {/* On a phone the whole card opens the sheet, and a chevron says so (approved pictures). */}
                <div className={cn(sentMode && isDesktop ? 'grid items-center gap-x-3 px-3 py-3 ' + COLS : 'flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-3', !isDesktop && !line.removed && 'cursor-pointer')}
                  {...(!isDesktop && !line.removed ? {
                    role: 'button', tabIndex: 0, 'aria-label': t('lines.openLine', { defaultValue: 'Open {{name}}', name }),
                    onClick: () => setOpen(open === i ? null : i),
                    onKeyDown: (e: React.KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpen(open === i ? null : i); } },
                  } : {})}>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start gap-2">
                      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
                        <p className={`break-words font-medium text-foreground ${line.removed ? 'line-through' : ''}`}>{name}</p>
                        {badge && <LineLabelBadge tone={badge.tone} testId={`dsr-line-label-${i}`}>{badge.text}</LineLabelBadge>}
                      </div>
                      {!isDesktop && !line.removed && <ChevronRightIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />}
                    </div>
                    <p className={cn('text-sm text-muted-foreground', line.removed && 'line-through')}>
                      {[free && !hasQty ? t('lines.noQuantity', 'No quantity') : '', foremanWords, detail].filter(Boolean).join(' · ')}
                    </p>
                    {sentMode && !isDesktop && (
                      <p className="mt-1 flex items-baseline justify-between gap-3 text-sm text-muted-foreground" data-testid={`dsr-line-reported-${i}`}>
                        <span>{t('check.reportedValue', { defaultValue: 'Reported {{value}}', value: reported === null ? '—' : `${reported} ${unit}`.trim() })}</span>
                        <span className={cn('text-foreground', changedQty && 'font-semibold')}>{t('check.checkedValue', { defaultValue: 'Checked {{value}}', value: hasQty ? `${Number(line.quantity)} ${unit}`.trim() : '—' })}</span>
                      </p>
                    )}
                    {line.removed && !isDesktop && !checkerRemoved && changesReady && (
                      <LinkButton className="mt-1" onClick={() => { patch(i, { removed: false, quantity: '' }); setOpen(i); }}>{t('lines.restore', 'Restore')}</LinkButton>
                    )}
                  </div>
                  {sentMode && isDesktop ? (
                    <>
                      <span className="text-right tabular-nums text-foreground" data-testid={`dsr-line-reported-${i}`}>{reported === null ? '—' : reported}</span>
                      <span className={cn('text-right tabular-nums text-foreground', changedQty && 'font-semibold')}>{hasQty ? Number(line.quantity) : '—'}</span>
                      <span className="text-foreground">{unit}</span>
                    </>
                  ) : !sentMode && <span className="tabular-nums text-foreground">{hasQty ? `${Number(line.quantity)} ${unit}`.trim() : '—'}</span>}
                  {amountNode(i, line)}
                  {isDesktop && (line.removed ? (
                    checkerRemoved || !changesReady
                      ? <span className="sr-only" data-testid={`dsr-line-locked-${i}`}>{t('lines.lockedByChecker', 'Removed by the checker')}</span>
                      : <LinkButton className="justify-self-end" onClick={() => { patch(i, { removed: false, quantity: '' }); setOpen(i); }}>{t('lines.restore', 'Restore')}</LinkButton>
                  ) : (
                    <LinkButton className="justify-self-end" aria-expanded={open === i} onClick={() => setOpen(open === i ? null : i)}>{t('lines.change', 'Change')}</LinkButton>
                  ))}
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
