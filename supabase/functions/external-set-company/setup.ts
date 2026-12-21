import type { SupabaseClient } from "@supabase/supabase-js";
import { AppError } from "../../../pmo-portal/src/lib/appError.ts";
import { fetchAllRowsByKeyset } from "../../../pmo-portal/src/lib/pagedRead.ts";
import {
  type ErpClientDeps,
  ErpError,
  getDoc,
  listDocsByFilters,
} from "../../../pmo-portal/src/lib/adapterSeam/erpnext/client.ts";
import {
  type ErpAccountFacts,
  expenseAccountProblem,
  isExpenseAccountKey,
} from "../../../pmo-portal/src/lib/adapterSeam/erpnext/expenseAccountRules.ts";
import { EXPENSES_EMPLOYABLE } from "../../../pmo-portal/src/lib/adapterSeam/erpnext/expenseEnablement.ts";
import {
  ACTIVATION_PROBE_TOTAL_BUDGET_MS,
  assertErpReadPermissions,
} from "../../../pmo-portal/src/lib/adapterSeam/erpnext/binding.ts";
import { COMMAND_IN_FLIGHT_FOR_RECORD } from "../../../pmo-portal/src/lib/adapterSeam/dispatch.ts";
import { erpReason } from "../_shared/erpReason.ts";
import { sendMasterOnce } from "../../../pmo-portal/src/lib/adapterSeam/connect/sendViaOutbox.ts";
import { createErpnextConnectAdapter, erpnextSendProbe } from "../../../pmo-portal/src/lib/adapterSeam/erpnext/connectAdapter.ts";
import { createDbMoneyOutboxDeps } from "../adapter-dispatch/moneyOutboxDeps.ts";
import { sweepKindsForOrg } from "../../../pmo-portal/src/lib/adapterSeam/erpnext/feedKinds.ts";

/** #1326: split out of Special expenses; required in setup only when budgeted (pmo-portal erpSetupIncompleteness). */
const OPTIONAL_BUDGET_CATEGORIES = ["Travel & accommodation", "Vehicle"] as const;

