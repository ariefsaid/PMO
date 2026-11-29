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
2. **One copy per person and organisation, one person per device.** Database `pmo-screens`, store `v1`, key
   `<user id>:<organisation id>`. Starting a copy deletes every other key first. Writes go only to the key of the person
   signed in now; a write queued for anyone else is dropped.
3. **Only what the server already returned to that person.** The copy is the dehydrated query cache: successful query
   results the person's own session read under RLS. Never mutations, never the session or its tokens (those are not in
   the query cache), never a failed or pending read.
4. **Never kept** (`NEVER_KEPT_ROOTS` / `NEVER_KEPT_PREFIXES` in `src/lib/queryPersistence.ts`, and any query with
   `meta: { persist: false }`): access answers (`may-see-prices`, `org-hide-prices-enabled`, `may-order-purchases`,
   `org-lifecycle-state`), so a copy never decides what a person may see; operator answers (`operator`), which cross
   organisations; credentials (`field-login-link`, `stock-handover-photo`); connection settings (`integrations`,
   `m365-*`); the assistant (`agent*`, `assistant*`). Any result holding a file body (Blob, bytes) or a signed or
   token-bearing link anywhere in it is also never kept, whatever its key.
5. **Wiped** on sign-out; on a session that ends (the auth client reports signed-out, also when the app opens with no
   session); when another person signs in; when the person moves organisation; during a view-as preview (nothing is
   written and the copy is deleted); when the device setting is off; on a new build (the buster is the app version
   plus build time); and after 24 h. A copy that cannot be read, or a write the browser refuses (quota), is deleted
   with no message.
6. **A restored copy is always read fresh once.** Restored queries are marked stale, so each screen re-reads on mount;
   while it does, the shell shows a quiet "Refreshing…" status. The sign-in bootstrap's answers are seeded after the
   restore and win.
7. **Shared devices turn it off** in Profile & preferences ("Keep screens on this device", per device like text size;
   default on).
8. **In-memory cache time rises to 24 h** (was 5 min), matching the copy's maximum age, so a screen seen earlier in the
   day is still in the copy when the app reopens.

## Consequences

- A person who had a right removed sees the old screen for the moment of the refresh read, only on data the server had
  already shown them. Access answers are never restored, so gated money stays hidden until the fresh answer says
  otherwise.
- The reopen still waits for the sign-in bootstrap (one request): the copy is keyed by organisation, which it returns.
- A new query that returns a credential must opt out (`meta: { persist: false }`) or be added to the list; the
  signed-link scan is the backstop, not the rule.
- Anyone with the unlocked device and its browser profile can read the copy, as they could read the open screen.
  The device setting and sign-out are the controls for shared devices.

## Alternatives rejected

- **localStorage persister:** shares the sign-in session's budget; a full store could break session refresh.
- **Only non-money screens:** the owner ruled all screens.
- **A hand-rolled cache:** the library already does restore, throttle, buster and max age.
