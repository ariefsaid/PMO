# Spec — Screens reopen from the device copy (#3021)

Owner ruling (30 Nov 2026, #3021): keep the last loaded data on the device on all screens, so a screen reopens at once
and refreshes in the background. Decision record: [ADR-0129](../adr/0129-device-copy-of-screens.md). Map: #3014.

**Job story.** When I reopen the app on a weak signal, I want the screen I use to appear at once with what I last saw,
and to see that it is updating, so I can start work without waiting for every read.

## What is stored, where, keyed how, wiped when

| | |
|---|---|
| **What** | The dehydrated query cache: successful query results the signed-in person's own session received from the server under RLS. Nothing they were not shown. No mutations, no session or tokens, no failed or pending reads, nothing on the never-kept list (FR-PQC-004). |
| **Where** | The browser's IndexedDB on this device: database `pmo-screens`, object store `v1`. |
| **Key** | `<user id>:<organisation id>`. At most one key on a device. |
| **Wiped** | Sign-out; session end; another person signs in; organisation change; view-as preview; device setting off; new build; older than 24 h; unreadable; refused by the browser. |

## Requirements (EARS)

- **FR-PQC-001** When a signed-in person's profile has loaded, the app shall restore that person's copy for their
  organisation into the query cache before any screen mounts, and keep the copy up to date at most once every 2 s.
- **FR-PQC-002** The app shall key the copy by user id and organisation id, delete every other key when a copy starts,
  and write only to the key of the person signed in now.
- **FR-PQC-003** When the person signs out, the session ends, another person signs in, the person's organisation
  changes, or the app opens with no session, the app shall delete every copy on the device before clearing the cache.
- **FR-PQC-004** The app shall never write: a query whose key root is `may-see-prices`, `org-hide-prices-enabled`,
  `may-order-purchases`, `org-lifecycle-state`, `operator`, `field-login-link`, `stock-handover-photo` or
  `integrations`, or starts with `m365-`, `agent` or `assistant`; a query with `meta: { persist: false }`; a result
  holding a file body or a signed or token-bearing link anywhere in it; any mutation.
- **FR-PQC-005** While a view-as preview is active, the app shall write nothing and delete the stored copy.
- **FR-PQC-006** When the build differs from the one that wrote the copy, or the copy is older than 24 h, the app shall
  discard it.
- **FR-PQC-007** If the copy cannot be read or the browser refuses a write, then the app shall delete the copy without a
  message and run from the network.
- **FR-PQC-008** When a copy has been restored, the app shall mark every restored query stale, so each screen reads it
  fresh once on mount.
- **FR-PQC-009** While a screen shows restored data and its fresh read is in flight, the shell shall show a quiet
  "Refreshing…" status (`role="status"`), in the full shell's top bar and the light shell's header.
- **FR-PQC-010** Where the device setting "Keep screens on this device" is off, the app shall keep no copy and delete
  any copy at once when it is turned off. The setting is per device, default on, in Profile & preferences, saved with
  the page's Save.

## Acceptance criteria

- **AC-PQC-001** Given a person has opened the Projects list, When the app reloads and no data read has answered yet,
  Then the list paints from the device copy with the "Refreshing…" status, And when the read answers the status goes.
- **AC-PQC-002** Given that person signs out, When another person signs in and opens the same screen before any read
  answers, Then none of the first person's data is on screen, And the device holds no key for the first person.
- **AC-PQC-003** Given a stored copy, When another person or organisation starts, Then that copy is deleted and nothing
  of it is restored; the same person and organisation get it back, marked stale.
- **AC-PQC-004** Given a stored copy, When sign-out (stop) runs, Then every key is deleted, And a write already queued
  for the old person never lands.
- **AC-PQC-005** Given a copy from another build or older than 24 h, When the app starts, Then it is discarded.
- **AC-PQC-006** Given each never-kept root, prefix, the opt-out marker, a file body or a signed link, When the cache is
  written, Then none of them is in the copy, And no mutation is.
- **AC-PQC-007** Given unreadable stored data or a refused write, When the app starts or writes, Then the copy is
  deleted silently and the app keeps working.
- **AC-PQC-008** Given the device setting turned off, Then the copy is deleted and nothing is written; turned on, the
  copy resumes for the signed-in person. Given a view-as preview, Then nothing is written and the copy is deleted.
- **AC-PQC-009** Given auth events, Then a reload restores without wiping; sign-out, another person, an organisation
  move and a start with no session wipe.

## Traceability

| AC | Owning test |
|---|---|
| AC-PQC-001, AC-PQC-002 | `pmo-portal/e2e/AC-PQC-001-device-copy.spec.ts` |
| AC-PQC-003 to AC-PQC-008 | `pmo-portal/src/lib/queryPersistence.test.ts` |
| AC-PQC-009 | `pmo-portal/src/auth/AuthProvider.persistence.test.tsx` |

## Out of scope

Offline entry and sync; painting before the sign-in bootstrap answers (the copy is keyed by the organisation it
returns); encrypting the copy at rest (the browser profile is the boundary, as it is for the open screen).