export interface ErpSetupBody {
  setupAction?: string;
  activityType?: string;
  receivableAccount?: string;
  projectId?: string;
  erpProject?: string;
  expectedErpProject?: string | null;
  query?: string;
  domain?: string;
  /** #775 phase B — `save-expense-account-if-current` / `clear-expense-account-if-current` (FR-EXP-112). */
  accountKey?: string;
  erpAccount?: string | null;
  operationId?: string;
  expectedAccount?: string | null;
}
export interface ErpSetupContext {
  serviceClient: SupabaseClient;
  orgId: string;
  actorId: string;
  company: string;
  config: Record<string, unknown>;
  client: ErpClientDeps;
}
/** Admin setup uses the existing atomic org config patch, keeping every unrelated setting. */
export async function applyErpSetup(
  body: ErpSetupBody,
  ctx: ErpSetupContext,
): Promise<unknown> {
  if (body.setupAction === "employ-domain") {
    return await employErpDomain(body, ctx);
  }
  if (body.setupAction === "onboard-parties") {
    const { data, error } = await ctx.serviceClient.functions.invoke(
      "erpnext-onboard",
      { body: { orgId: ctx.orgId } },
    );
    if (error || data?.ok !== true) {
      throw new AppError(
        "Party onboarding did not complete; retry from setup",
        "config-rejected",
      );
    }
    return { ok: true };
  }
  if (body.setupAction === "list-projects") {
    return await listErpProjects(body, ctx);
  }
  if (body.setupAction === "verify-links") return await verifyErpProjectLinks(ctx);
  if (body.setupAction === "ensure-project") {
    return await ensureErpProject(body, ctx);
  }
  if (body.setupAction === "link-project") {
    return await linkErpProject(body, ctx);
  }
  if (body.setupAction === "save-expense-account" || body.setupAction === "clear-expense-account") throw refreshExpenseAccount();
  if (body.setupAction === "resolve-expense-account-operation") return await resolveExpenseAccount(body, ctx);
  if (body.setupAction === "save-expense-account-if-current") {
    return await saveExpenseAccount(body, ctx);
  }
  if (body.setupAction === "clear-expense-account-if-current") {
    return await clearExpenseAccount(body, ctx);
  }
  if (body.setupAction === "readiness") return await readErpSetup(ctx);
  if (body.setupAction !== "save-defaults") {
    throw new AppError("Unknown ERP setup action", "BAD_REQUEST");
  }
  if (
    typeof body.activityType !== "string" ||
    typeof body.receivableAccount !== "string" || !body.activityType.trim() ||
    !body.receivableAccount.trim()
  ) {
    throw new AppError(
      "Activity type and receivable account are required",
      "BAD_REQUEST",
    );
  }
  const activity = await getDoc(
    ctx.client,
    "Activity Type",
    body.activityType.trim(),
  ) as Record<string, unknown>;
  const account = await getDoc(
    ctx.client,
    "Account",
    body.receivableAccount.trim(),
  ) as Record<string, unknown>;
  if (
    typeof activity.name !== "string" || !activity.name.trim() ||
    typeof account.name !== "string" || !account.name.trim() ||
    activity.disabled || account.disabled || account.is_group ||
    account.account_type !== "Receivable" || account.company !== ctx.company
  ) {
    throw new AppError(
      "Choose an enabled activity type and a receivable account for the connected Company",
      "config-rejected",
    );
  }
  const { error } = await ctx.serviceClient.rpc(
    "merge_external_org_binding_config",
    {
      p_org_id: ctx.orgId,
      p_external_tier: "erpnext",
      p_patch: {
        default_activity_type: activity.name,
        default_receivable_account: account.name,
      },
    },
  );
  if (error) throw new AppError(error.message, error.code);
  const { error: auditError } = await ctx.serviceClient.rpc("log_audit", {
    p_action: "integration.setup_defaults",
    p_org_id: ctx.orgId,
    p_actor_id: ctx.actorId,
    p_entity_id: null,
    p_detail: { tier: "erpnext" },
  });
  if (auditError) throw new AppError(auditError.message, auditError.code);
  return { ok: true };
}

async function employErpDomain(body: ErpSetupBody, ctx: ErpSetupContext) {
  // #775 phase B (FR-EXP-118, DD-EXP-22) — `expenses` opens only with #901 (`EXPENSES_EMPLOYABLE`). Until then it
  // is refused before any probe or write, so no org can start posting approvals PMO could not cleanly cancel.
  if (body.domain === "expenses" && !EXPENSES_EMPLOYABLE) {
    throw new AppError(
      "Expense postings are not available yet: they need the ledger mirror update that ships with the next release",
      "config-rejected",
    );
  }
  if (
    typeof body.domain !== "string" ||
    !["companies", "procurement", "revenue", "timesheets", "expenses"].includes(body.domain)
  ) throw new AppError("Choose a supported ERP domain", "BAD_REQUEST");
  const doctypes = [
    ...new Set(sweepKindsForOrg([body.domain]).map((row) => row.doctype)),
  ];
  const failures = await assertErpReadPermissions(ctx.client, { doctypes }, {
    concurrency: 4,
    totalBudgetMs: ACTIVATION_PROBE_TOTAL_BUDGET_MS,
  });
  if (failures.length) {
    throw new AppError(
      "Grant the integration user read access to this domain before employing it",
      "config-rejected",
    );
  }
  const { error } = await ctx.serviceClient.rpc(
    "admin_change_domain_ownership",
    {
      p_org_id: ctx.orgId,
      p_external_tier: "erpnext",
      p_domain: body.domain,
      p_action: "employ",
      p_actor_id: ctx.actorId,
    },
  );
  if (error) throw new AppError(error.message, error.code);
  return { ok: true };
}

const DEFAULT_KEYS = [
  "company",
  "default_payable_account",
  "default_expense_account",
  "default_cash_account",
  "default_bank_account",
  "cost_center",
  "default_receivable_account",
  "default_activity_type",
] as const;
const REVIEWABLE_PROJECT_STATUSES = new Set([
  "Won, Pending KoM",
  "Ongoing Project",
  "On Hold",
  "Close Out",
  "Internal Project",
]);

