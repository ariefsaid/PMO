export interface WidthTrack {
  /** The least width that cuts nothing. */
  least: number;
  /** A text column can wrap down to this width, but only when that lets the whole table fit. */
  squeezed?: number;
  /** The width the column asks for. */
  preferred: number;
  most?: number;
  /** The width at which its longest text stays on one line, once measured. */
  natural?: number;
  /** A person chose this width: it does not flex. */
  saved?: number;
  /** Takes width that no text needs (a name or a text column, not a figure or a badge). */
  grows: boolean;
}

/** The part of a text's one-line width that holds it in two lines. Above a half, because words do not break evenly. */
const TWO_LINES = 0.65;

/**
 * Share a table's width between its columns.
 *
 * Every column first gets its least width. The rest goes, in this order, to text that needs more than
 * two lines, to the text inside each column's preferred width, to text that still wraps, to the preferred widths, and last to the text
 * columns in proportion to their size. A table whose least widths do not fit wraps its text more.
 * The total passes `available` only when that is not enough.
 */
export function splitColumnWidths(tracks: readonly WidthTrack[], available?: number): number[] {
  const most = tracks.map((track) => Math.max(track.most ?? Infinity, track.least));
  const within = (index: number, width: number) => Math.min(most[index], Math.max(tracks[index].least, width));
  if (!available) return tracks.map((track, index) => track.saved ?? within(index, track.preferred));

  const sizes = tracks.map((track) => track.saved ?? track.least);
  let spare = available - sizes.reduce((sum, size) => sum + size, 0);
  if (spare < 0) {
    const give = tracks.map((track) => (track.saved === undefined ? Math.max(0, track.least - (track.squeezed ?? track.least)) : 0));
    const room = give.reduce((sum, width) => sum + width, 0);
    return room < -spare ? sizes : sizes.map((size, index) => Math.floor(size + (give[index] * spare) / room));
  }
  const raise = (gaps: number[]) => {
    const wanted = gaps.reduce((sum, gap) => sum + gap, 0);
    if (spare <= 0 || wanted <= 0) return;
    const factor = Math.min(1, spare / wanted);
    gaps.forEach((gap, index) => { sizes[index] += gap * factor; });
    spare -= wanted * factor;
  };
  const targets: Array<(track: WidthTrack) => number> = [
    (track) => (track.natural ?? 0) * TWO_LINES,
    (track) => Math.min(track.preferred, track.natural ?? track.preferred),
    (track) => track.natural ?? track.preferred,
    (track) => track.preferred,
  ];
  for (const target of targets) {
    raise(tracks.map((track, index) => (track.saved === undefined ? Math.max(0, within(index, target(track)) - sizes[index]) : 0)));
  }
  // Rather than leave width empty, text passes its column's most to stay on one line.
  raise(tracks.map((track, index) => (track.saved === undefined && track.grows ? Math.max(0, (track.natural ?? 0) - sizes[index]) : 0)));
  // Nothing wraps now. Text columns grow to their most, then every flexible column shares the remainder.
  const share = (takes: (index: number) => boolean, limit: (index: number) => number) => {
    for (let pass = 0; pass < tracks.length && spare > 0.5; pass += 1) {
      const open = tracks.map((track, index) => track.saved === undefined && takes(index) && sizes[index] < limit(index) - 0.5);
      const weight = sizes.reduce((sum, size, index) => sum + (open[index] ? size : 0), 0);
      if (weight === 0) return;
      const room = spare;
      raise(sizes.map((size, index) => (open[index] ? Math.min(limit(index) - size, (room * size) / weight) : 0)));
    }
  };
  share((index) => tracks[index].grows, (index) => most[index]);
  share((index) => tracks[index].least !== tracks[index].most, () => Infinity);
  return sizes.map(Math.floor);
}
