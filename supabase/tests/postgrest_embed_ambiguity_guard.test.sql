-- PostgREST embed-ambiguity guard.
--
-- WHY THIS EXISTS. On 2026-07-29, migration 0177 added `projects.contract_value_set_by ->
-- profiles(id)` — the money-SoD witness. `projects` already had `project_manager_id -> profiles`,
-- so that made TWO foreign keys between the same pair of tables. PostgREST refuses an
-- unqualified embed when more than one relationship could satisfy it, so every query written as
-- `pm:profiles(full_name)` started returning an ERROR rather than rows.
--
-- The blast radius was not the project list. It was NINETEEN e2e specs — projects, tasks,
-- timesheets, documents, kanban, calendar, the command palette, the pipeline — because they all
-- land on a screen that lists or resolves a project. Two call sites were unqualified
-- (src/lib/db/projects.ts and src/lib/db/opportunity.ts, the second being the pre-win fallback,
-- which is why fixing only the first left half the suite red).
--
-- ⚑ ADDING A FOREIGN KEY IS A BREAKING CHANGE TO EVERY UNQUALIFIED EMBED OF ITS TARGET, and
-- NOTHING BELOW e2e CAN CATCH IT: unit tests mock the Supabase client so the embed string is
-- never resolved against a real schema, and pgTAP tests SQL rather than PostgREST. e2e does not
-- run on PR->dev. So the defect reached dev, and CI burned an hour on two runs that both hit the
-- 30-minute cap and killed Playwright before it printed a diagnosis.
--
-- WHAT THIS GUARD DOES. It pins the exact set of table pairs that have more than one FK between
-- them. Add an FK that creates a NEW ambiguous pair and this test fails — forcing whoever adds it
-- to come here, read this note, and check every embed of that target before updating the list.
-- It cannot assert the TypeScript is qualified (pgTAP cannot see it); it asserts the schema
-- condition that MAKES qualification mandatory, at the moment that condition is introduced.

begin;
select plan(4);