/** #1599 ECX-5: the sweep's last fiscal-year check (binding config `fiscal_year`), reduced to what the checklist shows.
 *  Anything it cannot read is null: the checklist then shows no fiscal-year line rather than a guess. */
export function fiscalYearReadiness(stored: unknown, company: string):
  | { state: "ready"; next: string }
  | { state: "not-due" }
  | { state: "needs-operator"; reason: "missing-role" | "no-current-year" | "ambiguous-overlap" | "review-settings" }
  | { state: "needs-operator"; reason: "disabled-year"; year: string }
  | { state: "needs-operator"; reason: "held"; intentId: string }
  | { state: "refused"; message: string | null }
  | null {
  if (!stored || typeof stored !== "object" || Array.isArray(stored)) return null;
  const s = stored as Record<string, unknown>;
  if (typeof s.company === "string" && s.company !== company) return null;
  if (s.state === "ready" && typeof s.next === "string" && s.next) return { state: "ready", next: s.next };
  if (s.state === "not-due") return { state: "not-due" };
  if (s.state === "needs-operator") {
    if (s.reason === "missing-role" || s.reason === "no-current-year" || s.reason === "ambiguous-overlap" || s.reason === "review-settings") return { state: "needs-operator", reason: s.reason };
    if (s.reason === "disabled-year" && typeof s.year === "string") return { state: "needs-operator", reason: "disabled-year", year: s.year };
    if (s.reason === "held") return { state: "needs-operator", reason: "held", intentId: typeof s.intentId === "string" ? s.intentId : "" };
    return { state: "needs-operator", reason: "review-settings" };
  }
  if (s.state === "refused") {
    return { state: "refused", message: typeof s.message === "string" ? erpReason({ message: s.message }) : null };
  }
  return null;
}
async function readErpSetup(ctx: ErpSetupContext) {
  const read = (table: string, columns: string) =>
    fetchAllRowsByKeyset<{ id: string; [key: string]: unknown }>(
      (after, limit) => {
        let query = ctx.serviceClient.from(table).select(columns).eq(
          "org_id",
          ctx.orgId,
        ).order("id").limit(limit);
        if (table === "projects") query = query.is("archived_at", null);
        if (after) query = query.gt("id", after);
        return query as never;
      },
    );
  const [ownership, projects, accounts, unlinked] = await Promise.all(
    [
      ctx.serviceClient.from("external_domain_ownership").select("domain").eq(
        "org_id",
        ctx.orgId,
      ).eq("external_tier", "erpnext"),
      read("projects", "id,name,code,status"),
      read("budget_category_account_map", "id,category,erp_account,is_push_target"),
      ctx.serviceClient.rpc("erp_setup_unlinked_participant_count", { p_org_id: ctx.orgId }),
    ],
  );
  if (ownership.error) {
    throw new AppError(ownership.error.message, ownership.error.code);
  }
  if (unlinked.error) throw new AppError(unlinked.error.message, unlinked.error.code);
  // #1326: Travel & accommodation and Vehicle need a mapping only once the org budgets in them.
  const optionalUse = await Promise.all(
    OPTIONAL_BUDGET_CATEGORIES.map((category) =>
      ctx.serviceClient.from("budget_line_items").select("category").eq("org_id", ctx.orgId)
        .eq("category", category).limit(1)
    ),
  );
  for (const result of optionalUse) {
    if (result.error) throw new AppError(result.error.message, result.error.code);
  }
  const projectMap = (ctx.config.project_map ?? {}) as Record<string, unknown>;
  return {
    defaults: Object.fromEntries(
      DEFAULT_KEYS.map(
        (key) => [
          key,
          typeof ctx.config[key] === "string" && String(ctx.config[key]).trim()
            ? ctx.config[key]
            : null,
        ],
      ),
    ),
    domains: (ownership.data ?? []).map((row) => row.domain).sort(),
    unmappedProjects: projects.filter((row) =>
      REVIEWABLE_PROJECT_STATUSES.has(String(row.status)) &&
      (typeof projectMap[row.id] !== "string" ||
        !String(projectMap[row.id]).trim())
    ).map((row) => ({ id: row.id, name: row.name, code: row.code })),
    // #768 FR-BAM-009: a category may list several accounts; it is push-ready only when one is its push
    // account, and it counts ONCE however many accounts it lists ("N of 8 configured").
    budgetMappedCategories: [
      ...new Set(
        accounts.filter((row) =>
          row.is_push_target === true &&
          typeof row.erp_account === "string" && row.erp_account.trim()
        ).map((row) => row.category),
      ),
    ],
    budgetUsedOptionalCategories: OPTIONAL_BUDGET_CATEGORIES.filter((_, i) =>
      (optionalUse[i].data ?? []).length > 0
    ),
    // Only people with recorded time-entry participation need an ERP employee link.
    // Role membership alone is not evidence that a person uses time entry.
    unlinkedEmployeeCount: unlinked.data as number,
    fiscalYear: fiscalYearReadiness(ctx.config.fiscal_year, typeof ctx.config.company === "string" ? ctx.config.company : ""),
  };
}

