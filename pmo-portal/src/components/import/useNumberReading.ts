import { useCallback, useMemo, useState } from 'react';
import { findAmbiguousNumbers, applyNumberReading, type AmbiguousNumbers, type NumberReading, type ParsedSheet } from '@/src/lib/import';

const NONE: AmbiguousNumbers = { count: 0, example: null, cells: new Map() };

export interface NumberReadingState {
  ambiguous: AmbiguousNumbers;
  reading: NumberReading | null;
  setReading: (reading: NumberReading | null) => void;
  /** The sheet's rows with the file's number reading applied: validation, preview and commit all read these. */
  rows: string[][];
  /** The file has an ambiguous cell and no choice yet: the import must wait. */
  pending: boolean;
}

/**
 * The once-per-file number reading (#3698). `columns` are the sheet columns mapped to number fields. The choice belongs
 * to one sheet: a new file starts with no choice.
 */
export function useNumberReading(sheet: ParsedSheet | null, columns: readonly number[]): NumberReadingState {
  const [choice, setChoice] = useState<{ sheet: ParsedSheet | null; reading: NumberReading | null }>({ sheet: null, reading: null });
  const reading = choice.sheet === sheet ? choice.reading : null;
  const key = columns.join(',');
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` stands for the contents of `columns`
  const ambiguous = useMemo(() => (sheet ? findAmbiguousNumbers(sheet.rows, sheet.textCells, columns) : NONE), [sheet, key]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const rows = useMemo(() => (sheet ? applyNumberReading(sheet.rows, sheet.textCells, columns, reading) : []), [sheet, key, reading]);
  const setReading = useCallback((next: NumberReading | null) => setChoice({ sheet, reading: next }), [sheet]);
  return { ambiguous, reading, setReading, rows, pending: ambiguous.count > 0 && reading === null };
}
