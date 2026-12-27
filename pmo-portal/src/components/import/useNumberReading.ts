import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { findAmbiguousNumbers, applyNumberReading, type AmbiguousNumbers, type NumberReading, type ParsedSheet } from '@/src/lib/import';

/** The words of the question and the marker, shared by every import. */
export function useNumberReadingWords() {
  const { t } = useTranslation('import');
  return {
    blocked: t('import:numberReading.blocked', 'Choose how to read the numbers with a dot or comma before importing.'),
    rowMarked: (example: string) => t('import:numberReading.rowMarked', '{{example}} can be read two ways. Choose a reading above.', { example }),
  };
}

const NONE: AmbiguousNumbers = { count: 0, example: null, mixed: false, dots: 0, cells: new Map() };
const NO_MARKS: ReadonlyMap<number, string> = new Map();

/** A second worksheet (child rows folded onto the first sheet's rows): its number columns join the same one question. */
export interface ExtraGrid {
  rows: string[][];
  textCells?: boolean[][];
  /** The child sheet's columns mapped to number fields. */
  columns: readonly number[];
  /** The first-sheet row a child row belongs to, or null. */
  parentOf: (childRow: number) => number | null;
}

export interface NumberReadingState {
  /** Ambiguous cells of the first sheet and the second sheet together. `cells` names first-sheet cells only. */
  ambiguous: AmbiguousNumbers;
  reading: NumberReading | null;
  setReading: (reading: NumberReading | null) => void;
  /** The sheet's rows with the file's number reading applied: validation, preview and commit all read these. */
  rows: string[][];
  /** The second sheet's rows with the same reading applied. */
  extraRows: string[][];
  /** First-sheet row → the first ambiguous text among the child rows folded onto it. */
  extraMarks: ReadonlyMap<number, string>;
  /** The file has an ambiguous cell and no choice yet: the import must wait. */
  pending: boolean;
}

/**
 * The once-per-file number reading (#3698). `columns` are the sheet columns mapped to number fields. The choice belongs
 * to one sheet: a new file starts with no choice.
 */
export function useNumberReading(sheet: ParsedSheet | null, columns: readonly number[], extra?: ExtraGrid | null): NumberReadingState {
  const [choice, setChoice] = useState<{ sheet: ParsedSheet | null; reading: NumberReading | null }>({ sheet: null, reading: null });
  const reading = choice.sheet === sheet ? choice.reading : null;
  const key = columns.join(',');
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` stands for the contents of `columns`
  const first = useMemo(() => (sheet ? findAmbiguousNumbers(sheet.rows, sheet.textCells, columns) : NONE), [sheet, key]);
  const second = useMemo(() => (extra ? findAmbiguousNumbers(extra.rows, extra.textCells, extra.columns) : NONE), [extra]);
  const ambiguous = useMemo<AmbiguousNumbers>(
    () => {
      if (second.count === 0) return first;
      const count = first.count + second.count;
      const dots = first.dots + second.dots;
      return { count, example: first.example ?? second.example, mixed: dots > 0 && dots < count, dots, cells: first.cells };
    },
    [first, second],
  );
  const extraMarks = useMemo(() => {
    if (!extra || second.count === 0) return NO_MARKS;
    const marks = new Map<number, string>();
    for (const [childRow, cols] of second.cells) {
      const parent = extra.parentOf(childRow);
      if (parent !== null && !marks.has(parent)) marks.set(parent, extra.rows[childRow][cols[0]].trim());
    }
    return marks;
  }, [extra, second]);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- key stands for the contents of columns
  const rows = useMemo(() => (sheet ? applyNumberReading(sheet.rows, sheet.textCells, columns, reading) : []), [sheet, key, reading]);
  const extraRows = useMemo(() => (extra ? applyNumberReading(extra.rows, extra.textCells, extra.columns, reading) : []), [extra, reading]);
  const setReading = useCallback((next: NumberReading | null) => setChoice({ sheet, reading: next }), [sheet]);
  return { ambiguous, reading, setReading, rows, extraRows, extraMarks, pending: ambiguous.count > 0 && reading === null };
}
