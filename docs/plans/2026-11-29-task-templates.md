# Plan: Task templates (#3194)

Spec: `docs/specs/task-templates.spec.md` (FR/AC-TTPL). Map #2516. Builds on #3192.
**Executor:** one Orca worker, Director-dispatched (security-definer write path + a guard exception), reviewed by
spec, quality and security reviewers. Not money, not SoD: ships in a normal batch, but the DB slices go first.
**Starts only after** the owner signs the spec (OD-TTPL-1..3) **and** #3192 is on `dev`.

## Design in one screen

```
task_templates (org, name, record_type, auto_event, archived_at)
  └ task_template_items (template, parent_item, position, name, description,
  │                      owner_kind, owner_field, owner_job_role, anchor, start_offset_days, duration_days)
  └ task_template_item_dependencies (item, depends_on_item)

set_task_template(p_id, p_payload) / archive_task_template(p_id)      Admin only, definer, whole-template validate-then-write
apply_task_template(p_template, p_record) -> jsonb                    FR-TTPL-020 roles, definer, calls the core
task_template_apply_core(template, record_type, record_id) -> jsonb   no caller check; revoked from clients
  └ inserts task_groups (+ source_template_id, source_template_name, work_order_id | procurement_id | progress_claim_id)
  └ inserts tasks (task_group_id, parent_task_id, work_order_id for WO, assignee, dates)
  └ inserts task_dependencies (mapped item -> task ids)
triggers: work_orders after insert (Draft) / projects after insert -> core for each active template with that auto_event
```

Key choices (spec "Decisions taken by the Director"): copy-not-link; group carries the purchase/claim link; the
definer path is recognised in `guard_task_group_write` by `current_user <> 'authenticated'` (a non-definer trigger run
from inside a definer function sees the function owner; a client cannot become it; precedent `2700`, `0410`).

## Migrations

Take the next free numbers at build time (expected `2860`, `2861`, `2862`); on a collision use
`scripts/renumber-migration.sh <old> <new>`. Each has a `supabase/migrations/rollback/<n>_..._down.sql`.

- `2860_task_templates.sql` — tables, RLS, save and archive functions.
- `2861_task_template_apply.sql` — task-group columns, guard exception, core + apply.
- `2862_task_template_triggers_and_checks.sql` — automatic triggers, standard checks → template, old copy retired.

## Slice 0 — prep (Director, before dispatch)

- [ ] 0.1 Confirm #3192 is merged to `dev`; read its migration. If it added `task_groups.work_order_id`, reuse it in 1.x
      and drop that column from 2861; if it changed `copy_work_order_checks`, 2862 drops **its** body.
- [ ] 0.2 `git worktree add ../s3194-build -b feat/3194-task-templates origin/dev`; copy `.env.local` in.
- [ ] 0.3 `scripts/prior-art.sh "task template"` once more; any new ruling goes into the brief.

## Slice 1 — template tables and the Admin save (2860)

- [ ] 1.1 Red: `supabase/tests/2860_task_templates.test.sql`, ids `28600000-…`, the `2680` test's `as_user`/`err`
      helpers. Cases (AC-TTPL-002, 003): Admin saves a template and reads it back; Project Manager, Engineer, Finance get
      `42501`; another organisation's template is invisible to a select; payloads with a self-dependency, a cycle
      (A→B→A), a subtask of a subtask, a light owner role (`foreman`), 51 tasks, an anchor not of the record type, an
      owner field not of the record type each give `22023 TTPL_TEMPLATE` and write nothing; archived template is
      readable by the Admin only. Run: `scripts/with-db-lock.sh supabase test db supabase/tests/2860_task_templates.test.sql` → red.
