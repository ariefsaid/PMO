/**
 * erpnext/keysetScan.ts — the ONE bounded, resumable walk over a live ERPNext list that both the ledger
 * mirror feed and the doctype sweep use (THEME-DATA-03, ADP-016/018).
 *
 * ERPNext list rows move: an update sets `modified = now()`, so an already-read row jumps to the end of
 * a `modified asc` listing. An OFFSET walk (`limit_start`) then skips the row after it, and a cursor of
 * `modified` alone re-reads the same tie group forever once one instant ties more rows than a tick's
 * page budget. This walk pages by the composite `(modified, name)` KEYSET instead: it resumes strictly
 * after the last row read. Frappe filters AND together, so "after (m, n)" is two reads — the rest of the
 * `modified = m` tie group (`name > n`), then `modified > m` — and a tie group of any size drains by
 * `name` across ticks.
 *
 * The persisted cursor is `modified|name`. `modified` is a fixed-width Frappe datetime with no `|`, so
 * string order of the cursor is the composite order (the watermark tables compare these as text), and a
 * legacy bare-timestamp cursor sorts before every composite of the same instant and is read INCLUSIVELY.
 *
 * Pure + Deno-importable; the caller supplies the page read, so each module keeps its own Frappe
 * vocabulary (doctype, fields, envelope validation) and a malformed page simply throws out of `read`
 * before anything is returned — a scan never advances on an incomplete result.
 */

const CURSOR_SEP = '|';

/** Frappe drops `.000000` when serialising a whole-second datetime; pad to 6 digits so text order is time order. */
const padMicros = (m: string): string => /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d(\.\d{1,6})?$/.test(m) ? m.padEnd(26, m.includes('.') ? '0' : '.000000') : m;

export const formatKeysetCursor = (modified: string, name: string): string => `${padMicros(modified)}${CURSOR_SEP}${name}`;

export function parseKeysetCursor(since: string): { modified: string; name: string | null } {
  const i = since.indexOf(CURSOR_SEP);
  return i < 0 ? { modified: since, name: null } : { modified: since.slice(0, i), name: since.slice(i + 1) };
}

/** True when `next` is strictly after `prior` in composite cursor order. A composite prior compares as
 *  text — string order of `modified|name` IS the composite order, so draining a tie group by `name` is
 *  progress. A legacy bare-timestamp prior (pre-composite watermark) compares at instant granularity:
 *  its poll already covered the whole instant, so the inclusive boundary re-list (same padded `modified`)
 *  is not progress — only a strictly later `modified` is; a raw text compare would read the padded
 *  composite of the SAME instant as "later" and break the caught-up (null) report. */
export function isAfterKeysetCursor(prior: string, next: string): boolean {
  if (prior.includes(CURSOR_SEP)) return next > prior;
  return padMicros(parseKeysetCursor(next).modified) > padMicros(prior);
}

export interface KeysetRow { name: string; modified: string }

export interface KeysetScanOpts<R extends KeysetRow> {
  /** The persisted cursor (composite or legacy bare timestamp); null/undefined/'' = from the beginning. */
  since?: string | null;
  pageSize: number;
  /** Maximum DATA pages (non-empty reads) in one call; an empty probe is free. */
  maxPages: number;
  /** Reads one page: the caller's scope filters plus `extra` (the keyset bounds), ordered
   *  `modified asc, name asc`, at most `pageSize` rows. Must throw on a malformed response. */
  read: (extra: Array<[string, string, string]>) => Promise<R[]>;
  /**
   * Read again this many seconds before the cursor (#3805). ERPNext stamps `modified` when a save starts, so a document
   * that commits late carries a `modified` older than a row the walk already passed, and a walk that resumes strictly
   * after its cursor never sees it. The rows of the window come back with the new ones, and the caller applies a row
   * twice without harm (the apply guard re-applies the same state). Default 0: no overlap.
   */
  overlapSeconds?: number;
  /** The most DATA pages the overlap read may take (default 1), so the extra requests per call stay bounded: at most two per page (a page can add a tie-group read). */
  overlapMaxPages?: number;
  /** The clock, for tests. */
  now?: () => number;
}

export interface KeysetScanResult<R> {
  /** The overlap rows, then the walk's. An overlap row that the walk reads again is not repeated. */
  rows: R[];
  /** How many of the first `rows` come from the overlap only. The caller may leave out the ones it already holds unchanged. */
  replayed?: number;
  /** False = the page budget ended on a full page; resume from `cursor`. */
  caughtUp: boolean;
  /** Composite cursor of the last row read, or null if none was read (keep the stored one). */
  cursor: string | null;
}

