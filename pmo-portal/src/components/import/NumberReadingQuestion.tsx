import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { SelectField } from '@/src/components/blocks/fields';
import { readingsOf, type NumberReading } from '@/src/lib/import';
import { getNumberLocale } from '@/src/lib/locale/activeLocale';
import type { NumberReadingState } from './useNumberReading';

/** The words of the question and the marker, shared by every import. */
export function useNumberReadingWords() {
  const { t } = useTranslation('import');
  return {
    blocked: t('import:numberReading.blocked', 'Choose how to read the numbers with a dot before importing.'),
    rowMarked: (example: string) => t('import:numberReading.rowMarked', '{{example}} can be read two ways. Choose a reading above.', { example }),
  };
}

/**
 * Asks once for the file which reading the dotted numbers have, with the first such cell as the example. Shows nothing when
 * no cell is ambiguous. No reading is pre-selected.
 */
export function NumberReadingQuestion({ state, describedById }: { state: NumberReadingState; describedById?: string }) {
  const id = useId();
  const { t } = useTranslation('import');
  const { ambiguous, reading, setReading } = state;
  if (ambiguous.count === 0 || ambiguous.example === null) return null;
  const example = ambiguous.example;
  const both = readingsOf(example);
  const show = (n: number) => new Intl.NumberFormat(getNumberLocale(), { maximumFractionDigits: 3 }).format(n);
  return (
    <div className="flex flex-col gap-1.5 rounded-md border border-border p-3" data-testid="number-reading-question" id={describedById}>
      <p className="text-control text-muted-foreground">
        {t('import:numberReading.count', { count: ambiguous.count, defaultValue_one: '{{count}} number in this file has a dot and three digits after it.', defaultValue_other: '{{count}} numbers in this file have a dot and three digits after them.' })}
      </p>
      <label htmlFor={id} className="text-control font-medium text-foreground">
        {t('import:numberReading.question', '{{example}} in this file means', { example })}
        <span className="ml-0.5 text-destructive">*</span>
      </label>
      <SelectField
        id={id}
        label=""
        hideLabel
        required
        value={reading ?? ''}
        onChange={(next) => setReading(next === '' ? null : (next as NumberReading))}
        options={[
          { value: '', label: t('import:numberReading.choose', '— Choose a reading —') },
          { value: 'thousands', label: t('import:numberReading.thousands', '{{value}} (the dot groups thousands)', { value: show(both.thousands) }) },
          { value: 'decimal', label: t('import:numberReading.decimal', '{{value}} (the dot is a decimal point)', { value: show(both.decimal) }) },
        ]}
      />
    </div>
  );
}
