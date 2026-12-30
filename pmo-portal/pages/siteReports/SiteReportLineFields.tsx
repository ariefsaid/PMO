import React from 'react';
import { useTranslation } from 'react-i18next';
import { SelectField, TextField } from '@/src/components/blocks/fields';
import type { LineColumn } from '@/src/lib/db/dsrLineColumns';
import type { FormLine } from './siteReportForm';

/**
 * The fields of a progress line that every organisation can fill and that follow the quantity (migration 3187): the sub area, the scope of work and
 * the organisation's own columns on one grid, then the remark across the row. Every one is optional. An archived column is not offered: its value stays
 * on the line and shows in the summary. Placement follows the approved picture of the entry screen.
 */
export interface SiteReportLineFieldsProps {
  index: number;
  line: FormLine;
  /** The columns offered: the live ones, in the organisation's order. */
  columns: LineColumn[];
  errorText: (key: string) => string | undefined;
  onPatch: (patch: Partial<FormLine>) => void;
}

export const SiteReportLineFields: React.FC<SiteReportLineFieldsProps> = ({ index: i, line, columns, errorText, onPatch }) => {
  const { t } = useTranslation('siteReport');
  const setExtra = (id: string, v: string) => onPatch({ extra: { ...(line.extra ?? {}), [id]: v } });
  return (
    <>
      <div className="grid grid-cols-2 items-end gap-3 sm:grid-cols-3" data-testid={`dsr-line-fields-${i}`}>
        <TextField label={t('lines.subArea', 'Sub area')} value={line.subArea ?? ''} maxLength={200} error={errorText(`progress.${i}.subArea`)} onChange={(v) => onPatch({ subArea: v })} />
        <TextField label={t('lines.scopeOfWork', 'Scope of work')} value={line.scopeOfWork ?? ''} maxLength={200} error={errorText(`progress.${i}.scopeOfWork`)} onChange={(v) => onPatch({ scopeOfWork: v })} />
        {columns.map((c) => {
          const value = line.extra?.[c.id] ?? '';
          const error = errorText(`progress.${i}.extra.${c.id}`);
          if (c.kind === 'choice') {
            const options = c.options ?? [];
            // A value that is no longer in the list stays choosable, so opening the line does not drop it.
            const all = value !== '' && !options.includes(value) ? [...options, value] : options;
            return (
              <SelectField key={c.id} label={c.label} value={value} error={error} onChange={(v) => setExtra(c.id, v)}
                options={[{ value: '', label: t('lines.notSet', 'Not set') }, ...all.map((o) => ({ value: o, label: o }))]} />
            );
          }
          return (
            <TextField key={c.id} label={c.label} value={value} error={error} onChange={(v) => setExtra(c.id, v)}
              {...(c.kind === 'number' ? { inputMode: 'decimal' as const } : { maxLength: 200 })} />
          );
        })}
      </div>
      <TextField label={t('lines.remark', 'Line note')} placeholder={t('lines.remarkPlaceholder', 'Optional')} value={line.remark ?? ''} maxLength={500}
        error={errorText(`progress.${i}.remark`)} onChange={(v) => onPatch({ remark: v })} />
    </>
  );
};
