# Installed app keeps its own files (#3027)

Scope: build files only — never business data, API answers or auth responses. Offline capture stays a later quarter.

## Requirements (EARS)
- FR-PWA-1 The build shall write, from its own output, the list of files the worker keeps at install: every file the page shell loads to start, and the `common` language file of each language. There is no hand-kept list.
- FR-PWA-2 When a content-hashed build file (`/assets/<name>-<hash>`, `/catalogues/<hash>/…`) is opened for the first time, the worker shall keep it for later opens.
- FR-PWA-3 The worker shall not handle or store any request to another origin (the data API, edge functions), any non-GET request, or any same-origin file that is not a content-hashed build file or the page shell.
- FR-PWA-4 The page shell shall be served from the kept copy at once and refreshed from the network in the background (kept-first, Director ruling 2026-11-29); only on the very first open, with nothing kept, does the network answer serve it. A new release is announced by the update notice, so it appears one open later by design.
- FR-PWA-5 When a new release is deployed, an open app shall learn of it on navigation and on returning to the tab, tell the person with one small notice, and switch on their tap or on the next open.
- FR-PWA-6 While any form holds unsaved edits, the app shall not switch releases; a tap on Update then asks the person to save first.
- FR-PWA-7 When a client is older than 7 days, or older than the `minBuiltAt` in `/version.json`, and a newer release is waiting, it shall switch on at the next open without a tap; the notice then says the update is required.
- FR-PWA-8 When a person signs out, nothing but build files shall remain in the device's caches.

## Acceptance criteria (owner layer)
| AC | Given / When / Then | Layer |
|---|---|---|
| AC-PWA-001/002 | Given a build, When the plugin runs, Then the list follows index.html and the worker/`version.json` are stamped | unit `src/lib/build/appFileCache.test.ts` |
| AC-PWA-004/008/009/010/011/012/013 | install keeps the list; hashed file kept at first use; shell network-first with kept fallback; SKIP_WAITING only on message; old caches removed; dev worker keeps nothing; build and worker agree on "hashed" | unit `test/serviceWorker.test.ts` |
| AC-PWA-007 | Given the data API origin, When any request is made, Then the worker never handles or stores it (mutation-checked) | unit `test/serviceWorker.test.ts` |
| AC-PWA-014/015/016/017 | notice, tap, unsaved-edit wait, old-version fixture, spaced checks | unit `src/lib/pwa.test.ts`, `src/components/AppUpdateNotice.test.tsx`, `useEntityForm.test.tsx` |
| AC-PWA-018 | sign-out leaves only build files | unit `src/lib/pwa.test.ts` + journey |
| AC-PWA-019 | notice text in English and Bahasa Indonesia | unit `AppUpdateNotice.test.tsx` |
| AC-PWA-020 | second open serves scripts from the device and the API from the network; only build files stored; sign-out leaves only build files | e2e `e2e/AC-PWA-020-installed-app-files.spec.ts` (needs `E2E_SERVER=build`) |

## Too-old app against a newer contract
Signal: `/version.json` (`no-store`, written by each build) carries `minBuiltAt`. A release that contracts a database or function contract sets `MIN_CLIENT_BUILT_AT` (ISO time) at build; every client built earlier is `required`: it switches on the waiting release at the next open, and while it cannot (no signal), it shows the same notice worded as required. Nothing else changes on screen. Expand-then-contract (existing) keeps the window between releases safe; this signal only closes it for clients that never return.

## Rulings (Director, 2026-11-29)
- Another open tab is not reloaded when a different tab applies the update, so it never loses edits; if it then asks for an old chunk that is gone, the existing chunk-reload guard recovers it.
- `MIN_CLIENT_BUILT_AT` is set by the release engineer at build for any release whose migration contracts (removes or changes) a function, column or policy that an older client calls (step 0c of the promote checklist, `docs/environments.md`). The 7-day age limit stands.
