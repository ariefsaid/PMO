# Plan: installed app file cache (#3027)

Files: `pmo-portal/public/sw.js` (worker) · `src/lib/build/appFileCache.ts` (build step, wired in `vite.config.ts`) · `src/lib/pwa.ts` (register, update path, purge) · `src/lib/unsavedWork.ts` + `useEntityForm.ts` (edit mark) · `src/components/AppUpdateNotice.tsx` + `public/locales/{en,id}/appUpdate.json` · `index.tsx` (register, navigation check, lazy notice root) · `AuthProvider.tsx` (purge on SIGNED_OUT) · `public/_headers` (`/version.json` no-store) · `scripts/perf/app-file-cache.mjs`, `scripts/perf/serve-dist.mjs`.

Tests: see the AC table in `docs/specs/installed-app-file-cache.spec.md`.