- [ ] 1.2 Tables in `2860`:
```sql
create table public.task_templates (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) default '00000000-0000-0000-0000-000000000001',
  name text not null check (char_length(btrim(name)) between 1 and 120),
  record_type text not null check (record_type in ('project','work_order','purchase','claim')),
  auto_event text check (auto_event in ('work_order_captured','project_created')),
  archived_at timestamptz, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  constraint task_templates_event_fits check (auto_event is null
    or (auto_event = 'work_order_captured' and record_type = 'work_order')
    or (auto_event = 'project_created' and record_type = 'project'))
);
create unique index task_templates_active_name on public.task_templates (org_id, lower(btrim(name))) where archived_at is null;
create table public.task_template_items (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) default '00000000-0000-0000-0000-000000000001',
  template_id uuid not null references public.task_templates(id) on delete cascade,
  parent_item_id uuid references public.task_template_items(id) on delete cascade,
  position integer not null, name text not null check (char_length(btrim(name)) between 1 and 200), description text,
  owner_kind text not null default 'none' check (owner_kind in ('none','field','job_role')),
  owner_field text, owner_job_role text,
  anchor text, start_offset_days integer check (start_offset_days between -365 and 365),
  duration_days integer check (duration_days between 0 and 365),
  check ((owner_kind = 'field') = (owner_field is not null) and (owner_kind = 'job_role') = (owner_job_role is not null)),
  check ((anchor is null) = (start_offset_days is null) and (anchor is null) = (duration_days is null))
);
create table public.task_template_item_dependencies (
  item_id uuid not null references public.task_template_items(id) on delete cascade,
  depends_on_item_id uuid not null references public.task_template_items(id) on delete cascade,
  org_id uuid not null references public.organizations(id) default '00000000-0000-0000-0000-000000000001',
  primary key (item_id, depends_on_item_id), check (item_id <> depends_on_item_id)
);
```
      Plus: org-stamp triggers (`0074` pattern), `enable` + `force row level security`, select policies
      `org_id = (select auth_org_id()) and (select is_active_member()) and not (select actor_is_light())` with
      archived rows readable only when `auth_role() = 'Admin'`; `revoke all … from public, anon; grant select … to authenticated`.
      Register the three tables wherever `scripts/check-schema-registrations.sh` demands (record history: templates
      captured; items/dependencies follow the template).
- [ ] 1.3 The allowed fields and anchors, one place, an immutable SQL function used by save and apply:
```sql
create function public.task_template_record_fields(p_record_type text)
  returns table (kind text, key text) language sql immutable set search_path = public, pg_temp as $$
  select * from (values
    ('project','person','project_manager'),('project','person','deputy_project_manager'),
    ('project','date','start'),('project','date','end'),('project','date','contract_date'),('project','date','applied'),
    ('work_order','person','responsible_person'),('work_order','person','project_manager'),
    ('work_order','date','order_date'),('work_order','date','start'),('work_order','date','end'),('work_order','date','applied'),
    ('purchase','person','requester'),('purchase','person','project_manager'),('purchase','date','applied'),
    ('claim','person','creator'),('claim','person','project_manager'),('claim','date','applied')
  ) v(rt, kind, key) where rt = p_record_type
$$;
```
- [ ] 1.4 `set_task_template(p_id uuid, p_payload jsonb) returns uuid` — security definer, `search_path = public, pg_temp`,
      shape of `set_work_order_check_template` (`2680`): `assert_not_light()`, Admin + active member + org; validate the
      whole payload `{name, record_type, auto_event, items:[{key, parent_key, name, description, owner:{kind, field|job_role},
      timing:{anchor, start_offset_days, duration_days}|null, depends_on:[key]}]}` (≤ 50 items, parent only top-level,
      owner field/anchor in `task_template_record_fields`, job role via `built_in_role_base` and not `is_light_role_key`,
      dependency keys exist, cycle check by iterative walk over the key graph) before writing; then upsert the template
      row, `delete` its items (cascade removes dependencies) and insert fresh ones in order. Items are re-created on
      every save: nothing points at them (FR-TTPL-007, tasks are copies). Raise `22023` with
      `'TTPL_TEMPLATE: line N: <rule>'`.
- [ ] 1.5 `archive_task_template(p_id uuid)` — Admin, sets `archived_at`; `restore` is out of scope (save a new one).
- [ ] 1.6 Green: rerun 1.1. Add the mutation note at the top of the test (drop the cycle walk → the cycle case goes
      red; drop the Admin check → the Project Manager case goes red). `npm run migration-registers`.

## Slice 2 — apply (2861)

