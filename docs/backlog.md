# Open debts and follow-ups

This file lists open debts and follow-ups that are still true in the code and that no GitHub issue holds.
The current plan, roadmap and active work live in the pinned GitHub issue #1571 ("Roadmap: vision, the maps, and what's next").
Past status blocks, release notes and finished work stay in git history (`git show 949fc8d718:docs/backlog.md`).

## Open debts and follow-ups

- **Handled-and-returned errors in edge functions and free-text `console.error` calls.** The `serveWithErrorReporting` wrapper only catches thrown errors (see [ADR-0066](adr/0066-edge-error-reporting-choke-point.md)). `supabase/functions/clickup-sweep/index.ts` and `supabase/functions/erpnext-sweep/index.ts` still return `MISCONFIGURED` or `OWNERSHIP_READ_FAILED` without calling `reportEdgeError`. Only `adapter-dispatch/budgetDispatch.ts` and `agent-chat/index.ts` call `reportEdgeError` outside `_shared/`. Edge functions still contain 146 `console.error(` calls instead of coded errors.
- **`.select('*')` queries remain in app and edge code.** `pmo-portal/src/` still has 68 `.select('*')` calls. `supabase/functions/` has 3 non-test `.select('*')` calls in `erpnext-sweep/fiscalYear.ts` and `external-set-company/connect.ts`.
- **Stuck `running` rows in `agent_runs` and swallowed status-write errors.** `setRunStatus` in `supabase/functions/agent-chat/persistence.ts` logs and swallows write errors. No reaper exists for runs left in `running` after a crash or disconnect.
- **No frontend surface for Executive profile-editing widening.** Migration `0179_profiles_hierarchy_write.sql` allows Executives to edit lower-ranked profiles in the database. `pmo-portal/src/auth/policy.ts` still sets `user.edit` to `Admin` only.
- **No fiscal-year or effective-date history on `budget_category_account_map`.** `supabase/migrations/0137_budget_push_seam.sql` keys the table on `(org_id, category)` and `(org_id, erp_account)`. `supabase/migrations/0246_budget_account_map_multi.sql` adds `is_push_target` without adding a fiscal-year or effective-date column. Editing the map therefore changes how prior years' actuals group by category.
- **`org_usage_summary()` has no `is_operator()` gate.** `supabase/migrations/0086_usage_summary_cache_cols.sql` filters only by `org_id = public.auth_org_id()` and `public.is_active_member()`. `supabase/migrations/0210_service_only_definers_execute_grants.sql` revokes execute from `public` and `anon`, so `authenticated` callers can still invoke it.
- **Legacy `procurement_quotations.file_url` column remains.** `supabase/migrations/0028_procurement_files.sql` left `file_url` in place from `0001_init_schema.sql`. `pmo-portal/src/lib/supabase/database.types.ts` still includes the column.
- **Duplicate procurement transition map.** `LEGAL_TRANSITIONS` in `pmo-portal/src/lib/db/procurementLifecycle.ts` mirrors the transition map inside `transition_procurement()` in SQL. No automated test asserts that the two maps stay equal.
- **Duplicate dashboard status-set literals in SQL.** Migrations such as `supabase/migrations/0009_dashboard_margin.sql` repeat the on-hand status list (`Won, Pending KoM`, `Ongoing Project`, `On Hold`, `Close Out`). Extracting a shared helper avoids drift if the status list changes.
- **Browser-side signed URL creation.** `pmo-portal/src/lib/attachments.ts` calls `createSignedUrl` from the client with fixed expiries in `pmo-portal/src/lib/fileConstants.ts` (`SIGNED_URL_EXPIRY_SECONDS = 3600`, `OFFICE_PREVIEW_URL_SECONDS = 300`). Moving signing to a server endpoint would enforce a server-side maximum lifetime.
- **Missing direct tests for two local infra scripts.** `scripts/parallel-infra.test.mjs` does not test `scripts/with-erpnext-lock.sh` or `scripts/supabase-start-lean.sh`.

## OPEN feature tracks

This heading stays because code comments in `pmo-portal/src/lib/features.ts` reference it. `FEATURES.incidents` is still `false` as a UI-hide-first flag. The full roadmap and open feature tracks live in GitHub issue #1571.

## Run locally

Setup commands, database commands and stack hygiene live in `CLAUDE.md`, `docs/environments.md` and `docs/runbooks/test-runs.md`.

- A new worktree does not contain the gitignored `pmo-portal/.env.local`. Copy it from the main checkout and use a free port to avoid authentication failures.