-- The known-ambiguous set. Every pair here REQUIRES `alias:target!constraint_name(cols)` in any
-- PostgREST embed. Verified qualified in the DAL as of 2026-07-29.
select set_eq(
  $$ select src.relname::text || ' -> ' || tgt.relname::text
       from pg_constraint c
       join pg_class src on src.oid = c.conrelid
       join pg_class tgt on tgt.oid = c.confrelid
       join pg_namespace n on n.oid = src.relnamespace
      where c.contype = 'f' and n.nspname = 'public'
      group by src.relname, tgt.relname
     having count(*) > 1 $$,
  $$ values -- 0792 (#1413): budget_versions gained returned_by beside 0271's created_by, both -> profiles.
            -- CHECKED BEFORE ADDING: no DAL, repository, edge-function or e2e code embeds profiles from
            -- budget_versions (the returned-draft banner renders returned_at/return_reason only; the
            -- drafter's name resolves through the profiles directory by id in pages/ProjectBudget.tsx),
            -- so nothing broke. Whatever ships first MUST qualify it with !constraint_name
            -- (e.g. profiles!budget_versions_returned_by_fkey).
            ('budget_versions -> profiles'),
            -- 0515 (T&M rates): contract_rate_assignees has user_id AND created_by, both -> profiles.
            -- Checked before adding: no DAL, repository, edge fn or e2e spec embeds profiles from
            -- it (only database.types.ts mentions the table), so no unqualified embed exists.
            ('contract_rate_assignees -> profiles'),
            -- 1004 (#1522): daily_site_reports carries author_id AND validated_by, both -> profiles. New
            -- table: the DAL (src/lib/db/dailySiteReports.ts) embeds no profiles; names resolve by id.
            ('daily_site_reports -> profiles'),
            -- 3181 (#3950): daily_site_reports gained foreman_person_id beside 2130's person_id, both -> people. Checked before adding
            -- (src, pages, supabase/functions, e2e, scripts): the only embed of people from daily_site_reports is qualified
            -- (foreman:people!daily_site_reports_foreman_person_id_fkey, src/lib/db/dailySiteReports.ts), and nothing embeds
            -- daily_site_reports from people. Any future embed must name its constraint.
            ('daily_site_reports -> people'),
            -- 1185 (#2584): subcontract_certificates carries prepared_by, submitted_by, approved_by and cancelled_by, all ->
            -- profiles. New table: the DAL (src/lib/db/subcontractCertificates.ts) selects explicit columns and embeds no profiles.
            ('subcontract_certificates -> profiles'),
            -- lane-b (1250, #2670): labour_cost_rates carries person_id AND created_by, both -> profiles. Checked
            -- before adding: the only DAL embed of profiles from it is already qualified
            -- (person:profiles!labour_cost_rates_person_id_fkey, src/lib/db/labourCost.ts). Any future embed must name its constraint.
            ('labour_cost_rates -> profiles'),
            -- people-cost (3201): labour_cost_changes carries actor_id AND profile_id, both -> profiles. Checked before adding:
            -- nothing reads the table through PostgREST (labour_person_rates answers it). Any future embed must name its constraint.
            ('labour_cost_changes -> profiles'),
            -- lane-b (1275, #2671): work_order_revenue_plan carries created_by AND updated_by, both -> profiles. Checked
            -- before adding: nothing reads the table through PostgREST (the reads go through the wrp_* RPCs), so no
            -- embed exists. Any future embed must name its constraint.
            ('work_order_revenue_plan -> profiles'),
            -- 1770 (billing-steps): work_order_billing_steps carries assignee_id, done_by AND skipped_by, all -> profiles. Checked before adding:
            -- the only DAL embed of profiles from it is qualified (assignee:profiles!work_order_billing_steps_assignee_id_fkey,
            -- src/lib/db/workOrderBillingSteps.ts). Any future embed must name its constraint.
            ('work_order_billing_steps -> profiles'),
            ('credits -> profiles'),
            -- Receiving reads through RPCs; no profile embeds in the DAL, repositories, edge functions or e2e.
            ('order_receiving_requests -> profiles'),
            ('order_receiving_excess_approvals -> profiles'),
            -- 1158 (#2581): crew_tool_reports carries reported_by AND closed_by, org_crew_tool_settings carries
            -- coordinator_id AND updated_by, all -> profiles. Checked before adding: no DAL, repository, edge fn or
            -- e2e code embeds profiles from either (names resolve by id through the users list), so nothing broke.
            -- The report DAL embeds tasks and crew_tool_lines, and qualifies both with !constraint_name.
            ('crew_tool_reports -> profiles'),
            ('org_crew_tool_settings -> profiles'),
            -- 0882 (#2195): erp_capture_invoice_assignments carries actor_id, undone_by and the two
            -- prior_mark_* columns, all -> profiles. Checked before adding: no DAL, repository,
            -- edge-function or e2e code embeds profiles from it (the command line reads placements
            -- through the assignment report RPC), so no unqualified embed exists. Any future embed
            -- must name its constraint.
            ('erp_capture_invoice_assignments -> profiles'),
            -- 0903 (#2277): erp_capture_invoice_assignments carries source_document_id and family_order_document_id, both
            -- -> erp_purchase_documents. Checked before adding: nothing embeds the table through PostgREST (no reference in
            -- pmo-portal/src, pmo-portal/pages, supabase/functions or the CLI; it is read only through purchase_capture_assignment_report).
            ('erp_capture_invoice_assignments -> erp_purchase_documents'),
            ('erp_employees -> profiles'),
            -- 0291 (#1012): fx_rates carries created_by AND updated_by, both -> profiles. Checked
            -- before adding: neither src/lib/db/fxRates.ts nor the fx repository embeds profiles
            -- from fx_rates, so no unqualified embed exists. Recorded, not waived.
            ('fx_rates -> profiles'),
            -- 1046 (#2588): opening_balances carries loaded_by AND reversed_by, both -> profiles. New table: nothing
            -- embeds it through PostgREST (read through opening_balance_report). Any future embed must name its constraint.
            ('opening_balances -> profiles'),
            -- 0887 (#895): journal_entries carries maker_id AND approver_id, both -> profiles. Checked before
            -- adding: the journals DAL reads journal_entries with select('*') and no embed; names resolve through
            -- the profiles directory by id. Any future embed must name its constraint.
            -- #2521: incident_reports adds assignee_id and closed_by alongside reported_by.
            -- Incident DAL reads unembedded rows; repository, pages, edge functions, scripts and
            -- e2e references do not embed profiles. Future embeds must qualify the relationship.
            ('incident_reports -> profiles'),
            ('journal_entries -> profiles'),
            -- 0970: people has profile_id and manager_id; the expiry DAL uses an RPC, not a profiles embed.
            ('people -> profiles'),
            -- 3230: payment_requests carries requester_id, fast_track_checker_id and finance_approver_id, all -> profiles. New table: nothing
            -- embeds it through PostgREST (the screens read it through functions). Any future embed must name its constraint.
            ('payment_requests -> profiles'),
            -- 3248: payment_lists carries created_by, decider_id and sender_id, all -> profiles. New table: nothing embeds it through
            -- PostgREST (the screens read it through functions). Any future embed must name its constraint.
            ('payment_lists -> profiles'),
            -- 1176 (#2578): quantity_change_requests carries author_id, submitted_by, approved_by, returned_by, withdrawn_by,
            -- sent_by and decided_by, all -> profiles. Checked before adding: the only embeds of profiles from it
            -- (pmo-portal/src/lib/db/quantityChanges.ts) are qualified with !quantity_change_requests_author_id_fkey and
            -- !quantity_change_requests_approved_by_fkey. Any future embed must name its constraint.
            ('quantity_change_requests -> profiles'),
            ('platform_operators -> profiles'),
            ('procurements -> profiles'),
            ('projects -> profiles'),
            -- 0292: project_documents now has multiple profile references. The DAL currently uses
            -- unqualified row reads only and has no profile embed from this register.
            ('project_documents -> profiles'),
            -- 0342 adds a composite self-FK beside the existing parent FK. DAL reads are unembedded;
            -- any future parent-document embed must name the intended constraint.
            ('project_documents -> project_documents'),
            ('task_dependencies -> tasks'),
            -- 0516 (T&M claims): tm_claims has prepared_by AND confirmed_by, both -> profiles. Checked before
            -- adding: nothing embeds profiles from it yet (only database.types.ts mentions the table).
            ('tm_claims -> profiles'),
            -- 0204 (#551, DD-TASK-8): tasks gained `created_by` alongside `assignee_id`, so this
            -- pair is new. ⚑ CHECKED BEFORE ADDING, as this assertion's own message demands: the
            -- only embed of profiles from tasks is `src/lib/db/tasks.ts:77`, and it is ALREADY
            -- qualified — `assignee:profiles!tasks_assignee_id_fkey(id, full_name)`. The other
            -- tasks selects (`useMyTasks.ts:41`, `milestones.ts:230`, the ClickUp dispatch factory)
            -- embed no profile at all. So nothing broke; the pair is recorded, not waived.
            ('tasks -> profiles'),
            -- 1179 (#2580): third_party_inspections carries created_by and the invited/executed/reported/waived/cancelled/purchase actors, all
            -- -> profiles. Checked before adding: src/lib/db/thirdPartyInspections.ts embeds no profile from it; a future embed must name its constraint.
            ('third_party_inspections -> profiles'),
            -- 0205 (#526): meeting_access_grants carries user_id AND granted_by, both -> profiles.
            -- The DAL shipped in the same branch and every profiles embed in it is
            -- constraint-qualified (src/lib/db/meetings.ts — `!meeting_access_grants_user_id_fkey`
            -- and `!meeting_access_grants_granted_by_fkey`; verified by the 526 spec review). Any
            -- NEW embed of profiles from this table must be qualified the same way.
            ('meeting_access_grants -> profiles'),
            ('timesheets -> profiles'),
            -- 0247 (#775): expense_claims carries claimant_id, approved_by_id and paid_by_id -> profiles.
            -- The one embed (src/lib/db/expenseClaims.ts) is qualified: profiles!expense_claims_claimant_id_fkey.
            ('expense_claims -> profiles'),
            -- 0250 (#766): progress_claims carries created_by and withdrawn_by -> profiles. No DAL code embeds
            -- profiles from progress_claims today; whatever ships first MUST qualify it with !constraint_name.
            ('progress_claims -> profiles'),
            -- 0337: work_order_acceptances carries prepared_by and confirmed_by -> profiles. No DAL code embeds
            -- profiles from it; whatever ships first MUST qualify it with !constraint_name.
            ('work_order_acceptances -> profiles'),
            -- 0989 (#2528): attendance_days carries recorded_by and approved_by -> profiles. No DAL code embeds profiles
            -- from it; whatever ships first MUST qualify it with !constraint_name.
            ('attendance_days -> profiles'),
            -- 1768 (crew-followed): attendance_days carries crew_id AND followed_crew_id, both -> crews. Checked before adding: no DAL,
            -- repository, edge fn or e2e code embeds crews from attendance_days (or attendance_days from crews); the DAL selects
            -- explicit columns. Any future embed must name its constraint (crews!attendance_days_followed_crew_id_fkey).
            ('attendance_days -> crews'),
            -- 0447 (#1519): equipment_usage_entries carries author_id and approver_id -> profiles. No DAL code embeds
            -- profiles from it yet; whatever ships first MUST qualify it with !constraint_name.
            ('equipment_usage_entries -> profiles'),
            -- 0470 (#1513 S2): subcontract_acceptances carries prepared_by and confirmed_by -> profiles (the ADR-0091 shape). No DAL
            -- code embeds profiles from it yet; whatever ships first MUST qualify it with !constraint_name.
            ('subcontract_acceptances -> profiles'),
            -- 0474 (#1513 S4): po_variations carries requested_by, approved_by, decided_by and linked_by -> profiles. No DAL code
            -- embeds profiles from it yet; whatever ships first MUST qualify it with !constraint_name.
            ('po_variations -> profiles'),
            -- 0243 (#803): spend_approvers carries profile_id AND created_by, both -> profiles. The one
            -- embed (src/lib/db/spendApprovers.ts) is qualified: profiles!spend_approvers_profile_id_fkey.
            ('spend_approvers -> profiles'),
            -- 0193 (#498): work_orders carries THREE person columns — order_value_set_by (the SoD
            -- witness), issued_by, and over_commit_ack_by. Checked before adding: nothing in the DAL
            -- embeds profiles from work_orders (the table has no client code yet), so there is no
            -- unqualified embed to break. Whatever ships first MUST use
            -- `alias:profiles!work_orders_<column>_fkey(...)`.
            ('work_orders -> profiles'),
            -- 0223 (#758): `projects` gained `end_client_id` next to the existing `client_id`, so
            -- `projects -> companies` is now a multi-FK pair. Both projects→companies embeds in the
            -- DAL were qualified in the same branch (src/lib/db/projects.ts SELECT and
            -- src/lib/db/opportunity.ts SELECT name !projects_client_id_fkey and
            -- !projects_end_client_id_fkey). An unqualified `client:companies(name)` here would be
            -- a PGRST201 runtime error on every projects/opportunity read — see AC-EMBED-003.
            ('projects -> companies'),
            -- 0275 (#784): sales_invoices carries author_user_id (0124) and approved_by_id, both ->
            -- auth.users. auth.users is not in a PostgREST-exposed schema, so no client embed of it
            -- can exist and none can become ambiguous; listed so the pair is a known one.
            ('sales_invoices -> users'),
            -- 0281 (#911): a slip header references profiles as both creator and void actor. The new slip
            -- repository must qualify profile embeds with the intended constraint name.
            ('vendor_withholding_slips -> profiles'),
            -- 0364 (#1319 AC-13): erp_purchase_document_marks carries set_aside_by and updated_by -> profiles.
            -- No DAL code embeds profiles from it; whatever ships first MUST qualify it with !constraint_name.
            ('erp_purchase_document_marks -> profiles'),
            -- 0409 (#1474): the seven purchase attachment tables gained ms_linked_by -> profiles beside
            -- their existing uploaded_by_id. CHECKED BEFORE ADDING: no DAL, repository, edge-function or
            -- e2e code embeds profiles from any of them (procurementFiles.ts reads select('*'); the
            -- procurementLifecycle.ts file sub-selects list scalar columns only), so nothing broke.
            -- Whatever ships first MUST qualify it with !constraint_name.
            ('procurement_receipt_files -> profiles'),
            ('rfq_files -> profiles'),
            ('procurement_quotation_files -> profiles'),
            ('purchase_request_files -> profiles'),
            ('purchase_order_files -> profiles'),
            ('payment_files -> profiles'),
            ('procurement_invoice_files -> profiles'),
            -- 0413 (#1512 S2a): stock_documents carries created_by, posted_by and cancelled_by -> profiles and
            -- warehouse_id + to_warehouse_id -> stock_warehouses; stock_ledger carries line_id + source_line_id ->
            -- stock_document_lines. CHECKED BEFORE ADDING: no DAL code reads these tables yet (S3 ships it); whatever
            -- ships first MUST qualify each embed with !constraint_name.
            ('stock_documents -> profiles'),
            ('stock_documents -> stock_warehouses'),
            ('stock_ledger -> stock_document_lines'),
            -- 1030 (#2523): stock_document_files carries uploaded_by and archived_by -> profiles. CHECKED BEFORE ADDING: no DAL,
            -- repository, edge function or e2e code embeds profiles from it (stockSiteWork.ts reads select('*')), so nothing broke.
            -- Whatever ships first MUST qualify it with !constraint_name.
            ('stock_document_files -> profiles'),
            -- 0422 (#1515 S1): imprest_floats, imprest_replenishments, imprest_plans and imprest_float_changes each
            -- carry custodian/author/decider person columns -> profiles. The custodian FK stays (integrity). CHECKED
            -- BEFORE ADDING: no DAL, repository or edge-function code reads these tables (only database.types.ts
            -- mentions them); whatever ships first MUST qualify each profiles embed with !constraint_name.
            ('imprest_floats -> profiles'),
            ('imprest_replenishments -> profiles'),
            ('imprest_plans -> profiles'),
            ('imprest_float_changes -> profiles'),
            -- 0442 (#1639 S1): task_reminders carries sender_id AND recipient_id -> profiles. CHECKED BEFORE ADDING:
            -- no DAL, repository or edge-function code embeds profiles from it; whatever ships first MUST qualify
            -- it with !constraint_name.
            ('task_reminders -> profiles'),
            -- 0731: incoming_payment_allocations carries created_by AND reversed_by -> profiles. CHECKED BEFORE ADDING:
            -- the only DAL embed of the table is from incoming_payments (revenue.ts, no profiles embed); nothing embeds
            -- profiles from it. Whatever ships first MUST qualify it with !constraint_name.
            ('incoming_payment_allocations -> profiles'),
            -- 0961 (#1572): retention_releases carries created_by AND released_by -> auth.users. CHECKED BEFORE ADDING:
            -- the only DAL read (src/lib/db/billingStages.ts listRetentionReleases) embeds nothing; whatever embeds users
            -- from it MUST qualify with !constraint_name.
            ('retention_releases -> users'),
            -- 0997 (#2519): work_order_plan_lines carries created_by AND updated_by -> profiles. CHECKED BEFORE ADDING:
            -- the only DAL read (workOrderFinance.ts) selects plain columns, no profiles embed. Whatever ships first
            -- MUST qualify it with !constraint_name.
            ('work_order_plan_lines -> profiles'),
            -- 1751 (medical release): medical_releases carries entered_by AND decided_by -> profiles. CHECKED BEFORE ADDING: the
            -- only DAL (src/lib/db/medicalRelease.ts) reads through RPCs and a plain people select; nothing embeds profiles
            -- from it. Whatever ships first MUST qualify it with !constraint_name.
            ('medical_releases -> profiles'),
            -- 1245 (#2704): crew_loans carries home_crew_id AND host_crew_id, both -> crews. CHECKED BEFORE ADDING: the DAL
            -- (src/lib/db/crewLoans.ts) embeds no crews from it; whatever ships first MUST qualify it with !constraint_name.
            ('crew_loans -> crews'),
            -- 1211 (#2705): phone_check_ins carries requester_id AND decided_by, both -> profiles. CHECKED BEFORE ADDING: no DAL,
            -- repository, edge-function or e2e code embeds profiles from it; whatever ships first MUST qualify it with !constraint_name.
            ('phone_check_ins -> profiles'),
            -- 1240 (#2708): leave_requests carries entered_by AND decided_by, both -> profiles. CHECKED BEFORE ADDING: the leave DAL
            -- (src/lib/db/leave.ts) reads through the leave_requests_visible RPC and embeds nothing; whatever ships first MUST
            -- qualify it with !constraint_name.
            ('leave_requests -> profiles'),
            -- 1405 (candidate work orders): work_order_candidates carries decided_by AND created_by, both -> profiles.
            -- 1401 (close-out checklist): work_order_closeout_items carries done_by AND attached_by, both -> profiles.
            -- 1365 (billing steps): claim_billing_stages carries completed_by AND skipped_by, both -> users.
            -- Checked before adding: no DAL embeds profiles from work_order_candidates or users from claim_billing_stages
            -- (billingStages.ts and workOrderCandidates.ts embed only their own child tables); closeoutChecklist.ts
            -- qualifies both profiles embeds from work_order_closeout_items by column (profiles!done_by, profiles!closed_by).
            ('work_order_candidates -> profiles'),
            ('work_order_closeout_items -> profiles'),
            ('claim_billing_stages -> users'),
            -- Stock-and-purchasing lane (stock_transfers 1306, stock_handover_confirmations 1307, stock_wo_transfers 1310,
            -- dsr_stock_postings 1321, equipment_plans 1358). CHECKED BEFORE ADDING: no DAL, repository, page or edge-function
            -- code embeds profiles, stock_warehouses, stock_documents or work_orders from these tables (stockTransfers.ts embeds only
            -- stock_transfer_lines; equipmentPlans.ts only equipment_plan_lines; names and locations resolve by id), so no unqualified
            -- embed exists. Any future embed must name its constraint with !constraint_name.
            ('dsr_stock_postings -> stock_documents'),
            ('stock_handover_confirmations -> profiles'),
            ('equipment_plans -> profiles'),
            ('stock_wo_transfers -> work_orders'),
            ('stock_transfers -> profiles'),
            ('stock_transfers -> stock_warehouses'),
            -- 1784 (survey-cap-record): survey_records carries recorded_by AND confirmed_by, both -> profiles. The one DAL embed
            -- (src/lib/db/surveyRecords.ts) is qualified with !survey_records_recorded_by_fkey / !survey_records_confirmed_by_fkey.
            ('survey_records -> profiles'),
            -- 2790 (#3010): owner_material_reconciliation_events carries previous_step_id AND step_id, both -> the steps table.
            -- Checked before adding: no code in pmo-portal, supabase/functions or scripts reads the table through PostgREST (the reads
            -- go through the om_* RPCs), so no embed exists. Any future embed must name its constraint.
            ('owner_material_reconciliation_events -> owner_material_reconciliation_steps'),
            -- 2920 (#3194): a template task's dependency names item_id AND depends_on_item_id; the DAL embed is qualified (!task_template_item_dependencies_item_id_fkey).
            ('task_template_item_dependencies -> task_template_items'),
            -- 2903: a past record carries loaded_by AND reversed_by; read only through work_order_history_report(), never embedded.
            ('work_order_history -> profiles') $$,
  'AC-EMBED-001 the set of multi-FK table pairs is EXACTLY the known set — a new pair here means '
  'every unqualified PostgREST embed of that target is now a runtime error (0177 shipped one, and '
  'it took 19 e2e specs down). Before updating this list: grep the DAL for embeds of the target '
  'and qualify them with !constraint_name.'
);

-- The specific pair that caused the incident, asserted by name so the regression is explicit and
-- so `grep projects_contract_value_set_by_fkey` lands on this explanation.
select set_eq(
  $$ select conname::text from pg_constraint
      where conrelid = 'public.projects'::regclass
        and confrelid = 'public.profiles'::regclass
        and contype = 'f' $$,
  $$ values ('projects_contract_value_set_by_fkey'), ('projects_project_manager_id_fkey') $$,
  'AC-EMBED-002 projects has exactly TWO FKs to profiles — so src/lib/db/projects.ts and '
  'src/lib/db/opportunity.ts MUST both embed profiles as '
  '!projects_project_manager_id_fkey. Dropping one of these FKs would make the qualification '
  'unnecessary but not wrong; adding a third demands another review of both call sites.'
);

-- 0223 (#758): the specific new multi-FK pair, asserted by name — every projects→companies embed
-- must name one of these constraints or PostgREST returns PGRST201.
select set_eq(
  $$ select conname::text from pg_constraint
      where conrelid = 'public.projects'::regclass
        and confrelid = 'public.companies'::regclass
        and contype = 'f' $$,
  $$ values ('projects_client_id_fkey'), ('projects_end_client_id_fkey') $$,
  'AC-EMBED-003 projects has exactly TWO FKs to companies — so every projects/opportunity companies '
  'embed in the DAL must be qualified as !projects_client_id_fkey or !projects_end_client_id_fkey. '
  'Adding a third would demand another review of both call sites.'
);

select set_eq(
  $$ select conname::text from pg_constraint
      where conrelid = 'public.vendor_withholding_slips'::regclass
        and confrelid = 'public.profiles'::regclass
        and contype = 'f' $$,
  $$ values ('vendor_withholding_slips_created_by_fkey'), ('vendor_withholding_slips_voided_by_fkey') $$,
  'AC-EMBED-004 slip profile relationships retain distinct creator and void-actor constraints');

select * from finish();
rollback;
