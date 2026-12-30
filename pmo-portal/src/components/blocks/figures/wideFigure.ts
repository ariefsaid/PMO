import type { StatTile } from './StatTiles';

type FigureTile = Pick<StatTile, 'value' | 'loading' | 'error' | 'unavailableReason'>;

/**
 * A figure this wide (e.g. "US$1.000.000", "$10,000,000") does not fit half a phone row at the metric size,
 * and it must not wrap (rule 15), so its tile takes the whole row there (until the pane is `@md`, 28rem: two
 * ~13rem tiles fit abreast again). Width is the character count with
 * separators at half weight ("$1,000,000" fits half a row, "US$210.000" does not).
 * ponytail: calibrated on a 155px phone tile ("US$210.000" overflows, "$6,900,000" fits); re-measure if the metric font changes.
 */
const WIDE_FIGURE_UNITS = 9.25;
export const isWideFigure = (tile: FigureTile, units = WIDE_FIGURE_UNITS) =>
  !tile.loading && !tile.error && tile.unavailableReason == null
  && typeof tile.value === 'string'
  && tile.value.length - 0.5 * (tile.value.match(/[.,\s]/g)?.length ?? 0) > units;

/**
 * Phone 2-col flow: a wide tile takes its row; a tile left alone in the row before it, or at the end,
 * takes its row too, so no row is half empty.
 */
export function phoneRowSpans(tiles: readonly FigureTile[]): boolean[] {
  const rowSpan: boolean[] = tiles.map(() => false);
  let col = 0;
  tiles.forEach((t, i) => {
    if (isWideFigure(t)) { if (col === 1) rowSpan[i - 1] = true; rowSpan[i] = true; col = 0; }
    else col = col === 0 ? 1 : 0;
  });
  if (col === 1) rowSpan[tiles.length - 1] = true;
  return rowSpan;
}