/** A cursor older than this has no overlap read: no save takes a day, and a quiet list would read the same rows again at every run.
 *  A Frappe datetime is in the site's own time zone, which is at most 14 hours from UTC, so a day and 14 hours is the safe limit. */
const OVERLAP_MAX_AGE_MS = 38 * 3_600_000;
const cursorAgeMs = (modified: string, now: number): number => now - Date.parse(`${modified.slice(0, 19).replace(' ', 'T')}Z`);

/** A Frappe datetime moved by whole seconds, written back in the same fixed width; null when the text is not a datetime. */
function shiftSeconds(modified: string, seconds: number): string | null {
  const m = /^(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d)(?:\.(\d{1,6}))?$/.exec(modified);
  if (!m) return null;
  const t = Date.parse(`${m[1]}T${m[2]}Z`);
  if (Number.isNaN(t)) return null;
  const shifted = new Date(t + seconds * 1000).toISOString();                       // 2026-03-10T09:50:00.000Z
  return `${shifted.slice(0, 10)} ${shifted.slice(11, 19)}.${(m[3] ?? '').padEnd(6, '0')}`;
}

export async function scanByKeyset<R extends KeysetRow>(opts: KeysetScanOpts<R>): Promise<KeysetScanResult<R>> {
  const { pageSize, maxPages, read } = opts;
  const rows: R[] = [];
  let replayed = 0;                       // rows of the overlap pass: they never set the cursor
  const result = (caughtUp: boolean): KeysetScanResult<R> => {
    const last = rows.length > replayed ? rows[rows.length - 1] : undefined;
    // A tie group at the cursor, or a document saved again during the scan, is in the overlap and in the walk: the walk's row is the newer one.
    const lastIndex = new Map(rows.map((r, i) => [r.name, i]));
    const back = rows.slice(0, replayed).filter((r, i) => lastIndex.get(r.name) === i);
    return { rows: [...back, ...rows.slice(replayed)], ...(back.length ? { replayed: back.length } : {}), caughtUp, cursor: last ? formatKeysetCursor(last.modified, last.name) : null };
  };

  const start = opts.since ? parseKeysetCursor(opts.since) : null;
  // The overlap pass: the rows from `overlapSeconds` before the cursor up to the cursor, at most `overlapMaxPages` pages. The walk below
  // then continues from the cursor as before, so the returned cursor is still the last row of the walk and never moves back.
  if (start && (opts.overlapSeconds ?? 0) > 0 && !(cursorAgeMs(start.modified, (opts.now ?? Date.now)()) > OVERLAP_MAX_AGE_MS)) {
    const from = shiftSeconds(start.modified, -(opts.overlapSeconds as number));
    if (from !== null) {
      const back = await scanByKeyset<R>({
        since: from, pageSize, maxPages: Math.max(1, opts.overlapMaxPages ?? 1),
        read: (extra) => read([...extra, ['modified', '<=', start.modified]]),
      });
      rows.push(...back.rows);
      replayed = rows.length;
    }
  }
  // `tail` = the last row read: drain its tie group (same `modified`, greater `name`) before moving on.
  let tail: { modified: string; name: string } | null = start?.name != null ? { modified: start.modified, name: start.name } : null;
  let strictAfter: string | null = tail ? tail.modified : null; // `modified >` bound once the tie group is drained
  let inclusiveFrom: string | null = start && start.name == null ? start.modified : null; // a legacy bare cursor
  let dataPages = 0;
  for (;;) {
    if (tail) {
      const group = await read([['modified', '=', tail.modified], ['name', '>', tail.name]]);
      if (group.length > 0) {
        rows.push(...group);
        dataPages += 1;
        const last = group[group.length - 1]!;
        tail = { modified: last.modified, name: last.name };
        strictAfter = tail.modified;
        // A full tie page may have more behind it; a short one has drained the instant, but the later
        // instants are only read if budget remains.
        if (dataPages >= maxPages) return result(false);
        if (group.length === pageSize) continue;
      }
    }
    const next = await read(strictAfter !== null ? [['modified', '>', strictAfter]] : inclusiveFrom !== null ? [['modified', '>=', inclusiveFrom]] : []);
    inclusiveFrom = null;
    if (next.length === 0) return result(true);
    rows.push(...next);
    dataPages += 1;
    if (next.length < pageSize) return result(true);
    if (dataPages >= maxPages) return result(false);
    const last = next[next.length - 1]!;
    tail = { modified: last.modified, name: last.name };
    strictAfter = tail.modified;
  }
}