async function ownProject(body: ErpSetupBody, ctx: ErpSetupContext) {
  if (!body.projectId || typeof body.projectId !== "string") {
    throw new AppError("Choose a PMO project", "BAD_REQUEST");
  }
  const { data, error } = await ctx.serviceClient.from("projects").select(
    "id,name,code,status",
  ).eq("org_id", ctx.orgId).eq("id", body.projectId).is("archived_at", null)
    .maybeSingle();
  if (error) throw new AppError(error.message, error.code);
  if (!data) throw new AppError("Project is unavailable", "NOT_FOUND");
  return data as {
    id: string;
    name: string;
    code: string | null;
    status: string;
  };
}
async function linkErpProject(body: ErpSetupBody, ctx: ErpSetupContext) {
  if (!Object.prototype.hasOwnProperty.call(body, "expectedErpProject")) {
    throw new AppError("Review the current project match before saving", "BAD_REQUEST");
  }
  if (
    body.expectedErpProject !== null &&
    (typeof body.expectedErpProject !== "string" ||
      !body.expectedErpProject.trim() || body.expectedErpProject.length > 140)
  ) {
    throw new AppError("The expected ERP Project identity is invalid", "BAD_REQUEST");
  }
  if (typeof body.erpProject !== "string" || !body.erpProject.trim()) {
    throw new AppError("Choose an ERPNext Project", "BAD_REQUEST");
  }
  return await confirmReviewedProjectLink(body, ctx);
}
function assertErpProject(
  project: Record<string, unknown>,
  company: string,
): void {
  if (
    project.company !== company || project.is_active !== "Yes" ||
    typeof project.name !== "string" || !project.name.trim()
  ) {
    throw new AppError(
      "Choose an active Project for the connected ERPNext Company",
      "config-rejected",
    );
  }
}
async function confirmReviewedProjectLink(
  body: ErpSetupBody,
  ctx: ErpSetupContext,
) {
  let expectedConfig = ctx.config;
  for (let attempt = 0; attempt < 4; attempt++) {
    const project = await ownProject(body, ctx);
    if (!REVIEWABLE_PROJECT_STATUSES.has(project.status)) {
      throw new AppError(
        "Only delivery or Internal Project records can be linked",
        "config-rejected",
      );
    }
    const erpProject = await getDoc(
      ctx.client,
      "Project",
      body.erpProject!,
    ) as Record<string, unknown>;
    assertErpProject(erpProject, ctx.company);

    const { data, error } = await ctx.serviceClient.rpc(
      "confirm_erp_project_link",
      {
        p_org_id: ctx.orgId,
        p_actor_id: ctx.actorId,
        p_project_id: project.id,
        p_erp_project: erpProject.name as string,
        p_expected_config: expectedConfig,
        p_site_url: ctx.client.baseUrl,
        p_expected_erp_project: body.expectedErpProject!,
      },
    );
    if (error) throw new AppError(error.message, error.code);
    if (data === true) {
      return { ok: true, erpProject: erpProject.name };
    }
    if (data !== false) {
      throw new AppError(
        "The ERP project match could not be confirmed; reload and review it",
        "config-rejected",
      );
    }
    if (attempt === 3) break;

    const { data: current, error: readError } = await ctx.serviceClient.from(
      "external_org_bindings",
    ).select("config,status,site_url").eq("org_id", ctx.orgId).eq(
      "external_tier",
      "erpnext",
    ).maybeSingle();
    if (readError) throw new AppError(readError.message, readError.code);
    if (
      !current || current.status !== "active" ||
      current.site_url !== ctx.client.baseUrl ||
      current.config?.company !== ctx.company
    ) {
      throw new AppError(
        "The ERP connection changed; reload and review the project match",
        "config-rejected",
      );
    }

    const rawMap = current.config.project_map;
    if (
      rawMap !== undefined &&
      (typeof rawMap !== "object" || rawMap === null || Array.isArray(rawMap))
    ) {
      throw new AppError(
        "ERP project mappings need administrator repair",
        "config-rejected",
      );
    }
    const projectMap = (rawMap ?? {}) as Record<string, unknown>;
    const currentTarget = typeof projectMap[project.id] === "string" &&
        String(projectMap[project.id]).trim()
      ? projectMap[project.id] as string
      : null;
    if (
      currentTarget !== body.expectedErpProject &&
      currentTarget !== erpProject.name
    ) {
      throw new AppError(
        "The project match changed; reload and review the current ERP Project",
        "config-rejected",
      );
    }
    expectedConfig = current.config as Record<string, unknown>;
  }
  throw new AppError(
    "ERP settings changed concurrently; reload and try again",
    "config-rejected",
  );
}
/** Conditional writes preserve nested project mappings as well as concurrent scalar settings. */
async function saveProjectMap(
  ctx: ErpSetupContext,
  projectId: string,
  erpProject: string,
) {
  let prior = ctx.config;
  const original = (prior.project_map as Record<string, unknown> | undefined)?.[projectId];
  for (let attempt = 0; attempt < 4; attempt++) {
    const map = prior.project_map ?? {};
    if (typeof map !== "object" || map === null || Array.isArray(map)) {
      throw new AppError(
        "ERP project mappings need administrator repair",
        "config-rejected",
      );
    }
    const { data, error } = await ctx.serviceClient.from(
      "external_org_bindings",
    )
      .update({
        config: { ...prior, project_map: { ...map, [projectId]: erpProject } },
      })
      .eq("org_id", ctx.orgId).eq("external_tier", "erpnext").eq(
        "status",
        "active",
      )
      .eq("site_url", ctx.client.baseUrl)
      .eq("config", JSON.stringify(prior)).select("org_id");
    if (error) throw new AppError(error.message, error.code);
    if (data?.length) return;
    const { data: current, error: readError } = await ctx.serviceClient.from(
      "external_org_bindings",
    ).select("config,status,site_url").eq("org_id", ctx.orgId).eq(
      "external_tier",
      "erpnext",
    ).maybeSingle();
    if (readError) throw new AppError(readError.message, readError.code);
    if (
      !current || current.status !== "active" ||
      current.site_url !== ctx.client.baseUrl ||
      current.config?.company !== ctx.company
    ) {
      throw new AppError(
        "The ERP connection changed; reload and try again",
        "config-rejected",
      );
    }
    const now = (current.config.project_map as Record<string, unknown> | undefined)?.[projectId];
    if (now !== original && now !== erpProject) {
      throw new AppError(
        "The project match changed; reload and review the current ERP Project",
        "config-rejected",
      );
    }
    prior = current.config as Record<string, unknown>;
  }
  throw new AppError(
    "ERP settings changed concurrently; reload and try again",
    "config-rejected",
  );
}

