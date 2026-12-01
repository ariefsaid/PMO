# Spec: Task templates (#3194)

**Status:** proposed, waiting on owner sign-off (questions below). IDs `FR-TTPL-###`, `NFR-TTPL-###`, `AC-TTPL-###`, `OD-TTPL-#`.
Plan: `docs/plans/2026-11-29-task-templates.md`. Map #2516. Builds on #3192 (standard checks land as one task group per
work order) and absorbs it: the standard checks list becomes one template. Related: #2484 (project templates), #1573
(phase templates), #2680 (billing steps per claim), #2717 (automations, Q1 2027).

**Executor:** Orca worker, Director-dispatched, three reviewers plus the security-auditor: it adds a security-definer
write path that creates other people's tasks and widens one task-group guard.

## Owner questions (decisions only the owner can make)

1. **OD-TTPL-1: billing.** Billing steps already live on the claim and gate the invoice (OD-SCOPE-6, "no task copies").
   Should billing steps become task templates, or stay as they are?
   **Recommended:** keep billing steps as they are. A task template can also be applied to a claim, for work that does
   not gate the invoice (chasing a signature, sending a copy to the site). Merging them would make a task's Done mark
   decide whether an invoice may be raised: a money-path change for no new capability.
2. **OD-TTPL-2: automatic triggers in this release.** Which events apply a template on their own?
   **Recommended:** two: **a work order is captured** (today's standard checks) and **a project is created**. Purchases
   and claims get templates on demand only. Other events (a purchase submitted, a claim approved, a status reached)
   wait for automations (#2717, Q1 2027), which are the general "when this happens, do that" mechanism. Building a
   second event list here would mean two of them.
3. **OD-TTPL-3: project templates (#2484).** Does a project task template applied automatically on project creation
   cover the "task list already in place" part of #2484?
   **Recommended:** yes. #2484 then shrinks to phases, budget categories and the document register, and decides with
   #1573.

## Owner rulings applied (2026-11-29, on #3194)

- A template is any reusable group of tasks (delivery, billing, procurement…), applied to the record it is about.
  Work order capture is one trigger; the standard checks list is one template.
- Only an Admin creates and edits templates for now. Named roles apply them (FR-TTPL-020).
- Tasks tab entry point: one split **Create** button; its chevron opens **Create task** and **Create from template**.

## Job story

When I start a piece of work we have done before (a work order, a project, a purchase, a billing claim), I want to
create its usual group of tasks in one step, with subtasks, the order between them, who does each and when, so I do
not rebuild the same tasks by hand each time.

## What breaks today

The only reusable task list is the work order standard checks: a flat list of lines, each a job role and a number of
days. A planner who sets up the same group of work for every work order (mobilisation, then coating, then inspection,
with subtasks, "B starts after A") rebuilds tasks, subtasks and dependencies by hand each time, and nothing reusable
exists at all for a project, a purchase or a claim.

## Context and boundary (checked on `origin/dev` 4c8bab040)

- Tasks: `tasks.parent_task_id` (subtasks, same project, `0140`), `task_dependencies` (finish-to-start pairs, `0001`),
  `task_groups` (per project, Admin/Project Manager write, `1395`; `guard_task_group_write` refuses a non-manager
  putting a task in a group). A task group needs a project.
- Links a task already carries: `work_order_id` (`0193`, no uniqueness), `procurement_id` / `expense_claim_id` /
  `material_request_id` (`1152`, **one open task per record**, auto-closed when the record ends). A group of several
  tasks therefore cannot put `procurement_id` on each task: the link to a purchase or a claim sits on the **group**.
- Standard checks: `work_order_checklist_items` (`1405`, rows also referenced by retired candidate records, which stay
  readable), edited through `set_work_order_check_template` (Admin, `2680`), copied by `copy_work_order_checks` on a
  Draft work order insert. #3192 puts the copies in one group per work order.
- Job roles: `profiles.built_in_role`, keys in `pmo-portal/src/auth/builtInRoles.ts`; light roles are not assignable
  owners (`is_light_role_key`), as in `2680`.
- `planner` (Engineer access level) already may link tasks to a work order and write dependencies (`2822`), but not
  create task groups.
- Billing steps (`claim_billing_stages`, #2680) are not tasks and are untouched (OD-TTPL-1).
- Out: templates for phases (#1573), budgets, documents; a live link from created tasks back to the template;
  events other than the two in OD-TTPL-2; a proof-required flag on template tasks (proof stays a manager's choice
  on the task, FR-TWOP).

## Terms

- **Task template** — an organisation's named, reusable group of tasks, about one record type. Holds tasks, their
  subtasks (one level), finish-to-start dependencies between its own tasks, an owner rule and timing per task.
- **Record type** — what a template is about: `project`, `work_order`, `purchase` (procurement), `claim` (progress
  claim). Each exposes its own person fields and date fields (table below).
- **Owner rule** — who a template task goes to: nobody, a person field of the record, or a job role.
- **Anchor** — the date a template task's timing counts from: a date field of the record, or the day applied.
- **Apply** — create, from a template, one task group on the record's project with every task, subtask and
  dependency, owners resolved and dates computed. A copy: the template and the created tasks never change each other.

### What each record type exposes

| Record type | Person fields (owner rule) | Date fields (anchor) | Label in the group name |
|---|---|---|---|
| Project | project manager, deputy project manager | start, end, contract date, day applied | project name |
| Work order | responsible person, project manager of its project | order date, start, end, day applied (= capture day when automatic) | work order number, else title |
| Purchase | requester, project manager of its project | day applied | purchase code, else title |
| Claim | creator, project manager of its project | day applied | "Claim" and its creation date |

Day applied is always available. A purchase without a project takes no template (a group needs a project).

## Requirements (EARS)

**Defining a template (Admin)**
- FR-TTPL-001 The organisation shall hold any number of task templates, each with a name of 1 to 120 characters
  (unique among its active templates), one record type, an optional automatic trigger (FR-TTPL-030), and at most 50
  tasks counting subtasks.
- FR-TTPL-002 Each template task shall carry: a name of 1 to 200 characters, an optional description, its position, an
  optional parent (another top-level task of the same template; one level only), an owner rule, and optional timing.
- FR-TTPL-003 The owner rule shall be one of: **unassigned**; **a person field** from the template's record type (table
  above); **a job role** from the built-in role set, excluding light roles.
- FR-TTPL-004 Timing, when given, shall be an anchor from the template's record type, a start offset of -365 to 365
  days from the anchor, and a duration of 0 to 365 days. Start date = anchor + offset; due date = start + duration.
- FR-TTPL-005 A template task may depend on other tasks of the same template (finish-to-start). The system shall refuse
  a dependency on itself, on a task of another template, or one that closes a cycle.
- FR-TTPL-006 Only an Admin shall create, edit, rename or archive a template, through one save that validates the
  whole template before writing anything; every active, non-light member may read active templates. The database
  enforces this; `can('manage', 'taskTemplate')` mirrors it (ADR-0016).
- FR-TTPL-007 Editing or archiving a template shall never change tasks already created from it. An archived template
  cannot be applied and stays readable to Admins.

**Applying a template**
- FR-TTPL-010 When a permitted person applies a template to a record, the system shall create in one transaction one
  task group on the record's project, named "<record label>: <template name>", linked to the record, and inside it one
  task per template task, each subtask under its parent's copy, and one dependency per template dependency between
  the copies. All copies start To Do.
- FR-TTPL-011 Tasks created for a work order shall carry its `work_order_id`, so they appear wherever work-order tasks
  appear today. Tasks created for a purchase or a claim shall carry no per-task record link; the group carries it
  (one-open-task-per-record rule, `1152`, unchanged).
- FR-TTPL-012 Owner resolution: a person field gives that person when set and the person is an active member; a job
  role gives its one active holder in the organisation; with no holder, several holders, or an empty field the task is
  left unassigned. A light account is never an owner.
- FR-TTPL-013 Dates: the task gets the dates FR-TTPL-004 computes. When the anchor date is empty on the record, or the
  template task has no timing, the task gets no dates.
- FR-TTPL-014 After applying, the system shall tell the person what was created and how many tasks need an owner or
  dates, by name of the group, and owners are told of their new tasks as for any assignment (`notify_task_assignment`).
- FR-TTPL-015 The system shall refuse a second application of the same template to the same record while the earlier
  group is not archived, naming the existing group.
- FR-TTPL-016 The template, the record and the caller shall be in the same organisation; a template of another record
  type than the record's is refused. A refusal does not say whether a record of another organisation exists.
- FR-TTPL-017 The group records which template it came from and the template's name at that moment; no other link
  back exists.

**Who may apply** (owner ruling: named roles, with reasons)
- FR-TTPL-020 The system shall let these apply a template on demand, and no one else:
  - **Admin, Executive, Project Manager** access levels (this includes the Project Manager-level job roles: deputy
    project manager, project control manager, construction manager, procurement manager, quality, safety, equipment
    and HR managers). They already hold every right applying uses: create task groups, link tasks to a work order,
    write dependencies, assign anyone's task (`1395`, `0204`, `2822`).
  - **The planner job role.** Setting up the work's task structure is the planner's job (#3194's job story), and
    `2822` already gave the planner the work-order link and dependencies; it lacks only task-group creation, which
    applying grants inside the apply path and nowhere else.
  - **Not** Finance-level roles (billing officer, finance manager and officer): their claim checklist is the billing
    steps (OD-TTPL-1), and they cannot create groups or assign others' tasks today. **Not** other Engineer-level job
    roles (engineer, site supervisor, buyer…): they create their own tasks, not a group of other people's. **Not**
    light accounts.
- FR-TTPL-021 The database shall enforce FR-TTPL-020 inside the apply function (active member, organisation, not
  light, access level or held planner role); `can('apply', 'taskTemplate', ctx)` mirrors it. The task-group guard
  gains exactly one exception: a write made by the apply function itself. A planner writing a task group directly is
  still refused.

**Automatic triggers** (per OD-TTPL-2)
- FR-TTPL-030 A template may name one automatic trigger matching its record type: **work order captured** (a Draft
  work order is created) or **project created**. Purchase and claim templates have none.
- FR-TTPL-031 When the event happens, the system shall apply every active template of the organisation with that
  trigger, as server authority whoever caused the event, with the same results as FR-TTPL-010 to 017. A failure to
  apply shall not stop the work order or project being saved; it is logged.
- FR-TTPL-032 An organisation with no template carrying a trigger shall see no change when it captures a work order
  or creates a project.

**The standard checks become one template**
- FR-TTPL-040 For each organisation that has an active standard checks list, the migration shall create one template
  "Checks" about work orders, triggered on work order captured, with one task per line in order: owner rule = the
  line's job role (unassigned when empty), timing = anchor day applied, offset 0, duration = the line's days (no
  timing when empty). Organisations with no list get nothing.
- FR-TTPL-041 After the migration the old copy on capture shall stop (one mechanism), the old editor shall be retired
  (Administration links to the template list instead), and the old lines stay as read-only history for the candidate
  records that point at them. Work orders and tasks created before stay as they are.
- FR-TTPL-042 A work order captured after the migration by an organisation with a list shall get the same tasks,
  owners and due dates as before, inside one group (#3192's behaviour), plus a start date equal to the capture day.

**Screens**
- FR-TTPL-050 The project Tasks tab shall show one split **Create** button in place of "New task": the main part opens
  the task form, as today; the chevron on its right opens a menu with **Create task** and **Create from template**.
  The menu item shows only where `can('apply', 'taskTemplate')`; with neither right the button is not shown.
- FR-TTPL-051 **Create from template** shall open a dialog: pick an active template; when it is about a work order,
  purchase or claim, pick one of this project's records of that type; see what will be created (tasks, subtasks,
  dependencies, each task's resolved owner or "needs an owner", dates or "no date"); then create. On success the new
  group is visible in the task list with its tasks, subtasks and dependencies.
- FR-TTPL-052 Administration shall hold **Task templates**: a list (name, about, trigger, task count, archived filter)
  and an editor for FR-TTPL-001 to 005, Admin only. Its error messages name the line at fault.

## Non-functional

- NFR-TTPL-001 Applying a 50-task template is one database call and one transaction, under one second on rich seed.
- NFR-TTPL-002 No client table write grant on the template tables: writes go only through the save and archive
  functions; reads are organisation-scoped by row security.
- NFR-TTPL-003 `org_id` stamped by default and trigger on every new row, never sent by the client.
- NFR-TTPL-004 English and Bahasa Indonesia; `DESIGN.md` tokens; phone-usable dialog; the screens meet the
  `restructure` skill and `scripts/ux-proof.sh`.

## Acceptance criteria (Given/When/Then) and owning layer

| AC | Given / When / Then | Layer |
|---|---|---|
| AC-TTPL-001 | Given an Admin, when they save a work-order template with 3 tasks, a subtask, one dependency, one task owned by the responsible person, one by the planner role, timing from the start date, then it is listed in Task templates and reopens identical. | e2e (role job: Admin) |
| AC-TTPL-002 | Given a Project Manager, an Engineer or a Finance user, when they call the template save, then it is refused (42501); an Admin of another organisation's template is not visible. | pgTAP |
| AC-TTPL-003 | Given a template payload with a cycle, a dependency on itself, a subtask of a subtask, a light role or 51 tasks, when saved, then nothing is written and the message names the line. | pgTAP |
| AC-TTPL-004 | Given a planner on a project's Tasks tab, when they choose Create ▸ Create from template, pick a work-order template and a work order, then the list shows the new group "<WO number>: <template>" with its tasks, the subtask under its parent, the dependency, owners by name and computed dates. | e2e (role job: planner) |
| AC-TTPL-005 | Given a work order whose responsible person is set and one active planner, when a template is applied, then the person-field task goes to the responsible person and the job-role task to the planner; with two planners or none it is unassigned and the result counts it. | pgTAP |
| AC-TTPL-006 | Given a work order with no start date, when a template timed from start is applied, then those tasks have no dates and the others do; offsets and durations compute start and due as FR-TTPL-004. | pgTAP |
| AC-TTPL-007 | Given each role, when apply is called: Admin, Executive, Project Manager, planner succeed; Engineer without the planner role, Finance, billing officer, light account, another organisation's member are refused. | pgTAP |
| AC-TTPL-008 | Given a planner, when they insert a task group directly, then it is still refused; when they apply, the group is created. (Mutation: removing the definer-path check lets the direct insert pass, and the test goes red.) | pgTAP |
| AC-TTPL-009 | Given a template already applied to a record, when applied again, then it is refused naming the group; after archiving that group it succeeds. | pgTAP |
| AC-TTPL-010 | Given a template of record type purchase, when applied to a work order or to a purchase of another organisation or a purchase without a project, then it is refused. | pgTAP |
| AC-TTPL-011 | Given a purchase template applied to a purchase, then the group carries the purchase link and no task carries `procurement_id`; the purchase's own record-linked task still works. | pgTAP |
| AC-TTPL-012 | Given tasks created from a template, when the Admin edits or archives the template, then the tasks, group name and dependencies are unchanged; an archived template cannot be applied. | pgTAP |
| AC-TTPL-013 | Given an organisation with a work-order template triggered on capture, when an Engineer captures a Draft work order, then its group and tasks exist with owners and dates; given an organisation with none, no group or task is created. | pgTAP |
| AC-TTPL-014 | Given a project template triggered on project created, when a project is created, then its group exists; a failing apply does not stop the project being saved. | pgTAP |
| AC-TTPL-015 | Given an organisation with a 3-line standard checks list and another with none, when the migration runs, then the first has one "Checks" template matching the lines and the second has no template; a work order captured afterwards gets the same tasks, owners and due dates as before, in one group. | pgTAP |
| AC-TTPL-016 | Given an Engineer who captures a work order in an organisation with the migrated checks, when they open the project's Tasks tab, then they see the "<WO>: Checks" group with its checks, and the check owned by the quality inspector role appears in that person's My tasks. | e2e (role job: engineer captures; reworks `JOB-PC12-capture-work-order-with-checks`) |
| AC-TTPL-017 | Given a user with task create but no apply right, when they open the Create chevron, then only Create task is offered; given apply right, both are; the main part opens the task form. | unit (RTL) |
| AC-TTPL-018 | Given the Create from template dialog, when a work-order template is picked, then a work-order picker of this project appears and the preview lists owners and "needs an owner"/"no date"; for a project template no record picker appears. | unit (RTL) |
| AC-TTPL-019 | `can('manage','taskTemplate')` is Admin only; `can('apply','taskTemplate')` is Admin, Executive, Project Manager, or holds planner; never a light account. | unit |
| AC-TTPL-020 | Given the template editor, when a dependency would close a cycle or a subtask is nested, then save is blocked with the line named before any request. | unit (RTL) |

## Errors

| Code | When | Message |
|---|---|---|
| `TTPL_TEMPLATE` (22023) | invalid save payload | names the line and the rule broken |
| `42501` | caller may not save or apply | "You can't do this here." (existing wording) |
| `TTPL_APPLIED` (23505) | same template on same record, group not archived | names the existing group |
| `TTPL_RECORD` (22023) | wrong record type, other organisation, no project | one message, no existence hint |

## Decisions taken by the Director (not owner-level)

- Copy, not live link (FR-TTPL-007): versioning is "the copy is the version"; no version table.
- No holder / several holders → unassigned and counted, as the standard checks do today; no fallback to the project
  manager, because a wrong owner is worse than a visible "needs an owner".
- One subtask level, 50 tasks: matches the task form and the old checks limit.
- The link to a purchase or claim sits on the group (FR-TTPL-011): the alternative breaks the one-open-task rule.
