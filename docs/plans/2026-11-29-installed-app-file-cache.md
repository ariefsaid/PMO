# Plan: installed app file cache (#3027)

Files: `pmo-portal/public/sw.js` (worker) · `src/lib/build/appFileCache.ts` (build step, wired in `vite.config.ts`) · `src/lib/pwa.ts` (register, update path, purge) · `src/lib/unsavedWork.ts` + `useEntityForm.ts` (edit mark) · `src/components/AppUpdateNotice.tsx` + `public/locales/{en,id}/appUpdate.json` · `index.tsx` (register, navigation check, lazy notice root) · `AuthProvider.tsx` (purge on SIGNED_OUT) · `public/_headers` (`/version.json` no-store) · `scripts/perf/app-file-cache.mjs`, `scripts/perf/serve-dist.mjs`.

Tests: see the AC table in `docs/specs/installed-app-file-cache.spec.md`.

## Measured (production build, CPU 4x, Fast 4G, signed-in, 390 px, 5 runs, medians in ms; frame / settled)
Served by `scripts/perf/serve-dist.mjs` (applies `public/_headers`). Before = `origin/dev` a27e709e4; after = this branch.

| route · open | before | after |
|---|---|---|
| home · first | 5131 / 10893 | 5200 / 11347 |
| home · second (HTTP cache kept) | 1721 / 4677 | 1920 / 5099 |
| home · second, HTTP cache evicted | 4866 / 10278 | 1830 / 5184 |
| home · no signal | no page | 8558 (existing "Unable to load your profile" state) |
| projects · first | 5059 / 9188 | 5325 / 9332 |
| projects · second (HTTP cache kept) | 1639 / 3639 | 2066 / 4510 |
| projects · second, HTTP cache evicted | 4686 / 8758 | 1799 / 4474 |
| projects · no signal | no page | 8868 (same state) |

Shell strategy probe on projects (not shipped; one-off edit of the built worker): shell not handled by the worker 1772 / 3798 (evicted 1616 / 3516); shell kept-first with background refresh 1450 / 3062 (evicted 1190 / 3220).