async function ensureErpProject(body: ErpSetupBody, ctx: ErpSetupContext) {
  const project = await ownProject(body, ctx);
  const master = { id: project.id, name: project.name, code: project.code };
  const mapped = (ctx.config.project_map as Record<string, unknown> | undefined)
    ?.[project.id];
  if (typeof mapped === "string" && mapped) {
    const existing = await getDoc(ctx.client, "Project", mapped) as Record<
      string,
      unknown
    >;
    assertErpProject(existing, ctx.company);
    if (existing.name !== mapped) {
      throw new AppError(
        "The ERP Project identity changed; ask an Admin to choose the link",
        "config-rejected",
      );
    }
    return { ok: true, erpProject: mapped };
  }
  const fields = ["name", "project_name", "company", "is_active"];
  const scope: Array<[string, string, string]> = [[
    "company",
    "=",
    ctx.company,
  ]];
  const candidates = await Promise.all([
    project.code
      ? listDocsByFilters(
        ctx.client,
        "Project",
        [...scope, ["name", "=", project.code]],
        fields,
        2,
      )
      : Promise.resolve([]),
    listDocsByFilters(
      ctx.client,
      "Project",
      [...scope, ["project_name", "=", project.name]],
      fields,
      2,
    ),
  ]);
  const matches = [
    ...new Map(candidates.flat().map((row) => [row.name, row])).values(),
  ];
  if (matches.length > 1) {
    throw new AppError(
      "Multiple ERP Projects match; ask an Admin to choose the link",
      "config-rejected",
    );
  }
  // ERPNext requires unique project_name. A retry looks up the landed master before any new POST; a project the ERP lacks is
  // sent through the money outbox under seed:project:<id> (ECA3-T10, PD-ECA-7), so one PMO project makes at most one ERP project.
  if (matches[0]) assertErpProject(matches[0], ctx.company);
  const erpProject = matches[0]?.name as string ?? (await sendProject(ctx, project, master)).externalRecordId;
  await saveProjectMap(ctx, project.id, erpProject);
  return { ok: true, erpProject };
}

