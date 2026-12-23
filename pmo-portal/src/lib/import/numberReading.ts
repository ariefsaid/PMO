/**
 * Text cells that hold a number with one dot and three digits ("1.250") have two readings: one thousand two hundred
 * fifty (Indonesian grouping) or one and a quarter (decimal point). Only the file's author knows which, so the import
 * asks once per file. A number cell in an .xlsx is never ambiguous. Pure: no React, no locale.
 */
export type NumberReading = 'thousands' | 'decimal';

/** Which cells came as text, parallel to `ParsedSheet.rows`. A missing mask means no cell is known to be text. */
export type TextCellMask = readonly (readonly boolean[])[] | undefined;

// A leading zero ("0.250") has only the decimal reading, so it is not ambiguous.
const AMBIGUOUS = /^[-+]?[1-9]\d{0,2}\.\d{3}$/;
const THOUSANDS_ONLY = /^[-+]?[1-9]\d{0,2}(\.\d{3}){2,}$/;

export const isAmbiguousNumberText = (text: string): boolean => AMBIGUOUS.test(text.trim());

export interface AmbiguousNumbers {
  /** How many cells have two readings. */
  count: number;
  /** The first such cell's text, as the example in the question. */
  example: string | null;
  /** Row index (into `rows`) → the columns of that row's ambiguous cells. */
  cells: ReadonlyMap<number, readonly number[]>;
}

/** The ambiguous cells among the text cells of the given columns. */
export function findAmbiguousNumbers(rows: readonly (readonly string[])[], textCells: TextCellMask, columns: readonly number[]): AmbiguousNumbers {
  const cells = new Map<number, number[]>();
  let count = 0;
  let example: string | null = null;
  rows.forEach((row, r) => {
    for (const c of columns) {
      const text = row[c]?.trim() ?? '';
      if (textCells?.[r]?.[c] && AMBIGUOUS.test(text)) {
        count += 1;
        example ??= text;
        cells.set(r, [...(cells.get(r) ?? []), c]);
      }
    }
  });
  return { count, example, cells };
}

/**
 * The rows with each text cell of the given columns settled: "1.250.000" has only the thousands reading, so it loses its
 * dots. An ambiguous cell loses its dots when the file means thousands, and stays as written when it means decimal.
 * Every other cell is left exactly as it was. With no choice yet, ambiguous cells stay as written.
 */
export function applyNumberReading(rows: string[][], textCells: TextCellMask, columns: readonly number[], reading: NumberReading | null): string[][] {
  if (!textCells || columns.length === 0) return rows;
  return rows.map((row, r) => {
    let next: string[] | null = null;
    for (const c of columns) {
      const text = row[c]?.trim() ?? '';
      if (!textCells[r]?.[c]) continue;
      if (THOUSANDS_ONLY.test(text) || (reading === 'thousands' && AMBIGUOUS.test(text))) {
        next ??= [...row];
        next[c] = text.replace(/\./g, '');
      }
    }
    return next ?? row;
  });
}

/** The example's two readings as plain numbers (1250 and 1.25), for the reader's number format to show. */
export function readingsOf(example: string): Record<NumberReading, number> {
  const text = example.trim();
  return { thousands: Number(text.replace(/\./g, '')), decimal: Number(text) };
}