- [ ] 2.1 Red: `supabase/tests/2861_task_template_apply.test.sql`, ids `28610000-…`. AC-TTPL-005..012: owners by
      field, by role (one holder / two / none), empty field; dates with offsets and durations, empty anchor → no dates;
      subtask parent mapped; dependency mapped between the copies; `work_order_id` on WO tasks; purchase group carries
      `procurement_id`, no task does, and the purchase's own record-linked task can still be created; role matrix
      (Admin, Executive, Project Manager, `planner` succeed; `engineer`, Finance `billing_officer`, a light account, a
      foreign member refused `42501`); planner direct `insert into task_groups` still `42501` (AC-TTPL-008); second
      apply `23505 TTPL_APPLIED` naming the group, OK after archiving it; wrong record type / foreign record / purchase
      without project `22023 TTPL_RECORD`; template edit and archive leave created tasks unchanged; archived template
      refused. Run → red.
- [ ] 2.2 `task_groups` columns:
```sql
alter table public.task_groups
  add column source_template_id uuid references public.task_templates(id),
  add column source_template_name text,
  add column work_order_id uuid references public.work_orders(id),
  add column procurement_id uuid references public.procurements(id),
  add column progress_claim_id uuid references public.progress_claims(id),
  add constraint task_groups_one_record check (num_nonnulls(work_order_id, procurement_id, progress_claim_id) <= 1);
create unique index task_groups_template_record_uniq on public.task_groups
  (source_template_id, coalesce(work_order_id, procurement_id, progress_claim_id, project_id))
  where source_template_id is not null and archived_at is null;
```
      Register the five columns in `record_history_config` for `task_groups` if tracked. Skip `work_order_id` if #3192 added it.
- [ ] 2.3 `guard_task_group_write` (restate from `1395`, every line kept) gains one term: `and current_user = 'authenticated'`
      in the refusal condition, comment `-- 2861: the apply path (definer) passes; a client write never does`, mutation
      tag `-- mut:ttpl_definer_path`.
- [ ] 2.4 `task_template_apply_core(p_template uuid, p_record uuid, p_today date) returns jsonb` — definer; revoke
      from `public, anon, authenticated`. Steps: load the template (active, same org as the record); resolve the record
      by `record_type` into `(org_id, project_id, label, person map jsonb, date map jsonb)` with one `case`; refuse a
      null project; refuse when the unique index would (check first, so the message names the group); insert the
      group; loop items in position order (parents first): resolve owner (`field` → map value if an active,
      non-light member; `job_role` → the `2680` single-holder subquery), dates (`anchor` value + offset, + duration;
      null anchor value → null dates), insert the task with `task_group_id`, `parent_task_id` (from a key→task-id
      jsonb built as you go), `work_order_id` when `record_type = 'work_order'`, `status 'To Do'`; then insert the
      dependencies through the same map. Return `{group_id, group_name, tasks, needs_owner, no_dates}`.
- [ ] 2.5 `apply_task_template(p_template uuid, p_record uuid) returns jsonb` — definer: `assert_not_light()`,
      `assert_is_active_member()`, `auth_role() in ('Admin','Executive','Project Manager') or actor_holds_job_role('planner')`
      (tag `-- mut:ttpl_apply_roles`), then `return task_template_apply_core(p_template, p_record, native_org_today(auth_org_id()))`.
      Grant execute to `authenticated, service_role`.
- [ ] 2.6 Green: rerun 2.1; also rerun `supabase/tests/1395_task_group_milestone_rollup.test.sql` and
      `1460_task_groups_member_gate_and_notice_roles.test.sql` (the guard changed) under one lock hold:
      `scripts/with-db-lock.sh bash -c 'supabase db reset && supabase test db supabase/tests/2861_task_template_apply.test.sql supabase/tests/1395_task_group_milestone_rollup.test.sql supabase/tests/1460_task_groups_member_gate_and_notice_roles.test.sql'`.

## Slice 3 — automatic triggers and the standard checks (2862)

- [ ] 3.1 Red: `supabase/tests/2862_task_template_triggers.test.sql`, ids `28620000-…`. AC-TTPL-013..015: an Engineer
      captures a Draft in an org with a `work_order_captured` template → group + tasks; an org with none → nothing; a
      project insert applies a `project_created` template; a template that fails (make its owner field resolution raise
      via a deliberately broken row inserted as postgres) does not stop the insert; migration: seed org A with three
      checklist lines (one archived), org B none, run the data step (wrap it in a function `task_template_migrate_checks()`
      so the test can call it), assert A has one "Checks" template with two items matching role and days and B none;
      a Draft captured afterwards gets the same names, owners and due dates as the `2680` test expects, plus start = capture day.