/** I4: what the outbox can answer, in the words a Project Manager reads, with a status the handler maps (409 / 409 / 422), never a 500. */
async function sendProject(ctx: ErpSetupContext, project: { id: string; name: string }, master: { id: string; name: string; code: string | null }) {
  try {
    return await sendMasterOnce(
    {
      money: createDbMoneyOutboxDeps({
        serviceClient: ctx.serviceClient as never,
        orgId: ctx.orgId,
        externalTier: "erpnext",
        operation: "create",
        probeByRemarksKey: () => erpnextSendProbe(ctx.client, ctx.company, "project", master),
        reissueOnInconclusiveAbsence: true,
        actorUserId: ctx.actorId,
      }),
    },
    createErpnextConnectAdapter(ctx.client, ctx.company),
    "project",
    master,
    );
  } catch (err) {
    const code = (err as { code?: string }).code;
    if (code === COMMAND_IN_FLIGHT_FOR_RECORD) {
      throw new AppError("This project is already being created in the ERP. Try again in a minute.", "send-in-flight");
    }
    if (code === "command-held") {
      // the Admin's decision row, with its way out (send it again), in the setup checklist
      await ctx.serviceClient.rpc("record_connect_record_held", { p_org_id: ctx.orgId, p_tier: "erpnext", p_kind: "project", p_pmo: project.id, p_name: project.name });
      throw new AppError("We could not confirm whether the ERP created this project. An Admin can check it in the ERP and send it again from the setup checklist.", "send-held");
    }
    if (code === "commit-rejected") {
      const reason = erpReason(err);
      throw new AppError(`The ERP refused this project${reason ? `: ${reason}` : ". Check it in the ERP, then try again."}`, "send-refused");
    }
    throw err;
  }
}

