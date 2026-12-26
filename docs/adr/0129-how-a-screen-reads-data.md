# ADR-0129: How a screen reads data, and how a database function stays fast

- Status: Accepted
- Date: 2026-12-24
- Related: ADR-0017, ADR-0126, OD-PERF-1 to OD-PERF-4 in `docs/decisions.md`, issue #3733

## Context

Pages were slow because each one did too much work, not because the tables are large. The same few faults were found on many pages:

- a page waited for one read before it started the next
- a read ran once for each row or project
- a save waited for every list in the app to reload
- a database function asked who the caller is once for each row

## Decision

### Screens

1. A screen sends at most 8 reads before its first content and 15 in total (OD-PERF-3).
2. A read starts from the address (record ID, date). It waits for another read only when a price or permission check needs the answer.
3. One read returns the whole list. A row, card or project never sends its own read.
4. Filters, counts and view switches use the rows that the screen already holds.
5. A closed drawer, picker or tab reads nothing.
6. A save waits only for the reads that the next step shows. It sends them together.

### Database functions

1. Write `(select auth_org_id())`, `(select auth_role())` and `(select auth.uid())`. The bare call can run once for each row.
2. Read a set once and join to it. Do not call a function for each row.
3. Limit the rows to the organisation or project before the function adds them up.
4. Time the function with production-size rows, at least six calls on one connection. PostgreSQL can change to a kept plan at the sixth call.
5. A faster version returns the same rows for every role. Compare the old and new answers before the change ships.

### Drawing

The shared parts do this work. A new screen uses them and adds no speed code of its own.

| Need | Shared part | What it does |
|---|---|---|
| A long list | `DataTable`, or `useFirstRows` for a board | Draws the first screenful, then the rest. A return to the list draws it whole, so the place is kept. |
| A menu or explanation in each row | `RowMenu`, `HelpPopover`, or `MenuOnDemand` | Draws a plain button. The first press builds the real menu and passes the press on. |
| A page or tab in its own file | `lazyWithPreload` | Starts the download early. A part that is already loaded draws without a placeholder. |
| Reads that start with the address | `src/lib/routeQueries/pageFirstReads.ts` and `src/lib/projectAreaReads.ts` | Start the same query builder that the page uses, so the key and the function stay in one place. |
| A placeholder above other sections | The height of the finished card | A shorter placeholder moves the page and starts the reads of lower sections too early. |

The organisation's own terms use a private part of i18next, because the library has no public step before it fills in the values. The code is in `src/lib/i18n/index.ts`. Its tests run the real library, so an i18next upgrade that breaks it fails in CI.

## Checks

| Check | What it does | Stops a change |
|---|---|---|
| `npm run check:slow-sql` | Refuses a new migration that asks who the caller is once for each row | Yes |
| `npm run check:unpaged-reads` | Refuses a list read without a page or limit | Yes |
| pgTAP 0646, 0825 | Check that access rules ask who the caller is once | Yes |
| `scripts/perf/check-read-budget.sh` | Opens each screen for each role and counts its reads | Not yet. It reports only. |
| Speed table in [the screen workflow](../ux/screen-workflow.md#speed-check-for-each-screen-change) | The builder and the reviewer check each row | By review |

The read count becomes a stopping check after its recorded limits are measured again. The current limits were recorded on 13 December. In the 23 December run, 409 of 563 screen and role pairs read more than their limit.

No automatic check finds a wait between two reads, or a slow function that is written correctly. The review table covers those.
