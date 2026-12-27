/**
 * Read EVERY row of a list a screen shows one window at a time, for an export (REQ-23).
 * The file must hold the whole current filter, not the rows that happen to be on screen. A window that fails fails the
 * whole read, so an export is never a partial file with no sign that it is partial.
 */

export interface RowWindow<Row> { rows: Row[]; hasMore: boolean }

/** Windows are asked for by number from 0 until one says there is no more. `maxWindows` stops a read that never ends. */
export async function readEveryWindow<Row>(read: (index: number) => Promise<RowWindow<Row>>, maxWindows = 1000): Promise<Row[]> {
  const out: Row[] = [];
  for (let index = 0; index < maxWindows; index++) {
    const window = await read(index);
    out.push(...window.rows);
    if (!window.hasMore) return out;
    if (window.rows.length === 0) throw new Error('The list returned an empty page and said more rows exist.');
  }
  throw new Error('The list has too many pages to export.');
}

interface CursorQuery<Page> {
  data: { pages: Page[] } | undefined;
  hasNextPage: boolean;
  fetchNextPage: () => Promise<{ data: { pages: Page[] } | undefined; hasNextPage: boolean }>;
}

/** The pages of a cursor query (`useInfiniteQuery`) the screen has not loaded yet are read now; any failed page throws. */
export async function readEveryCursorPage<Page, Row>(query: CursorQuery<Page>, rowsOf: (page: Page) => Row[]): Promise<Row[]> {
  let { data, hasNextPage } = query;
  for (let guard = 0; hasNextPage; guard++) {
    if (guard >= 1000) throw new Error('The list has too many pages to export.');
    ({ data, hasNextPage } = await query.fetchNextPage());
  }
  return (data?.pages ?? []).flatMap(rowsOf);
}