const VERIFY_CONCURRENCY = 5;
async function verifyErpProjectLinks(ctx: ErpSetupContext) {
  const projectMap = (ctx.config.project_map ?? {}) as Record<string, unknown>;
  const projects = await fetchAllRowsByKeyset<{ id: string; name: string; code: string | null }>(
    (after, limit) => {
      let query = ctx.serviceClient.from("projects").select("id,name,code")
        .eq("org_id", ctx.orgId).is("archived_at", null).order("id").limit(limit);
      if (after) query = query.gt("id", after);
      return query as never;
    },
  );
  type Mismatch = Record<string, unknown>;
  const check = async (project: { id: string; name: string; code: string | null }): Promise<Mismatch | null> => {
    const erpName = typeof projectMap[project.id] === "string" ? String(projectMap[project.id]).trim() : "";
    if (!erpName) {
      return { project_id: project.id, code: project.code, name: project.name, reason: "unmapped" };
    }
    // The link is the stored ERP key (ERPNext may auto-name it), so the PMO business code is not compared: verify the
    // mapped identity, its company and active state, and the contractual project name.
    try {
      const erp = await getDoc(ctx.client, "Project", erpName) as Record<string, unknown>;
      assertErpProject(erp, ctx.company);
      const reason = erp.name !== erpName ? "identity_changed" : erp.project_name !== project.name ? "name_mismatch" : null;
      return reason
        ? { project_id: project.id, code: project.code, name: project.name, erp_project: erp.name, erp_project_name: erp.project_name, reason }
        : null;
    } catch (err) {
      // Only a confirmed absence (404) or a refused project is a broken link; an outage or auth refusal is a failed check.
      if (err instanceof AppError || (err instanceof ErpError && err.status === 404)) {
        return { project_id: project.id, code: project.code, name: project.name, erp_project: erpName, reason: "missing_or_invalid_erp_project" };
      }
      if (err instanceof ErpError && err.status === 403) {
        throw new AppError("The ERP refused access to a project; check the integration user's permissions", "FORBIDDEN");
      }
      throw new AppError("The ERP could not be reached to verify project links; try again", "external-unreachable");
    }
  };
  // Bounded concurrency: a fixed pool of workers drains a shared cursor; results keep the project order.
  const results: Array<Mismatch | null> = new Array(projects.length);
  let cursor = 0;
  let failed = false;
  await Promise.all(Array.from({ length: Math.min(VERIFY_CONCURRENCY, projects.length) }, async () => {
    while (!failed && cursor < projects.length) {
      const i = cursor++;
      try {
        results[i] = await check(projects[i]);
      } catch (err) {
        failed = true; // one failed check fails the run: the other workers stop calling the ERP
        throw err;
      }
    }
  }));
  const mismatches = results.filter((row): row is Mismatch => row !== null);
  return { checked: projects.length, mismatches };
}

async function listErpProjects(body: ErpSetupBody, ctx: ErpSetupContext) {
  const query = typeof body.query === "string"
    ? body.query.trim().slice(0, 120)
    : "";
  const scope: Array<[string, string, string]> = [
    ["company", "=", ctx.company],
    ["is_active", "=", "Yes"],
  ];
  const fields = ["name", "project_name", "company", "is_active"];
  const rows = query
    ? (await Promise.all(
      ["name", "project_name"].map((field) =>
        listDocsByFilters(
          ctx.client,
          "Project",
          [...scope, [field, "like", `%${query}%`]],
          fields,
          100,
        )
      ),
    )).flat()
    : await listDocsByFilters(ctx.client, "Project", scope, fields, 100);
  rows.forEach((row) => assertErpProject(row, ctx.company));
  return {
    projects: [...new Map(rows.map((row) => [row.name, row])).values()],
  };
}

/** #775 phase B (FR-EXP-112, DD-EXP-16) — the ONLY writer of expense_account_map. Reads the account and the company
 *  (currency, supplier payable account) from ERPNext and applies the shared rule; a refusal writes nothing. */