- [ ] 3.2 Trigger function `apply_auto_task_templates()` (definer, revoked from clients): for each active template of
      `new.org_id` with the matching `auto_event`, `begin perform task_template_apply_core(t.id, new.id, native_org_today(new.org_id));
      exception when others then raise warning 'task template % not applied: %', t.id, sqlerrm; end;`.
      `create trigger work_orders_zz_apply_task_templates after insert on public.work_orders for each row when (new.status = 'Draft')`
      and `create trigger projects_zz_apply_task_templates after insert on public.projects for each row`.
- [ ] 3.3 `task_template_migrate_checks()`: one insert per org with active `work_order_checklist_items` → template
      `('Checks','work_order','work_order_captured')`, items by `position`: `owner_kind = case when owner_job_role is null then 'none' else 'job_role' end`,
      timing `('applied', 0, target_days)` when `target_days` is set. Call it once at the end of `2862`.
- [ ] 3.4 Retire the old path: `drop trigger work_orders_zz_copy_checks`, `drop function copy_work_order_checks()`,
      `drop function set_work_order_check_template(jsonb)`; `revoke insert, update on work_order_checklist_items from authenticated`
      (rows stay for candidate history). Rollback file restores the trigger, both functions from `2680` and deletes
      templates named "Checks" created by the migration.
- [ ] 3.5 `supabase/tests/2680_wo_capture_checks.test.sql`: the copy cases move to 2862's test (same expectations, now
      through the template); keep the cancel-reason cases. State it in the test header: behaviour kept, path changed.
- [ ] 3.6 Green: one lock hold, reset + the three new tests + `2680` + `scripts/check-schema-registrations.sh`.
      Then the whole pgTAP job on a clean database before the push (memory rule for DB branches).

## Slice 4 — policy, data layer, repository (FE)

- [ ] 4.1 Red: `pmo-portal/src/auth/policy.taskTemplate.test.ts` — AC-TTPL-019: `manage` Admin only; `apply` Admin,
      Executive, Project Manager, or `holds(ctx,'planner')`; never light. Run `npx vitest run src/auth/policy.taskTemplate.test.ts`.
- [ ] 4.2 `pmo-portal/src/auth/policy.ts`: add `'taskTemplate'` to the entity union; matrix entry
      `taskTemplate: { manage: allow(ADMIN), apply: (role, ctx) => !isLight(ctx) && (has(DELIVERY, role) || holds(ctx, 'planner')) }`
      (light check from `src/auth/lightAccount.ts`). Remove `workOrderCheckTemplate` (its page goes in 5.4).
- [ ] 4.3 `pmo-portal/src/lib/db/taskTemplates.ts`: `listTaskTemplates()`, `getTaskTemplate(id)` (template + items +
      dependencies, one select with embeds), `saveTaskTemplate(id|null, payload)` → `rpc('set_task_template')`,
      `archiveTaskTemplate(id)`, `applyTaskTemplate(templateId, recordId)` → `rpc('apply_task_template')`. Map
      `TTPL_*` messages through `classifyMutationError`. Test `taskTemplates.test.ts` with the mocked client (shape
      of `workOrderCheckTemplate.test.ts`).
