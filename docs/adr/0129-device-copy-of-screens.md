# ADR-0129 — Screens reopen from a copy kept on the device

- **Status:** Accepted (30 Nov 2026, owner ruling on #3021: yes, all screens)
- **Deciders:** owner; Director
- **Related:** ADR-0016 (RLS is the authority), ADR-0017 (repository seam), ADR-0005 (one shared query client),
  OD-PERF-1/OD-PERF-2 (speed targets, map #3014). **Spec:** [`docs/specs/persisted-query-cache.spec.md`](../specs/persisted-query-cache.spec.md).

## Context

On a weak phone a screen waits for each of its reads before it paints, every time the app opens. The reads are small;
the wait is the network. The owner ruled that every screen may reopen from the last data that person was shown and
refresh in the background. This puts business data, money figures included, at rest on the device.

## Decision

1. **The official TanStack persistence, not our own cache.** `@tanstack/react-query-persist-client` restores and
   subscribes; `@tanstack/query-async-storage-persister` throttles writes (one per 2 s at most); `idb-keyval` is the
   IndexedDB store. IndexedDB, not localStorage: it does not share the 5 MB budget the sign-in session lives in, and it
   keeps dates, maps and sets as they are.
2. **One copy per person, organisation and role, one person per device.** Database `pmo-screens`, store `v1`, key
   `<user id>:<organisation id>:<role>:<built-in role>`. Starting a copy deletes every other key first, so a role change
   starts an empty copy; a role change inside a session also drops what was read under the old role. Writes go only to
   the key of the person signed in now; a write queued for anyone else, or from a start that a later start or wipe
   replaced, is dropped.
3. **Only what the server already returned to that person, each result younger than 24 h.** The copy is the dehydrated
   query cache: successful query results the person's own session read under RLS. Never mutations, never the session or
   its tokens (those are not in the query cache), never a failed or pending read. A copy read back passes the same rules
   before anything is restored.
4. **Never kept** (`NEVER_KEPT_ROOTS` / `NEVER_KEPT_PREFIXES` in `src/lib/queryPersistence.ts`, and any query with
   `meta: { persist: false }`): access answers (`may-see-prices`, `org-hide-prices-enabled`, `may-order-purchases`,
   `org-lifecycle-state`, `money-projects`, `orgFeatures`, the scheduled-reports access switch), so a copy never decides
   what a person may see; operator answers and usage totals (`operator`, `usage`), which can cross organisations;
   credentials (`field-login-link`, `stock-handover-photo`); connection settings (`integrations`, `odoo`, `m365-*`); the
   assistant (`agent*`, `assistant*`). Any result holding a file body (Blob, bytes), a signed or token-bearing link
   (also percent-encoded), a token-shaped string or a field named like a token, secret, password or API key, anywhere
   in it, is also never kept, whatever its key.
5. **Wiped** on sign-out (before the sign-out call returns); on a session that ends (the auth client reports
   signed-out, also when the app opens with no session); when another person signs in; when the person's organisation or
   role changes; during a view-as preview (nothing is written, the copy is deleted, and what was read during it is read
   again afterwards); when the device setting is off, in any open tab; on a new build (the buster is the app version
   plus build time); and after 24 h. A copy that cannot be read, or a write the browser refuses (quota), is deleted
   with no message.
6. **A restored copy is always read fresh once.** Restored queries are marked stale, so each screen re-reads on mount;
   while it does (or waits for the network offline), the shell shows a quiet "Refreshing…" status. A restored result
   whose fresh read fails is dropped rather than left on screen. The copy records whether prices were hidden from the
   person when it was written; if they are hidden at the first price answer and were not then, every restored result is
   dropped and read again. The sign-in bootstrap's answers are seeded after the restore and win.
7. **Shared devices turn it off** in Profile & preferences ("Keep screens on this device", per device like text size;
   default on).
8. **In-memory cache time rises to 24 h** (was 5 min), matching the copy's maximum age, so a screen seen earlier in the
   day is still in the copy when the app reopens.

## Consequences

- A role or organisation change starts a new copy, and access answers are never restored, so gated money stays hidden
  until the fresh answer says otherwise.
- The reopen still waits for the sign-in bootstrap (one request): the copy is keyed by organisation, which it returns.
- A new query that returns a credential or answers an access question must opt out (`meta: { persist: false }`) or be
  added to the list; the value scan is the backstop, not the rule.
- **No editor or form starts from the copy.** A read that seeds a draft once and does not follow a later answer
  carries `meta: { persist: false }`: a meeting (minutes editor), a material request (draft edit form), the person's
  own timesheets (week's hours editor). Keeping them off, rather than holding each draft until its fresh read lands,
  is one line per read and cannot be forgotten by a later editor on the same read; the cost is that those screens
  wait for the network on reopen. A new read that seeds a draft once must carry the marker
  (`src/hooks/draftSeedQueries.persist.test.tsx` lists them). A draft that follows the fresh answer while untouched,
  or a form opened by a click after the screen's fresh read, needs none.
- A read with `refetchOnMount: false` would not re-read a restored copy on its own; such a read must share its key with
  one that does on the same screen.
- Anyone with the unlocked device and its browser profile can read the copy, as they could read the open screen.
  The device setting and sign-out are the controls for shared devices.

## Alternatives rejected

- **localStorage persister:** shares the sign-in session's budget; a full store could break session refresh.
- **Only non-money screens:** the owner ruled all screens.
- **A hand-rolled cache:** the library already does restore, throttle, buster and max age.