async function saveExpenseAccount(body: ErpSetupBody, ctx: ErpSetupContext) {
  if (!isExpenseAccountKey(body.accountKey)) {
    throw new AppError("Choose an expense account key", "BAD_REQUEST");
  }
  const name = typeof body.erpAccount === "string" ? body.erpAccount.trim() : "";
  if (!name || name.length > 140) {
    throw new AppError("An ERP account is required", "BAD_REQUEST");
  }
  expenseArguments(body, ctx, name);
  let account: Record<string, unknown> | null = null;
  try {
    account = await getDoc(ctx.client, "Account", name) as Record<string, unknown>;
  } catch (err) {
    if (!(err instanceof ErpError && err.status === 404)) throw err;
  }
  const company = await getDoc(ctx.client, "Company", ctx.company) as Record<string, unknown>;
  const problem = expenseAccountProblem(
    body.accountKey,
    account ? ({ ...account, name } as ErpAccountFacts) : null,
    {
      company: ctx.company,
      companyCurrency: typeof company.default_currency === "string" ? company.default_currency : null,
      // The LIVE company's supplier payable account — the binding's stored copy can be stale (an accountant can
      // re-point it in ERPNext), and the sweep re-checks against the same live value before every posting.
      defaultPayableAccount: typeof company.default_payable_account === "string" && company.default_payable_account
        ? company.default_payable_account
        : null,
    },
  );
  if (problem) throw new AppError(problem, "config-rejected");
  await expenseRpc("write_expense_account_map", body, ctx, name);
  return { ok: true };
}

async function clearExpenseAccount(body: ErpSetupBody, ctx: ErpSetupContext) {
  await expenseRpc("write_expense_account_map", body, ctx, null);
  return { ok: true };
}

function refreshExpenseAccount() {
  return new AppError("Refresh the page before changing expense accounts", "BAD_REQUEST");
}

function expenseArguments(body: ErpSetupBody, ctx: ErpSetupContext, newAccount: string | null) {
  if (!isExpenseAccountKey(body.accountKey)) throw new AppError("Choose an expense account key", "BAD_REQUEST");
  if (body.expectedAccount === undefined || !body.operationId) throw refreshExpenseAccount();
  if (typeof body.operationId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.operationId)) {
    throw new AppError("A valid operation ID is required", "BAD_REQUEST");
  }
  if (body.expectedAccount !== null && (typeof body.expectedAccount !== "string" || !body.expectedAccount.trim() || body.expectedAccount.length > 140)) {
    throw new AppError("An observed account is required; refresh the page", "BAD_REQUEST");
  }
  if (body.expectedAccount === null && newAccount === null) throw new AppError("An observed account is required; refresh the page", "BAD_REQUEST");
  return { p_org_id: ctx.orgId, p_actor_id: ctx.actorId, p_operation_id: body.operationId, p_account_key: body.accountKey, p_expected_account: body.expectedAccount, p_new_account: newAccount };
}

async function expenseRpc(rpc: string, body: ErpSetupBody, ctx: ErpSetupContext, newAccount: string | null) {
  const { data, error } = await ctx.serviceClient.rpc(rpc, expenseArguments(body, ctx, newAccount));
  if (error?.code === "40001") throw new AppError("The expense account changed", "expense-account-changed");
  if (error?.code === "42501") throw new AppError("Active organisation Admin access is required", "FORBIDDEN");
  if (error?.code === "22023") {
    throw new AppError("Invalid or reused expense account request; refresh the page and try again", "BAD_REQUEST");
  }
  if (error) throw new AppError(error.message, error.code);
  if (data !== "committed" && !(rpc === "resolve_expense_account_map_operation" && data === "unknown")) {
    throw new AppError("Unexpected expense account operation result", "INTERNAL_ERROR");
  }
  return data;
}

async function resolveExpenseAccount(body: ErpSetupBody, ctx: ErpSetupContext) {
  if (body.erpAccount !== null && (typeof body.erpAccount !== "string" || !body.erpAccount.trim() || body.erpAccount.length > 140 || body.erpAccount !== body.erpAccount.trim())) {
    throw new AppError("The original ERP account is required", "BAD_REQUEST");
  }
  return { status: await expenseRpc("resolve_expense_account_map_operation", body, ctx, body.erpAccount) };
}