- [ ] 4.4 `pmo-portal/src/lib/repositories/taskTemplates.ts` + contract in `repositories/contracts/`, register in
      `repositories/index.ts` and `types.ts`; hooks `pmo-portal/src/hooks/useTaskTemplates.ts` (`useTaskTemplates`,
      `useTaskTemplate`, `useSaveTaskTemplate`, `useApplyTaskTemplate` invalidating the project's task + task-group queries).
- [ ] 4.5 Delete `src/lib/db/workOrderCheckTemplate.ts`, its repository, contract, hook and tests. Regenerate
      `src/lib/supabase/database.types.ts` from the local database.

## Slice 5 — Administration: Task templates (screen, `restructure` skill)

- [ ] 5.1 Red: `pmo-portal/pages/admin/TaskTemplates.test.tsx` — AC-TTPL-020: nesting a subtask under a subtask is
      not offered; a dependency that would close a cycle is blocked with the line named; owner field and anchor lists
      follow the chosen record type; save sends the payload of 1.4.
- [ ] 5.2 `pmo-portal/pages/admin/TaskTemplates.tsx`: list (name, about, trigger, tasks, archived filter, count) and
      an editor in `EntityFormModal` (name, about, trigger offered only for work order and project, task rows with
      indent for subtasks, owner `SelectField` [unassigned | record person fields | job roles from `builtInRoles.ts`
      minus light], timing [anchor, starts N days after, takes N days], depends-on `Combobox` of the template's other rows).
      Bahasa strings in the locale files.
- [ ] 5.3 `pmo-portal/pages/Administration.tsx`: replace the `WorkOrderCheckTemplate` section (line ~509) with a link
      to Task templates; route in `pmo-portal/App.tsx`, Admin-gated by `can('manage','taskTemplate')`.
- [ ] 5.4 Delete `pages/admin/WorkOrderCheckTemplate.tsx` and its test (leave less than found).
- [ ] 5.5 Director rendered review at actual size (`scripts/ux-proof.sh` on the route); one fix round.

## Slice 6 — Tasks tab: split Create + Create from template

- [ ] 6.1 Red: `pmo-portal/pages/project-detail/tabs/TasksToolbar.test.tsx` — AC-TTPL-017: main part opens the task
      form; chevron shows Create task only without apply right, both with it; nothing without create. Delete the old
      "New task" button assertions they replace.
- [ ] 6.2 `TasksToolbar.tsx` (the `canCreate && <Button …newTask…>` at ~line 175): one split control, a `Button`
      plus a chevron `Menu.Trigger` using the file's `menuPopupClass`/`menuItemClass`; new prop `onCreateFromTemplate?`
      passed only when `can('apply','taskTemplate', ctx)`. Labels `projectDetail.tasks.create`, `…createTask`,
      `…createFromTemplate`.
- [ ] 6.3 Red: `pmo-portal/pages/project-detail/tabs/CreateFromTemplateDialog.test.tsx` — AC-TTPL-018.
- [ ] 6.4 `CreateFromTemplateDialog.tsx`: template `SelectField` (active templates); record `Combobox` of this project's
      work orders / purchases / claims when the template is not about a project; preview computed in the browser from
      the template and the chosen record (owner name or "needs an owner", dates or "no date"; display only, the
      server decides); Create → `useApplyTaskTemplate`; toast with group name and the counts; close and scroll to the group.
      Wire in `TasksTab.tsx`.
- [ ] 6.5 `node scripts/affected-e2e.mjs --run` for the Tasks tab; `scripts/ux-proof.sh` on the project Tasks route.

## Slice 7 — role-job journeys (e2e, one per role job)

- [ ] 7.1 `pmo-portal/e2e/JOB-TT1-admin-defines-task-template.spec.ts` (AC-TTPL-001): sign in as an Admin; Administration ▸
      Task templates ▸ new; three tasks, a subtask, a dependency, owners (responsible person; planner role), timing
      from start; save; reopen and see it the same.
- [ ] 7.2 `pmo-portal/e2e/JOB-TT2-planner-creates-tasks-from-template.spec.ts` (AC-TTPL-004): setup as an Admin
      would (the template from 7.1's shape, created in the test through the save RPC, and a work order with a
      responsible person); sign in as a user whose job role is **planner** (Engineer access level, not a manager);
      project ▸ Tasks ▸ Create ▸ Create from template; pick it and the work order; see the group, the subtask under its
      parent, the dependency, owner names and dates on screen.
- [ ] 7.3 Rework `pmo-portal/e2e/JOB-PC12-capture-work-order-with-checks.spec.ts` (AC-TTPL-016): its checks setup
      becomes a "Checks" template triggered on capture; the engineer captures, sees "<WO>: Checks" on the Tasks tab;
      the quality inspector finds their check in My tasks. Goal oracles unchanged.
- [ ] 7.4 Tag each with `@e2e-isolation` per `docs/e2e-parallel-conventions.md`; run `scripts/e2e-local.sh JOB-TT`
      and `scripts/e2e-local.sh JOB-PC12`.

## Slice 8 — docs and domain

- [ ] 8.1 `docs/glossary.md`: add **Task template**, **Owner rule**, **Anchor**, **Apply (a template)**; rewrite
      **Standard checks for a new work order** (line ~705) as "now one task template, triggered on capture".
- [ ] 8.2 `docs/decisions.md`: OD-TTPL-1..3 as the owner rules them; the Director decisions of the spec.
- [ ] 8.3 User guide page for Task templates and Create from template, in the docs site's guide section.
- [ ] 8.4 Comment on #2484 with OD-TTPL-3's outcome; update #3194 and roadmap #1571.

## Local final gate (per CLAUDE.md, before the branch goes to the batch)

`npm run check:guards` · `npm run typecheck` · `npx eslint --max-warnings=0 <touched>` · the touched test files ·
touched pgTAP under one lock hold after reset · `npm run migration-registers` · `scripts/check-schema-registrations.sh` ·
the whole pgTAP job on a clean database merged with `dev` · `node scripts/affected-e2e.mjs --run` · `scripts/ux-proof.sh`
on Administration ▸ Task templates and the project Tasks tab.

## Traceability

| AC | Owning test | Layer |
|---|---|---|
| AC-TTPL-001 | `e2e/JOB-TT1-admin-defines-task-template.spec.ts` | e2e (role job: Admin) |
| AC-TTPL-002 | `supabase/tests/2860_task_templates.test.sql` | pgTAP |
| AC-TTPL-003 | `supabase/tests/2860_task_templates.test.sql` | pgTAP |
| AC-TTPL-004 | `e2e/JOB-TT2-planner-creates-tasks-from-template.spec.ts` | e2e (role job: planner) |
| AC-TTPL-005 | `supabase/tests/2861_task_template_apply.test.sql` | pgTAP |
| AC-TTPL-006 | `supabase/tests/2861_task_template_apply.test.sql` | pgTAP |
| AC-TTPL-007 | `supabase/tests/2861_task_template_apply.test.sql` | pgTAP |
| AC-TTPL-008 | `supabase/tests/2861_task_template_apply.test.sql` (mutation `ttpl_definer_path`) | pgTAP |
| AC-TTPL-009 | `supabase/tests/2861_task_template_apply.test.sql` | pgTAP |
| AC-TTPL-010 | `supabase/tests/2861_task_template_apply.test.sql` | pgTAP |
| AC-TTPL-011 | `supabase/tests/2861_task_template_apply.test.sql` | pgTAP |
| AC-TTPL-012 | `supabase/tests/2861_task_template_apply.test.sql` | pgTAP |
| AC-TTPL-013 | `supabase/tests/2862_task_template_triggers.test.sql` | pgTAP |
| AC-TTPL-014 | `supabase/tests/2862_task_template_triggers.test.sql` | pgTAP |
| AC-TTPL-015 | `supabase/tests/2862_task_template_triggers.test.sql` | pgTAP |
| AC-TTPL-016 | `e2e/JOB-PC12-capture-work-order-with-checks.spec.ts` (reworked) | e2e (role job: engineer) |
| AC-TTPL-017 | `pages/project-detail/tabs/TasksToolbar.test.tsx` | unit (RTL) |
| AC-TTPL-018 | `pages/project-detail/tabs/CreateFromTemplateDialog.test.tsx` | unit (RTL) |
| AC-TTPL-019 | `src/auth/policy.taskTemplate.test.ts` | unit |
| AC-TTPL-020 | `pages/admin/TaskTemplates.test.tsx` | unit (RTL) |

## Risks

- **#3192 lands a different shape** (group column, trigger name): slice 0 absorbs it; 2861/2862 restate from its body.
- **Guard exception widens a check.** Only `current_user = 'authenticated'` is added; AC-TTPL-008 and its mutation tag
  prove a direct planner write is still refused. Security-auditor reads 2861 in full.
- **A broken automatic template blocks capture.** FR-TTPL-031: the core runs inside a sub-block that turns any error
  into a warning; AC-TTPL-014 proves the insert succeeds.
- **Preview drifts from the server.** The preview is labelled as a preview; the toast reports the server's counts.
