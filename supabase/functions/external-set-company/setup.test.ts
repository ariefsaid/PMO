import { assertEquals } from "@std/assert";
import { handleSetCompanyRequest, setTestJwks } from "./index.ts";
import {
  createAuthedRequest,
  createJwtAuthority,
  createTestJwksResolver,
  erp,
  installEdgeEnv,
  jsonResponse,
  restCall,
  rpcCall,
  supabaseRpc,
  supabaseSelect,
  withFetchMock,
} from "../_shared/testing/edgeTestKit.ts";
import { EXPENSES_EMPLOYABLE } from "../../../pmo-portal/src/lib/adapterSeam/erpnext/expenseEnablement.ts";
const env = installEdgeEnv();
Deno.resolveDns = ((_hostname: string, recordType: string) => {
  if (recordType === 'A') return Promise.resolve(['8.8.8.8']);
  if (recordType === 'AAAA') return Promise.resolve(['2001:4860:4860::8888']);
  return Promise.reject(new Error('unexpected DNS query'));
}) as typeof Deno.resolveDns;
const authority = await createJwtAuthority(env.SUPABASE_URL);
setTestJwks(createTestJwksResolver(authority));
const binding = {
  secret_ref: "test-ref",
  status: "active",
  activated_at: "2026-10-01",
  version_major: 15,
  site_url: "https://erp.example.test",
  config: {
    company: "Example Company",
    project_map: { "project-1": "ERP-PROJECT-1" },
    default_payable_account: "Creditors - EX",
  },
};
function base(role = "Admin", active = true, featureEnabled = true) {
  return [
    supabaseSelect(
      "profiles",
      (call) =>
        jsonResponse(
          call.url.searchParams.get("select") === "org_id, role" ||
            call.url.searchParams.get("select") === "org_id,role"
            ? { org_id: "org-1", role }
            : [{ id: "admin-1" }, { id: "member-2" }, { id: "member-3" }],
        ),
    ),
    supabaseSelect("platform_operators", () => jsonResponse(null)),
    supabaseRpc(
      "actor_authorization_state",
      () => jsonResponse({ role, active }),
    ),
    supabaseRpc("service_feature_enabled", () => jsonResponse(featureEnabled)),
    supabaseSelect("external_org_bindings", () => jsonResponse(binding)),
    supabaseRpc(
      "read_vault_secret",
      () => jsonResponse("synthetic-key:synthetic-secret"),
    ),
    supabaseRpc("write_expense_account_map", () => jsonResponse("committed")),
    supabaseRpc("log_audit", (call) => {
      assertEquals(
        (call.bodyJson as Record<string, unknown>).p_entity_id,
        null,
      );
      return jsonResponse(null);
    }),
  ];
}
async function request(body: unknown) {
  return createAuthedRequest(
    "https://edge.example.test/setup",
    body,
    await authority.mintJwt({ sub: "admin-1" }),
  );
}
Deno.test("AC-SETUP-003 Admin saves validated ERP activity and receivable defaults through atomic config patch", async () => {
  await withFetchMock([
    ...base(),
    erp(
      "erp.example.test",
      "/api/resource/Activity%20Type/Execution",
      () => jsonResponse({ data: { name: "Execution", disabled: 0 } }),
    ),
    erp(
      "erp.example.test",
      "/api/resource/Account/Debtors%20-%20EX",
      () =>
        jsonResponse({
          data: {
            name: "Debtors - EX",
            company: "Example Company",
            account_type: "Receivable",
            is_group: 0,
            disabled: 0,
          },
        }),
    ),
    supabaseRpc("merge_external_org_binding_config", () => jsonResponse(null)),
  ], async ({ calls }) => {
    const response = await handleSetCompanyRequest(
      await request({
        tier: "erpnext",
        setupAction: "save-defaults",
        activityType: "Execution",
        receivableAccount: "Debtors - EX",
      }),
    );
    assertEquals(response.status, 200);
    assertEquals(
      rpcCall(calls, "merge_external_org_binding_config")[0]?.bodyJson,
      {
        p_org_id: "org-1",
        p_external_tier: "erpnext",
        p_patch: {
          default_activity_type: "Execution",
          default_receivable_account: "Debtors - EX",
        },
      },
    );
  });
});
Deno.test("FR-PLN-006 ERPNext company activation refuses before binding or ERP access while erp_sync is off", async () => {
  await withFetchMock(base("Admin", true, false), async ({ calls }) => {
    const response = await handleSetCompanyRequest(await request({ tier: "erpnext", companyId: "Example Company" }));
    assertEquals(response.status, 409);
    assertEquals((await response.json()).error, "feature_off");
    assertEquals(rpcCall(calls, "service_feature_enabled").length, 1);
    assertEquals(restCall(calls, "external_org_bindings", "GET").length, 0);
  });
});
Deno.test("AC-SETUP-002 / RF-049 readiness lists actionable configuration and counts only active time-entry participants", async () => {
  await withFetchMock([
    ...base("Admin", true, false),
    supabaseSelect("external_domain_ownership", (call) => {
      assertEquals(call.url.searchParams.get("org_id"), "eq.org-1");
      return jsonResponse([{ domain: "companies" }]);
    }),
    supabaseSelect("projects", (call) => {
      assertEquals(call.url.searchParams.get("org_id"), "eq.org-1");
      return jsonResponse([{ id: "project-1", name: "Linked" }, {
        id: "project-2",
        name: "Unmapped",
        code: "SYNTH-2",
        status: "Ongoing Project",
      }]);
    }),
    supabaseSelect("budget_category_account_map", () => jsonResponse([])),
    supabaseSelect("budget_line_items", () => jsonResponse([])),
    // The distinct, active, unlinked participants are counted in the database, scoped to the org.
    supabaseRpc("erp_setup_unlinked_participant_count", (call) => {
      assertEquals((call.bodyJson as { p_org_id: string }).p_org_id, "org-1");
      return jsonResponse(1);
    }),
  ], async ({ calls }) => {
    const response = await handleSetCompanyRequest(
      await request({ tier: "erpnext", setupAction: "readiness" }),
    );
    assertEquals(response.status, 200);
    assertEquals(rpcCall(calls, "service_feature_enabled").length, 0);
    const body = await response.json();
    assertEquals(body.domains, ["companies"]);
    assertEquals(body.unmappedProjects, [{
      id: "project-2",
      name: "Unmapped",
      code: "SYNTH-2",
    }]);
    assertEquals(body.defaults.default_receivable_account, null);
    assertEquals(body.budgetMappedCategories, []);
    assertEquals(body.unlinkedEmployeeCount, 1);
  });
});

Deno.test("AC-ECX-040 readiness maps all fiscal year states and handles malformed held data safely", async () => {
  const cases: Array<{
    stored: unknown;
    expected: unknown;
  }> = [
    {
      stored: { state: "ready", next: "2027", company: "Example Company" },
      expected: { state: "ready", next: "2027" },
    },
    {
      stored: { state: "not-due", company: "Example Company" },
      expected: { state: "not-due" },
    },
    {
      stored: { state: "needs-operator", reason: "missing-role", company: "Example Company" },
      expected: { state: "needs-operator", reason: "missing-role" },
    },
    {
      stored: { state: "needs-operator", reason: "no-current-year", company: "Example Company" },
      expected: { state: "needs-operator", reason: "no-current-year" },
    },
    {
      stored: { state: "needs-operator", reason: "disabled-year", year: "2027", company: "Example Company" },
      expected: { state: "needs-operator", reason: "disabled-year", year: "2027" },
    },
    {
      stored: { state: "needs-operator", reason: "held", intentId: "intent-123", company: "Example Company" },
      expected: { state: "needs-operator", reason: "held", intentId: "intent-123" },
    },
    {
      stored: { state: "needs-operator", reason: "held", company: "Example Company" },
      expected: { state: "needs-operator", reason: "held", intentId: "" },
    },
    {
      stored: { state: "refused", message: "User does not have access", company: "Example Company" },
      expected: { state: "refused", message: "User does not have access" },
    },
    {
      stored: { state: "refused", company: "Example Company" },
      expected: { state: "refused", message: null },
    },
    {
      stored: { state: "ready", next: "2027", company: "Other Company" },
      expected: null,
    },
    {
      stored: null,
      expected: null,
    },
    {
      stored: "not-an-object",
      expected: null,
    },
    {
      stored: ["array"],
      expected: null,
    },
    {
      stored: { state: "needs-operator", reason: "ambiguous-overlap", company: "Example Company" },
      expected: { state: "needs-operator", reason: "ambiguous-overlap" },
    },
    {
      stored: { state: "needs-operator", reason: "unknown-reason", company: "Example Company" },
      expected: { state: "needs-operator", reason: "review-settings" },
    },
    {
      stored: { state: "unknown-state", company: "Example Company" },
      expected: null,
    },
  ];

  for (const { stored, expected } of cases) {
    const currentBinding = {
      ...binding,
      config: { ...binding.config, fiscal_year: stored },
    };
    await withFetchMock([
      supabaseSelect("external_org_bindings", () => jsonResponse(currentBinding)),
      ...base("Admin", true, false),
      supabaseSelect("external_domain_ownership", () => jsonResponse([{ domain: "companies" }])),
      supabaseSelect("projects", () => jsonResponse([])),
      supabaseSelect("budget_category_account_map", () => jsonResponse([])),
      supabaseSelect("budget_line_items", () => jsonResponse([])),
      supabaseRpc("erp_setup_unlinked_participant_count", () => jsonResponse(0)),
    ], async () => {
      const response = await handleSetCompanyRequest(
        await request({ tier: "erpnext", setupAction: "readiness" }),
      );
      assertEquals(response.status, 200);
      const body = await response.json();
      assertEquals(body.fiscalYear, expected);
    });
  }
});

Deno.test("AC-S09-001 readiness proposes only own, unlinked reviewable projects", async () => {
  const reviewableStatuses = [
    "Won, Pending KoM",
    "Ongoing Project",
    "On Hold",
    "Close Out",
    "Internal Project",
  ];
  const stageRows = [
    ...reviewableStatuses.map((status, index) => ({
      id: `reviewable-${index + 1}`,
      name: `Reviewable ${index + 1}`,
      code: `SYNTH-D${index + 1}`,
      status,
      org_id: "org-1",
      archived_at: null,
    })),
    ...[
      "Leads",
      "PQ Submitted",
      "Quotation Submitted",
      "Tender Submitted",
      "Negotiation",
      "Loss Tender",
      "Declined",
    ].map((status, index) => ({
      id: `excluded-${index + 1}`,
      name: `Non-reviewable ${index + 1}`,
      code: `SYNTH-X${index + 1}`,
      status,
      org_id: "org-1",
      archived_at: null,
    })),
    {
      id: "archived-delivery",
      name: "Archived delivery",
      code: "SYNTH-ARCHIVED",
      status: "Ongoing Project",
      org_id: "org-1",
      archived_at: "2026-10-01T00:00:00Z",
    },
    {
      id: "foreign-delivery",
      name: "Foreign delivery",
      code: "SYNTH-FOREIGN",
      status: "Ongoing Project",
      org_id: "org-2",
      archived_at: null,
    },
    {
      id: "project-1",
      name: "Already linked",
      code: "SYNTH-LINKED",
      status: "Ongoing Project",
      org_id: "org-1",
      archived_at: null,
    },
  ];
  const acceptedBinding = {
    ...binding,
    config: {
      ...binding.config,
      project_map: { "project-1": "ERP-PROJECT-1" },
    },
  };

  await withFetchMock([
    ...base(),
    supabaseSelect("external_org_bindings", () =>
      jsonResponse(acceptedBinding)
    ),
    supabaseSelect("external_domain_ownership", () =>
      jsonResponse([{ domain: "companies" }])
    ),
    supabaseSelect("projects", (call) => {
      const selected = (call.url.searchParams.get("select") ?? "")
        .split(",");
      const orgFilter = call.url.searchParams.get("org_id");
      const archiveFilter = call.url.searchParams.get("archived_at");
      return jsonResponse(stageRows
        .filter((row) => orgFilter !== "eq.org-1" || row.org_id === "org-1")
        .filter((row) => archiveFilter !== "is.null" || row.archived_at === null)
        .map((row) =>
          Object.fromEntries(selected.map((column) => [column, row[column as keyof typeof row]]))
        ));
    }),
    supabaseSelect("budget_category_account_map", () => jsonResponse([])),
    supabaseSelect("budget_line_items", () => jsonResponse([])),
    supabaseRpc("erp_setup_unlinked_participant_count", () => jsonResponse(0)),
  ], async ({ calls }) => {
    const response = await handleSetCompanyRequest(
      await request({ tier: "erpnext", setupAction: "readiness" }),
    );
    assertEquals(response.status, 200);
    const body = await response.json();
    assertEquals(
      body.unmappedProjects.map((project: { id: string }) => project.id).sort(),
      ["reviewable-1", "reviewable-2", "reviewable-3", "reviewable-4", "reviewable-5"],
    );
    assertEquals(
      calls.filter((call) =>
        call.url.pathname === "/api/resource/Project" && call.method === "POST"
      ).length,
      0,
    );
  });
});
Deno.test("AC-S09-001 linking rechecks non-reviewable project stages before ERP reads or writes", async () => {
  const excludedStatuses = [
    "Leads",
    "PQ Submitted",
    "Quotation Submitted",
    "Tender Submitted",
    "Negotiation",
    "Loss Tender",
    "Declined",
  ];

  for (const status of excludedStatuses) {
    const project = {
      id: "project-stage",
      name: "Non-reviewable project",
      code: "SYNTH-EXCLUDED",
      status,
    };
    await withFetchMock([
      ...base(),
      supabaseSelect("projects", (call) => {
        const selected = (call.url.searchParams.get("select") ?? "")
          .split(",");
        return jsonResponse(
          Object.fromEntries(
            selected.map((column) => [column, project[column as keyof typeof project]]),
          ),
        );
      }),
      erp("erp.example.test", "/api/resource/Project/ERP-SELECTED", () =>
        jsonResponse({
          data: {
            name: "ERP-SELECTED",
            project_name: "Non-delivery project",
            company: "Example Company",
            is_active: "Yes",
          },
        })
      ),
      {
        label: "project-config-patch",
        method: "PATCH",
        pathname: "/rest/v1/external_org_bindings",
        response: () => jsonResponse([{ org_id: "org-1" }]),
      },
    ], async ({ calls }) => {
      const response = await handleSetCompanyRequest(
        await request({
          tier: "erpnext",
          setupAction: "link-project",
          projectId: project.id,
          erpProject: "ERP-SELECTED",
          expectedErpProject: null,
        }),
      );
      assertEquals(response.status, 422, status);
      assertEquals(
        calls.filter((call) => call.url.host === "erp.example.test").length,
        0,
        status,
      );
      assertEquals(
        calls.filter((call) => call.method === "PATCH").length,
        0,
        status,
      );
    });
  }
});
Deno.test("AC-S09-004 reviewed link confirms server identity with one atomic RPC", async () => {
  await withFetchMock([
    ...base(),
    supabaseSelect("projects", () =>
      jsonResponse({
        id: "project-2",
        name: "Example Delivery",
        code: "SYNTH-2",
        status: "Ongoing Project",
      })
    ),
    erp("erp.example.test", "/api/resource/Project/ERP-SELECTED", () =>
      jsonResponse({
        data: {
          name: "ERP-SELECTED",
          project_name: "Example Delivery",
          company: "Example Company",
          is_active: "Yes",
        },
      })
    ),
    supabaseRpc("confirm_erp_project_link", () => jsonResponse(true)),
  ], async ({ calls }) => {
    const response = await handleSetCompanyRequest(
      await request({
        tier: "erpnext",
        setupAction: "link-project",
        projectId: "project-2",
        erpProject: "ERP-SELECTED",
        expectedErpProject: null,
        orgId: "client-org-must-be-ignored",
      }),
    );
    assertEquals(response.status, 200);
    assertEquals((await response.json()).erpProject, "ERP-SELECTED");
    assertEquals(rpcCall(calls, "confirm_erp_project_link")[0]?.bodyJson, {
      p_org_id: "org-1",
      p_actor_id: "admin-1",
      p_project_id: "project-2",
      p_erp_project: "ERP-SELECTED",
      p_expected_config: binding.config,
      p_site_url: binding.site_url,
      p_expected_erp_project: null,
    });
    assertEquals(calls.filter((call) => call.method === "PATCH").length, 0);
  });
});

Deno.test("AC-S09-004 Internal Project reaches the reviewed-link RPC through the real handler", async () => {
  await withFetchMock([
    ...base(),
    supabaseSelect("projects", () =>
      jsonResponse({
        id: "project-internal",
        name: "Internal Operations",
        code: "SYNTH-INTERNAL",
        status: "Internal Project",
      })
    ),
    erp("erp.example.test", "/api/resource/Project/ERP-INTERNAL", () =>
      jsonResponse({
        data: {
          name: "ERP-INTERNAL",
          project_name: "Internal Operations",
          company: "Example Company",
          is_active: "Yes",
        },
      })
    ),
    supabaseRpc("confirm_erp_project_link", () => jsonResponse(true)),
  ], async ({ calls }) => {
    const response = await handleSetCompanyRequest(
      await request({
        tier: "erpnext",
        setupAction: "link-project",
        projectId: "project-internal",
        erpProject: "ERP-INTERNAL",
        expectedErpProject: null,
      }),
    );
    assertEquals(response.status, 200);
    assertEquals((await response.json()).erpProject, "ERP-INTERNAL");
    assertEquals(rpcCall(calls, "confirm_erp_project_link")[0]?.bodyJson, {
      p_org_id: "org-1",
      p_actor_id: "admin-1",
      p_project_id: "project-internal",
      p_erp_project: "ERP-INTERNAL",
      p_expected_config: binding.config,
      p_site_url: binding.site_url,
      p_expected_erp_project: null,
    });
    assertEquals(calls.filter((call) => call.method === "PATCH").length, 0);
  });
});
Deno.test("AC-S09-004 reviewed link requires an explicit expected prior identity", async () => {
  await withFetchMock([
    ...base(),
    supabaseSelect("projects", () =>
      jsonResponse({
        id: "project-2",
        name: "Example Delivery",
        code: "SYNTH-2",
        status: "Ongoing Project",
      })
    ),
  ], async ({ calls }) => {
    const response = await handleSetCompanyRequest(
      await request({
        tier: "erpnext",
        setupAction: "link-project",
        projectId: "project-2",
        erpProject: "ERP-SELECTED",
      }),
    );
    assertEquals(response.status, 400);
    assertEquals(calls.filter((call) => call.url.host === "erp.example.test").length, 0);
    assertEquals(rpcCall(calls, "confirm_erp_project_link").length, 0);
    assertEquals(calls.filter((call) => call.method === "PATCH").length, 0);
  });
});
Deno.test("AC-S09-004 reviewed link stops at four config-CAS attempts", async () => {
  let bindingReads = 0;
  let confirmations = 0;
  await withFetchMock([
    supabaseSelect("external_org_bindings", () => {
      bindingReads++;
      return jsonResponse(binding);
    }),
    ...base(),
    supabaseSelect("projects", () =>
      jsonResponse({
        id: "project-2",
        name: "Example Delivery",
        code: "SYNTH-2",
        status: "Ongoing Project",
      })
    ),
    erp("erp.example.test", "/api/resource/Project/ERP-SELECTED", () =>
      jsonResponse({
        data: {
          name: "ERP-SELECTED",
          project_name: "Example Delivery",
          company: "Example Company",
          is_active: "Yes",
        },
      })
    ),
    supabaseRpc("confirm_erp_project_link", () => {
      confirmations++;
      return jsonResponse(false);
    }),
  ], async ({ calls }) => {
    const response = await handleSetCompanyRequest(
      await request({
        tier: "erpnext",
        setupAction: "link-project",
        projectId: "project-2",
        erpProject: "ERP-SELECTED",
        expectedErpProject: null,
      }),
    );
    assertEquals(response.status, 422);
    assertEquals(confirmations, 4);
    assertEquals(bindingReads, 4);
    assertEquals(calls.filter((call) => call.method === "PATCH").length, 0);
  });
});
Deno.test("AC-S09-004 confirmation RPC errors fail without a fallback config write", async () => {
  await withFetchMock([
    ...base(),
    supabaseSelect("projects", () =>
      jsonResponse({
        id: "project-2",
        name: "Example Delivery",
        code: "SYNTH-2",
        status: "Ongoing Project",
      })
    ),
    erp("erp.example.test", "/api/resource/Project/ERP-SELECTED", () =>
      jsonResponse({
        data: {
          name: "ERP-SELECTED",
          project_name: "Example Delivery",
          company: "Example Company",
          is_active: "Yes",
        },
      })
    ),
    supabaseRpc("confirm_erp_project_link", () =>
      jsonResponse({ code: "23514", message: "synthetic audit failure" }, { status: 500 })
    ),
  ], async ({ calls }) => {
    const response = await handleSetCompanyRequest(
      await request({
        tier: "erpnext",
        setupAction: "link-project",
        projectId: "project-2",
        erpProject: "ERP-SELECTED",
        expectedErpProject: null,
      }),
    );
    assertEquals(response.status, 500);
    assertEquals(rpcCall(calls, "confirm_erp_project_link").length, 1);
    assertEquals(calls.filter((call) => call.method === "PATCH").length, 0);
  });
});
Deno.test("AC-SETUP-001 Admin links a real ERP Project with concurrent config preservation", async () => {
  let bindingReads = 0;
  let confirmations = 0;
  const concurrentConfig = {
    ...binding.config,
    project_map: {
      ...binding.config.project_map,
      "other-project": "ERP-OTHER",
    },
    default_activity_type: "Execution",
  };
  await withFetchMock([
    supabaseSelect(
      "external_org_bindings",
      () => {
        bindingReads++;
        return jsonResponse({
          ...binding,
          config: bindingReads > 1 ? concurrentConfig : binding.config,
        });
      },
    ),
    ...base(),
    supabaseSelect("projects", (call) => {
      assertEquals(call.url.searchParams.get("org_id"), "eq.org-1");
      assertEquals(call.url.searchParams.get("id"), "eq.project-2");
      return jsonResponse({
        id: "project-2",
        name: "Example Delivery",
        code: "SYNTH-2",
        status: "Ongoing Project",
      });
    }),
    erp(
      "erp.example.test",
      "/api/resource/Project/ERP-SELECTED",
      () =>
        jsonResponse({
          data: {
            name: "ERP-SELECTED",
            project_name: "Example Delivery",
            company: "Example Company",
            is_active: "Yes",
          },
        }),
    ),
    supabaseRpc("confirm_erp_project_link", (call) => {
      confirmations++;
      const args = call.bodyJson as Record<string, unknown>;
      assertEquals(args.p_org_id, "org-1");
      assertEquals(args.p_project_id, "project-2");
      assertEquals(args.p_erp_project, "ERP-SELECTED");
      assertEquals(args.p_expected_erp_project, null);
      assertEquals(args.p_expected_config, confirmations === 1 ? binding.config : concurrentConfig);
      return jsonResponse(confirmations > 1);
    }),
  ], async ({ calls }) => {
    const response = await handleSetCompanyRequest(
      await request({
        tier: "erpnext",
        setupAction: "link-project",
        projectId: "project-2",
        erpProject: "ERP-SELECTED",
        expectedErpProject: null,
      }),
    );
    assertEquals(response.status, 200);
    assertEquals((await response.json()).erpProject, "ERP-SELECTED");
    assertEquals(confirmations, 2);
    assertEquals(calls.filter((call) => call.method === "PATCH").length, 0);
  });
});
Deno.test("project link in another org refuses before any ERP or configuration write", async () => {
  await withFetchMock([
    ...base(),
    supabaseSelect("projects", () => jsonResponse(null)),
  ], async ({ calls }) => {
    const response = await handleSetCompanyRequest(
      await request({
        tier: "erpnext",
        setupAction: "link-project",
        projectId: "foreign-project",
        erpProject: "ERP-SELECTED",
        expectedErpProject: null,
      }),
    );
    assertEquals(response.status, 404);
    assertEquals(
      calls.filter((call) => call.url.host === "erp.example.test").length,
      0,
    );
    assertEquals(calls.filter((call) => call.method === "PATCH").length, 0);
  });
});
Deno.test("AC-SETUP-001 AC-003 #1325 ECA3-T10: project creation goes through the outbox send, never a direct POST, with the contractual title; the ERP identity is stored and a retry reuses the project", async () => {
  let created = false, posts = 0, blind = false;
  const outbox: Array<Record<string, unknown>> = [];
  const wanted = { project_name: "Contractual Delivery Title", company: "Example Company" };
  const found = { name: "PROJ-00042", ...wanted, is_active: "Yes" };
  const row = (call: { url: URL }) => outbox.find((r) => r.id === call.url.searchParams.get("id")?.replace("eq.", ""));
  await withFetchMock([
    ...base(),
    supabaseSelect("projects", (call) => {
      assertEquals(call.url.searchParams.get("select"), "id,name,code,status");
      // The fixture has a distinct alias, but the contractual boundary's requested projection excludes it.
      const project = {
        id: "project-2",
        name: "Contractual Delivery Title",
        short_name: "Delivery",
        code: "SYNTH-2",
        status: "Ongoing Project",
      };
      return jsonResponse({ id: project.id, name: project.name, code: project.code, status: project.status });
    }),
    erp("erp.example.test", "/api/resource/Project", (call) => {
      if (call.method === "POST") {
        posts++;
        created = true;
        assertEquals(call.bodyJson, wanted);
        return jsonResponse({ data: found });
      }
      const filters = JSON.parse(call.url.searchParams.get("filters")!);
      if (filters[1][0] === "name") {
        assertEquals(filters, [["company", "=", "Example Company"], ["name", "=", "SYNTH-2"]]);
        return jsonResponse({ data: [] });
      }
      assertEquals(filters, [["company", "=", "Example Company"], ["project_name", "=", "Contractual Delivery Title"]]);
      return jsonResponse({ data: created && !blind ? [found] : [] });
    }),
    // the money outbox, stateful: one row per (domain, record, key)
    supabaseSelect("external_command_outbox", (call) => {
      const q = call.url.searchParams;
      const r = outbox.find((x) => x.domain === q.get("domain")?.replace("eq.", "") && x.pmo_record_id === q.get("pmo_record_id")?.replace("eq.", "") &&
        x.idempotency_key === q.get("idempotency_key")?.replace("eq.", ""));
      return r ? jsonResponse(r, { headers: { "content-type": "application/vnd.pgrst.object+json" } }) : new Response("null", { status: 200, headers: { "content-type": "application/json" } });
    }),
    { label: "outbox-insert", method: "POST", pathname: "/rest/v1/external_command_outbox", response: (call) => {
      const b = call.bodyJson as Record<string, unknown>;
      assertEquals([b.org_id, b.domain, b.pmo_record_id, b.idempotency_key, b.external_tier, b.operation], ["org-1", "projects", "project-2", "seed:project:project-2", "erpnext", "create"]);
      const r = { id: "ob-1", domain: b.domain, pmo_record_id: b.pmo_record_id, idempotency_key: b.idempotency_key, state: "pending", external_record_id: null, canonical: null, claim_generation: 0, payload_digest: null };
      outbox.push(r);
      return jsonResponse(r, { headers: { "content-type": "application/vnd.pgrst.object+json" } });
    } },
    { label: "outbox-update", method: "PATCH", pathname: "/rest/v1/external_command_outbox", response: (call) => {
      Object.assign(row(call)!, call.bodyJson);
      return jsonResponse([{ id: "ob-1" }]);
    } },
    supabaseRpc("claim_outbox_for_commit", () => {
      Object.assign(outbox[0], { state: "committing", claim_generation: 1 });
      return jsonResponse(outbox[0]);
    }),
    supabaseRpc("record_outbox_ref", () => jsonResponse(1)),
    supabaseRpc("confirm_outbox", () => { outbox[0].state = "confirmed"; return jsonResponse(1); }),
    {
      label: "project-config-patch",
      method: "PATCH",
      pathname: "/rest/v1/external_org_bindings",
      response: (call) => {
        assertEquals(
          (call.bodyJson as { config: { project_map: unknown } }).config.project_map,
          { "project-1": "ERP-PROJECT-1", "project-2": "PROJ-00042" },
        );
        return jsonResponse([{ org_id: "org-1" }]);
      },
    },
  ], async ({ calls }) => {
    const ensure = async () => {
      const response = await handleSetCompanyRequest(
        await request({ tier: "erpnext", setupAction: "ensure-project", projectId: "project-2" }),
      );
      assertEquals(response.status, 200);
      assertEquals((await response.json()).erpProject, "PROJ-00042");
    };
    await ensure();
    assertEquals(posts, 1);
    assertEquals(outbox.map((r) => [r.idempotency_key, r.state]), [["seed:project:project-2", "confirmed"]]);
    assertEquals(rpcCall(calls, "record_outbox_ref").length, 0, "a project link is not an external_refs row");
    await ensure();                          // the ERP lookup finds the project: no outbox row, no POST
    blind = true;                            // the lookup misses (index lag): the confirmed outbox row is reused, still no POST
    await ensure();
    assertEquals(posts, 1);
    assertEquals(outbox.length, 1);
  });
});
// I4: what the outbox can answer for a project created from its own page is a classified answer in plain words, never a 500.
async function ensureAfterOutbox(opts: { existing?: Record<string, unknown>; inFlight?: boolean; reject?: boolean }) {
  const outbox: Array<Record<string, unknown>> = opts.existing ? [opts.existing] : [];
  return await withFetchMock([
    ...base(),
    supabaseSelect("projects", () => jsonResponse({ id: "project-2", name: "Contractual Delivery Title", code: "SYNTH-2", status: "Ongoing Project" })),
    erp("erp.example.test", "/api/resource/Project", (call) => {
      if (call.method === "POST") return opts.reject
        ? jsonResponse({ exception: "frappe.exceptions.ValidationError: Project name is not allowed", _server_messages: "[]" }, { status: 417 })
        : jsonResponse({ data: { name: "PROJ-1" } });
      return jsonResponse({ data: [] });
    }),
    supabaseSelect("external_command_outbox", () => outbox[0]
      ? jsonResponse(outbox[0], { headers: { "content-type": "application/vnd.pgrst.object+json" } })
      : new Response("null", { status: 200, headers: { "content-type": "application/json" } })),
    { label: "outbox-insert", method: "POST", pathname: "/rest/v1/external_command_outbox", response: (call) => {
      if (opts.inFlight) return jsonResponse({ code: "23505", message: 'duplicate key value violates unique constraint "external_command_outbox_one_inflight_per_record"', details: "" }, { status: 409 });
      const b = call.bodyJson as Record<string, unknown>;
      const r = { id: "ob-1", domain: b.domain, pmo_record_id: b.pmo_record_id, idempotency_key: b.idempotency_key, state: "pending", external_record_id: null, canonical: null, claim_generation: 0, payload_digest: null };
      outbox.push(r);
      return jsonResponse(r, { headers: { "content-type": "application/vnd.pgrst.object+json" } });
    } },
    { label: "outbox-update", method: "PATCH", pathname: "/rest/v1/external_command_outbox", response: (call) => { Object.assign(outbox[0], call.bodyJson); return jsonResponse([{ id: "ob-1" }]); } },
    supabaseRpc("claim_outbox_for_commit", () => { Object.assign(outbox[0], { state: "committing", claim_generation: 1 }); return jsonResponse(outbox[0]); }),
    supabaseRpc("record_connect_record_held", () => jsonResponse(null)),
  ], async ({ calls }) => {
    const response = await handleSetCompanyRequest(await request({ tier: "erpnext", setupAction: "ensure-project", projectId: "project-2" }));
    return { status: response.status, body: await response.json() as { error?: string; message?: string }, calls };
  });
}
Deno.test("I4 ensure-project: a send already in flight is a 409 in plain words, not a 500", async () => {
  const { status, body } = await ensureAfterOutbox({ inFlight: true });
  assertEquals([status, body.message], [409, "This project is already being created in the ERP. Try again in a minute."]);
});
Deno.test("I4 ensure-project: a held send is a 409 that points at the checklist and leaves the Admin a decision row", async () => {
  const { status, body, calls } = await ensureAfterOutbox({ existing: { id: "ob-0", domain: "projects", pmo_record_id: "project-2", idempotency_key: "seed:project:project-2", state: "held", external_record_id: null, canonical: null, claim_generation: 1, payload_digest: null } });
  assertEquals(status, 409);
  assertEquals(body.message, "We could not confirm whether the ERP created this project. An Admin can check it in the ERP and send it again from the setup checklist.");
  assertEquals(rpcCall(calls, "record_connect_record_held").map((c) => c.bodyJson), [{ p_org_id: "org-1", p_tier: "erpnext", p_kind: "project", p_pmo: "project-2", p_name: "Contractual Delivery Title" }]);
});
Deno.test("I4 ensure-project: an ERP refusal is a 422 with the ERP's reason, without its exception name", async () => {
  const { status, body } = await ensureAfterOutbox({ reject: true });
  assertEquals(status, 422);
  assertEquals(body.message, "The ERP refused this project: Project name is not allowed");
});
Deno.test("Project Manager may ensure a project but cannot edit Admin defaults or relink it", async () => {
  for (const setupAction of ["save-defaults", "link-project"]) {
    await withFetchMock(base("Project Manager"), async ({ calls }) => {
      const response = await handleSetCompanyRequest(
        await request({
          tier: "erpnext",
          setupAction,
          projectId: "project-2",
          erpProject: "ERP-SELECTED",
          activityType: "Execution",
          receivableAccount: "Debtors - EX",
        }),
      );
      assertEquals(response.status, 403);
      assertEquals(
        calls.filter((call) => call.url.host === "erp.example.test").length,
        0,
      );
    });
  }
  await withFetchMock([
    ...base("Project Manager"),
    supabaseSelect("projects", () =>
      jsonResponse({
        id: "project-2",
        name: "Example Delivery",
        code: "SYNTH-2",
      })),
    erp("erp.example.test", "/api/resource/Project", () =>
      jsonResponse({
        data: [{
          name: "ERP-FOUND",
          project_name: "Example Delivery",
          company: "Example Company",
          is_active: "Yes",
        }],
      })),
    {
      label: "project-config-patch",
      method: "PATCH",
      pathname: "/rest/v1/external_org_bindings",
      response: () => jsonResponse([{ org_id: "org-1" }]),
    },
  ], async () => {
    const response = await handleSetCompanyRequest(
      await request({
        tier: "erpnext",
        setupAction: "ensure-project",
        projectId: "project-2",
      }),
    );
    assertEquals(response.status, 200);
  });
});
Deno.test("disabled or other-company ERP account refuses with zero configuration writes", async () => {
  for (
    const account of [{
      name: "Debtors - EX",
      company: "Other Company",
      account_type: "Receivable",
      disabled: 0,
      is_group: 0,
    }, {
      name: "Debtors - EX",
      company: "Example Company",
      account_type: "Receivable",
      disabled: 1,
      is_group: 0,
    }]
  ) {
    await withFetchMock([
      ...base(),
      erp(
        "erp.example.test",
        "/api/resource/Activity%20Type/Execution",
        () => jsonResponse({ data: { name: "Execution" } }),
      ),
      erp(
        "erp.example.test",
        "/api/resource/Account/Debtors%20-%20EX",
        () => jsonResponse({ data: account }),
      ),
      supabaseRpc(
        "merge_external_org_binding_config",
        () => jsonResponse(null),
      ),
    ], async ({ calls }) => {
      const response = await handleSetCompanyRequest(
        await request({
          tier: "erpnext",
          setupAction: "save-defaults",
          activityType: "Execution",
          receivableAccount: "Debtors - EX",
        }),
      );
      assertEquals(response.status, 422);
      assertEquals(
        rpcCall(calls, "merge_external_org_binding_config").length,
        0,
      );
    });
  }
});
Deno.test("non-Admin and inactive Admin setup requests refuse before ERP reads or config writes", async () => {
  for (
    const [role, active] of [["Engineer", true], ["Finance", true], [
      "Admin",
      false,
    ]] as const
  ) {
    await withFetchMock(base(role, active), async ({ calls }) => {
      const response = await handleSetCompanyRequest(
        await request({
          tier: "erpnext",
          setupAction: "save-defaults",
          activityType: "Execution",
          receivableAccount: "Debtors - EX",
        }),
      );
      assertEquals(response.status, 403);
      assertEquals(
        calls.filter((call) => call.url.host === "erp.example.test").length,
        0,
      );
      assertEquals(
        rpcCall(calls, "merge_external_org_binding_config").length,
        0,
      );
    });
  }
});
Deno.test("a Project from another ERP Company refuses before any mapping write", async () => {
  await withFetchMock([
    ...base(),
    supabaseSelect(
      "projects",
      () => jsonResponse({
        id: "project-2",
        name: "Example Delivery",
        status: "Ongoing Project",
      }),
    ),
    erp(
      "erp.example.test",
      "/api/resource/Project/ERP-SELECTED",
      () =>
        jsonResponse({
          data: {
            name: "ERP-SELECTED",
            company: "Other Company",
            is_active: "Yes",
          },
        }),
    ),
    {
      label: "config-write",
      method: "PATCH",
      pathname: "/rest/v1/external_org_bindings",
      response: () => jsonResponse([{ org_id: "org-1" }]),
    },
  ], async ({ calls }) => {
    const response = await handleSetCompanyRequest(
      await request({
        tier: "erpnext",
        setupAction: "link-project",
        projectId: "project-2",
        erpProject: "ERP-SELECTED",
        expectedErpProject: null,
      }),
    );
    assertEquals(response.status, 422);
    assertEquals(calls.filter((call) => call.method === "PATCH").length, 0);
  });
});
Deno.test("ERP Project search uses both actual code and name within the configured Company", async () => {
  const searchedFields: string[] = [];
  await withFetchMock([
    ...base(),
    erp("erp.example.test", "/api/resource/Project", (call) => {
      const filters = JSON.parse(call.url.searchParams.get("filters")!);
      assertEquals(filters[0], ["company", "=", "Example Company"]);
      assertEquals(filters[1], ["is_active", "=", "Yes"]);
      searchedFields.push(filters[2][0]);
      return jsonResponse({
        data: [{
          name: "PROJ-00042",
          project_name: "Example Delivery",
          company: "Example Company",
          is_active: "Yes",
        }],
      });
    }),
  ], async () => {
    const response = await handleSetCompanyRequest(
      await request({
        tier: "erpnext",
        setupAction: "list-projects",
        query: "Example",
      }),
    );
    assertEquals(response.status, 200);
    assertEquals((await response.json()).projects, [{
      name: "PROJ-00042",
      project_name: "Example Delivery",
      company: "Example Company",
      is_active: "Yes",
    }]);
    assertEquals(searchedFields, ["name", "project_name"]);
  });
});
Deno.test("setup rejects malformed bodies and default values at the authenticated boundary", async () => {
  for (
    const body of [null, [], {
      tier: "erpnext",
      setupAction: "save-defaults",
      activityType: {},
      receivableAccount: "Debtors - EX",
    }]
  ) {
    await withFetchMock(base(), async () => {
      const response = await handleSetCompanyRequest(await request(body));
      assertEquals(response.status, 400);
    });
  }
});
Deno.test("default identity must come from enabled scalar ERP masters before any config write", async () => {
  await withFetchMock([
    ...base(),
    erp(
      "erp.example.test",
      "/api/resource/Activity%20Type/Execution",
      () => jsonResponse({ data: { disabled: 0 } }),
    ),
    erp(
      "erp.example.test",
      "/api/resource/Account/Debtors%20-%20EX",
      () =>
        jsonResponse({
          data: {
            name: "Debtors - EX",
            company: "Example Company",
            account_type: "Receivable",
            is_group: 0,
            disabled: 0,
          },
        }),
    ),
    supabaseRpc("merge_external_org_binding_config", () => jsonResponse(null)),
  ], async ({ calls }) => {
    const response = await handleSetCompanyRequest(
      await request({
        tier: "erpnext",
        setupAction: "save-defaults",
        activityType: "Execution",
        receivableAccount: "Debtors - EX",
      }),
    );
    assertEquals(response.status, 422);
    assertEquals(rpcCall(calls, "merge_external_org_binding_config").length, 0);
  });
});
Deno.test("Admin employs a supported ERP domain under the authenticated org and actor after its read probe", async () => {
  await withFetchMock([
    ...base(),
    ...["Timesheet", "Employee", "Activity Type"].map((doctype) =>
      erp(
        "erp.example.test",
        `/api/resource/${encodeURIComponent(doctype)}`,
        () => jsonResponse({ data: [] }),
      )
    ),
    supabaseRpc("admin_change_domain_ownership", () => jsonResponse(null)),
  ], async ({ calls }) => {
    const response = await handleSetCompanyRequest(
      await request({
        tier: "erpnext",
        setupAction: "employ-domain",
        domain: "timesheets",
        orgId: "foreign-org",
        actorId: "foreign-actor",
      }),
    );
    assertEquals(response.status, 200);
    assertEquals(rpcCall(calls, "admin_change_domain_ownership")[0]?.bodyJson, {
      p_org_id: "org-1",
      p_external_tier: "erpnext",
      p_domain: "timesheets",
      p_action: "employ",
      p_actor_id: "admin-1",
    });
  });
});
Deno.test("Admin party onboarding forwards only the authenticated org to the existing service handler", async () => {
  await withFetchMock([...base(), {
    label: "party-onboard",
    method: "POST",
    pathname: "/functions/v1/erpnext-onboard",
    response: (call) => {
      assertEquals(call.bodyJson, { orgId: "org-1" });
      return jsonResponse({ ok: true });
    },
  }], async () => {
    const response = await handleSetCompanyRequest(
      await request({
        tier: "erpnext",
        setupAction: "onboard-parties",
        orgId: "foreign-org",
      }),
    );
    assertEquals(response.status, 200);
  });
});
Deno.test("project ensure searches the PMO code before creating a new ERP Project", async () => {
  await withFetchMock([
    ...base(),
    supabaseSelect("projects", () =>
      jsonResponse({
        id: "project-2",
        name: "Renamed Delivery",
        code: "SYNTH-2",
      })),
    erp("erp.example.test", "/api/resource/Project", (call) => {
      assertEquals(call.method, "GET");
      const filters = JSON.parse(call.url.searchParams.get("filters")!);
      assertEquals(filters[0], ["company", "=", "Example Company"]);
      return jsonResponse({
        data: filters[1][0] === "name"
          ? [{
            name: "SYNTH-2",
            project_name: "Original Delivery",
            company: "Example Company",
            is_active: "Yes",
          }]
          : [],
      });
    }),
    {
      label: "project-config-patch",
      method: "PATCH",
      pathname: "/rest/v1/external_org_bindings",
      response: (call) => {
        assertEquals(
          (call.bodyJson as { config: { project_map: Record<string, string> } })
            .config.project_map["project-2"],
          "SYNTH-2",
        );
        return jsonResponse([{ org_id: "org-1" }]);
      },
    },
  ], async () => {
    const response = await handleSetCompanyRequest(
      await request({
        tier: "erpnext",
        setupAction: "ensure-project",
        projectId: "project-2",
      }),
    );
    assertEquals(response.status, 200);
    assertEquals((await response.json()).erpProject, "SYNTH-2");
  });
});
Deno.test("project ensure refuses to overwrite a mapping another admin saved for the same project after a lost write race", async () => {
  let bindingReads = 0;
  await withFetchMock([
    supabaseSelect("external_org_bindings", () => {
      bindingReads++;
      const project_map = bindingReads === 1 ? binding.config.project_map : { ...binding.config.project_map, "project-2": "REVIEWED-OTHER" };
      return jsonResponse({ ...binding, config: { ...binding.config, project_map } });
    }),

    ...base(),
    supabaseSelect("projects", () => jsonResponse({ id: "project-2", name: "Delivery", code: "SYNTH-2" })),
    erp("erp.example.test", "/api/resource/Project", (call) => {
      const filters = JSON.parse(call.url.searchParams.get("filters")!);
      return jsonResponse({
        data: filters[1][0] === "name"
          ? [{ name: "SYNTH-2", project_name: "Delivery", company: "Example Company", is_active: "Yes" }]
          : [],
      });
    }),
    { label: "lost-cas", method: "PATCH", pathname: "/rest/v1/external_org_bindings", response: () => jsonResponse([]) },
  ], async ({ calls }) => {
    const response = await handleSetCompanyRequest(
      await request({ tier: "erpnext", setupAction: "ensure-project", projectId: "project-2" }),
    );
    assertEquals(response.status, 422);
    assertEquals(calls.filter((call) => call.method === "PATCH").length, 1);
  });
});
Deno.test("an existing project mapping is checked against the active connected ERP Company before reuse", async () => {
  await withFetchMock([
    ...base(),
    supabaseSelect(
      "projects",
      () => jsonResponse({ id: "project-1", name: "Linked" }),
    ),
    erp(
      "erp.example.test",
      "/api/resource/Project/ERP-PROJECT-1",
      () =>
        jsonResponse({
          data: {
            name: "ERP-PROJECT-1",
            company: "Other Company",
            is_active: "Yes",
          },
        }),
    ),
  ], async ({ calls }) => {
    const response = await handleSetCompanyRequest(
      await request({
        tier: "erpnext",
        setupAction: "ensure-project",
        projectId: "project-1",
      }),
    );
    assertEquals(response.status, 422);
    assertEquals(calls.filter((call) => call.method === "PATCH").length, 0);
  });
});
Deno.test("project choices never expose a returned record outside the requested Company and active scope", async () => {
  await withFetchMock([
    ...base(),
    erp("erp.example.test", "/api/resource/Project", () =>
      jsonResponse({
        data: [{
          name: "OTHER",
          project_name: "Other",
          company: "Other Company",
          is_active: "Yes",
        }],
      })),
  ], async () => {
    const response = await handleSetCompanyRequest(
      await request({
        tier: "erpnext",
        setupAction: "list-projects",
        query: "",
      }),
    );
    assertEquals(response.status, 422);
  });
});
Deno.test("domain setup refuses unreadable masters and unsupported domains before ownership writes", async () => {
  for (const domain of ["timesheets", "tasks"]) {
    await withFetchMock([
      ...base(),
      ...["Timesheet", "Employee", "Activity Type"].map((doctype) =>
        erp(
          "erp.example.test",
          `/api/resource/${encodeURIComponent(doctype)}`,
          () => jsonResponse({ exc_type: "PermissionError" }, { status: 403 }),
        )
      ),
      supabaseRpc("admin_change_domain_ownership", () => jsonResponse(null)),
    ], async ({ calls }) => {
      const response = await handleSetCompanyRequest(
        await request({
          tier: "erpnext",
          setupAction: "employ-domain",
          domain,
        }),
      );
      assertEquals(response.status, domain === "timesheets" ? 422 : 400);
      assertEquals(rpcCall(calls, "admin_change_domain_ownership").length, 0);
    });
  }
});
Deno.test("project map persistence is bound to the ERP site used for the returned identity", async () => {
  let bindingReads = 0;
  await withFetchMock([
    supabaseSelect("external_org_bindings", () => {
      bindingReads++;
      return jsonResponse({
        ...binding,
        site_url: bindingReads > 1
          ? "https://another-erp.example.test"
          : binding.site_url,
      });
    }),
    ...base(),
    supabaseSelect(
      "projects",
      () => jsonResponse({
        id: "project-2",
        name: "Delivery",
        code: null,
        status: "Ongoing Project",
      }),
    ),
    erp(
      "erp.example.test",
      "/api/resource/Project/ERP-SELECTED",
      () =>
        jsonResponse({
          data: {
            name: "ERP-SELECTED",
            company: "Example Company",
            is_active: "Yes",
          },
        }),
    ),
    supabaseRpc("confirm_erp_project_link", () => jsonResponse(false)),
  ], async ({ calls }) => {
    const response = await handleSetCompanyRequest(
      await request({
        tier: "erpnext",
        setupAction: "link-project",
        projectId: "project-2",
        erpProject: "ERP-SELECTED",
        expectedErpProject: null,
      }),
    );
    assertEquals(response.status, 422);
    assertEquals(rpcCall(calls, "confirm_erp_project_link").length, 1);
    assertEquals(calls.filter((call) => call.method === "PATCH").length, 0);
  });
});

Deno.test("AC-BAM-007 readiness counts each category with a push account exactly once", async () => {
  await withFetchMock([
    ...base(),
    supabaseSelect("external_domain_ownership", () => jsonResponse([])),
    supabaseSelect("projects", () => jsonResponse([])),
    supabaseSelect("budget_category_account_map", () =>
      jsonResponse([
        { id: "m1", category: "Labor", erp_account: "Salary - EX", is_push_target: true },
        { id: "m2", category: "Labor", erp_account: "Allowances - EX", is_push_target: false },
        { id: "m3", category: "Materials", erp_account: "Materials - EX", is_push_target: false },
        { id: "m4", category: "Equipment", erp_account: "Equipment - EX", is_push_target: true },
      ])),
    supabaseSelect("budget_line_items", () => jsonResponse([])),
    supabaseRpc("erp_setup_unlinked_participant_count", () => jsonResponse(0)),
  ], async () => {
    const response = await handleSetCompanyRequest(
      await request({ tier: "erpnext", setupAction: "readiness" }),
    );
    assertEquals(response.status, 200);
    const body = await response.json();
    assertEquals(body.budgetMappedCategories, ["Labor", "Equipment"]);
    assertEquals(body.budgetUsedOptionalCategories, []);
  });
});

Deno.test("AC-TVC-002 readiness reports which split-out categories the org budgets in, scoped to the org", async () => {
  await withFetchMock([
    ...base(),
    supabaseSelect("external_domain_ownership", () => jsonResponse([])),
    supabaseSelect("projects", () => jsonResponse([])),
    supabaseSelect("budget_category_account_map", () => jsonResponse([])),
    supabaseSelect("budget_line_items", (call) => {
      assertEquals(call.url.searchParams.get("org_id"), "eq.org-1");
      assertEquals(call.url.searchParams.get("limit"), "1");
      return jsonResponse(call.url.searchParams.get("category") === "eq.Vehicle" ? [{ category: "Vehicle" }] : []);
    }),
    supabaseRpc("erp_setup_unlinked_participant_count", () => jsonResponse(0)),
  ], async ({ calls }) => {
    const response = await handleSetCompanyRequest(
      await request({ tier: "erpnext", setupAction: "readiness" }),
    );
    assertEquals(response.status, 200);
    const body = await response.json();
    assertEquals(body.budgetUsedOptionalCategories, ["Vehicle"]);
    assertEquals(
      calls.filter((call) => call.url.pathname.endsWith("/budget_line_items")).map((call) => call.url.searchParams.get("category")).sort(),
      ["eq.Travel & accommodation", "eq.Vehicle"],
    );
  });
});

// ── #775 phase B — the expense account map is written only through these validating actions (DD-EXP-16). ──
const ACCOUNT = (name: string, over: Record<string, unknown> = {}) =>
  jsonResponse({
    data: {
      name, company: "Example Company", root_type: "Liability", account_type: "Payable", is_group: 0, disabled: 0,
      account_currency: "IDR", ...over,
    },
  });
const companyRouteWith = (defaultPayable: string | null) =>
  erp("erp.example.test", "/api/resource/Company/Example%20Company",
    () => jsonResponse({ data: { name: "Example Company", default_currency: "IDR", default_payable_account: defaultPayable } }));
const companyRoute = companyRouteWith("Creditors - EX");
const mapWrite = (method: string) => ({
  label: `expense_account_map ${method}`, method, pathname: "/rest/v1/expense_account_map",
  response: () => (method === "POST" ? jsonResponse(null, { status: 201 }) : jsonResponse([{ account_key: "Meals" }])),
});

Deno.test("AC-EXP-120 an Admin cannot map the supplier payable account (Creditors) as employee payable", async () => {
  const result = await withFetchMock([
    ...base(), companyRoute, mapWrite("POST"),
    erp("erp.example.test", "/api/resource/Account/Creditors%20-%20EX", () => ACCOUNT("Creditors - EX")),
  ], async ({ calls }) => {
    const res = await handleSetCompanyRequest(await request({
      tier: "erpnext", setupAction: "save-expense-account-if-current", operationId: "12345678-1234-4234-8234-123456789abc", expectedAccount: null, accountKey: "employee_payable", erpAccount: "Creditors - EX",
    }));
    return { status: res.status, text: await res.text(), calls };
  });
  assertEquals(result.status, 422);
  assertEquals(result.text.includes("supplier payable"), true, result.text);
  assertEquals(restCall(result.calls, "expense_account_map").length, 0);
  assertEquals(rpcCall(result.calls, "log_audit").length, 0);
});

// The supplier payable account is what ERPNext's Company names NOW — the binding's stored copy can be stale.
Deno.test("AC-EXP-120 the Creditors refusal reads the live ERPNext company, not the stored binding config", async () => {
  const save = (account: string, company: ReturnType<typeof companyRouteWith>) =>
    withFetchMock([
      ...base(), company, mapWrite("POST"),
      erp("erp.example.test", `/api/resource/Account/${encodeURIComponent(account)}`, () => ACCOUNT(account)),
    ], async ({ calls }) => {
      const res = await handleSetCompanyRequest(await request({
        tier: "erpnext", setupAction: "save-expense-account-if-current", operationId: "12345678-1234-4234-8234-123456789abc", expectedAccount: null, accountKey: "employee_payable", erpAccount: account,
      }));
      return { status: res.status, text: await res.text(), calls };
    });
  // The stored config still says "Creditors - EX"; ERPNext's company now names another account.
  const repointed = await save("Supplier Payables - EX", companyRouteWith("Supplier Payables - EX"));
  assertEquals(repointed.status, 422, repointed.text);
  assertEquals(repointed.text.includes("supplier payable"), true, repointed.text);
  assertEquals(restCall(repointed.calls, "expense_account_map").length, 0);
  // A company that names no default payable account cannot confirm any employee payable account (fail closed).
  const unnamed = await save("Employee Payable - EX", companyRouteWith(null));
  assertEquals(unnamed.status, 422, unnamed.text);
  assertEquals(restCall(unnamed.calls, "expense_account_map").length, 0);
});

Deno.test("AC-EXP-120 an Admin cannot map an untyped advance account", async () => {
  const result = await withFetchMock([
    ...base(), companyRoute, mapWrite("POST"),
    erp("erp.example.test", "/api/resource/Account/Advances%20-%20EX", () => ACCOUNT("Advances - EX", { root_type: "Asset", account_type: "" })),
  ], async ({ calls }) => {
    const res = await handleSetCompanyRequest(await request({
      tier: "erpnext", setupAction: "save-expense-account-if-current", operationId: "12345678-1234-4234-8234-123456789abc", expectedAccount: null, accountKey: "employee_advance", erpAccount: "Advances - EX",
    }));
    return { status: res.status, text: await res.text(), calls };
  });
  assertEquals(result.status, 422, result.text);
  assertEquals(restCall(result.calls, "expense_account_map").length, 0);
});

Deno.test("AC-EXP-120 an account ERPNext does not have is refused, not saved", async () => {
  const result = await withFetchMock([
    ...base(), companyRoute, mapWrite("POST"),
    erp("erp.example.test", "/api/resource/Account/Ghost%20-%20EX", () => jsonResponse({ exc_type: "DoesNotExistError" }, { status: 404 })),
  ], async ({ calls }) => {
    const res = await handleSetCompanyRequest(await request({
      tier: "erpnext", setupAction: "save-expense-account-if-current", operationId: "12345678-1234-4234-8234-123456789abc", expectedAccount: null, accountKey: "Travel", erpAccount: "Ghost - EX",
    }));
    return { status: res.status, text: await res.text(), calls };
  });
  assertEquals(result.status, 422, result.text);
  assertEquals(result.text.includes("does not exist"), true, result.text);
  assertEquals(restCall(result.calls, "expense_account_map").length, 0);
});

Deno.test("AC-EXP-120 a valid account is inserted (trimmed) with the actor and audited", async () => {
  const result = await withFetchMock([
    ...base(), companyRoute, mapWrite("POST"),
    erp("erp.example.test", "/api/resource/Account/Employee%20Payable%20-%20EX", () => ACCOUNT("Employee Payable - EX")),
  ], async ({ calls }) => {
    const res = await handleSetCompanyRequest(await request({
      tier: "erpnext", setupAction: "save-expense-account-if-current", operationId: "12345678-1234-4234-8234-123456789abc", expectedAccount: null, accountKey: "employee_payable", erpAccount: " Employee Payable - EX ",
    }));
    return { status: res.status, text: await res.text(), calls };
  });
  assertEquals(result.status, 200, result.text);
  const row = rpcCall(result.calls, "write_expense_account_map")[0].bodyJson as Record<string, unknown>;
  assertEquals([row.p_org_id, row.p_account_key, row.p_new_account, row.p_actor_id], ["org-1", "employee_payable", "Employee Payable - EX", "admin-1"]);
  assertEquals(rpcCall(result.calls, "log_audit").length, 0);
});

Deno.test("AC-EXP-120 clear-expense-account-if-current deletes the key in this org and audits it", async () => {
  const result = await withFetchMock([...base(), mapWrite("DELETE")], async ({ calls }) => {
    const res = await handleSetCompanyRequest(await request({ tier: "erpnext", setupAction: "clear-expense-account-if-current", operationId: "12345678-1234-4234-8234-123456789abc", expectedAccount: "Original - EX", accountKey: "Meals" }));
    return { status: res.status, calls };
  });
  assertEquals(result.status, 200);
  const args = rpcCall(result.calls, "write_expense_account_map")[0].bodyJson as Record<string, unknown>;
  assertEquals([args.p_org_id, args.p_account_key, args.p_expected_account, args.p_new_account], ["org-1", "Meals", "Original - EX", null]);
});

Deno.test("AC-EXP-120 a Project Manager is refused; an unknown key or a blank account is a bad request", async () => {
  const pm = await withFetchMock([...base("Project Manager")], async () =>
    (await handleSetCompanyRequest(await request({ tier: "erpnext", setupAction: "save-expense-account-if-current", operationId: "12345678-1234-4234-8234-123456789abc", expectedAccount: null, accountKey: "Meals", erpAccount: "Meals - EX" }))).status);
  assertEquals(pm, 403);
  const bogus = await withFetchMock([...base()], async () =>
    (await handleSetCompanyRequest(await request({ tier: "erpnext", setupAction: "save-expense-account-if-current", operationId: "12345678-1234-4234-8234-123456789abc", expectedAccount: null, accountKey: "Bogus", erpAccount: "X" }))).status);
  assertEquals(bogus, 400);
  const blank = await withFetchMock([...base()], async () =>
    (await handleSetCompanyRequest(await request({ tier: "erpnext", setupAction: "save-expense-account-if-current", operationId: "12345678-1234-4234-8234-123456789abc", expectedAccount: null, accountKey: "Meals", erpAccount: "   " }))).status);
  assertEquals(blank, 400);
  const clearBogus = await withFetchMock([...base()], async () =>
    (await handleSetCompanyRequest(await request({ tier: "erpnext", setupAction: "clear-expense-account-if-current", operationId: "12345678-1234-4234-8234-123456789abc", expectedAccount: "Original - EX", accountKey: "Bogus" }))).status);
  assertEquals(clearBogus, 400);
});

// OD-EXP-PB-1 (2026-10-23): the single project direct-cost account is one more validated key (FR-EXP-112 expense rule).
Deno.test("AC-EXP-120 an Admin maps project_direct_cost to an Expense account; a Liability account is refused; it can be cleared", async () => {
  const save = (account: string, over: Record<string, unknown>) =>
    withFetchMock([
      ...base(), companyRoute, mapWrite("POST"),
      erp("erp.example.test", `/api/resource/Account/${encodeURIComponent(account)}`, () => ACCOUNT(account, over)),
    ], async ({ calls }) => {
      const res = await handleSetCompanyRequest(await request({
        tier: "erpnext", setupAction: "save-expense-account-if-current", operationId: "12345678-1234-4234-8234-123456789abc", expectedAccount: null, accountKey: "project_direct_cost", erpAccount: account,
      }));
      return { status: res.status, text: await res.text(), calls };
    });
  const ok = await save("Project Direct Cost - EX", { root_type: "Expense", account_type: "" });
  assertEquals(ok.status, 200, ok.text);
  const row = rpcCall(ok.calls, "write_expense_account_map")[0].bodyJson as Record<string, unknown>;
  assertEquals([row.p_org_id, row.p_account_key, row.p_new_account], ["org-1", "project_direct_cost", "Project Direct Cost - EX"]);

  const wrong = await save("Employee Payable - EX", {});
  assertEquals(wrong.status, 422, wrong.text);
  assertEquals(wrong.text.includes("must be an Expense account"), true, wrong.text);
  assertEquals(restCall(wrong.calls, "expense_account_map").length, 0);

  const cleared = await withFetchMock([...base(), mapWrite("DELETE")], async ({ calls }) => {
    const res = await handleSetCompanyRequest(await request({ tier: "erpnext", setupAction: "clear-expense-account-if-current", operationId: "12345678-1234-4234-8234-123456789abc", expectedAccount: "Original - EX", accountKey: "project_direct_cost" }));
    return { status: res.status, calls };
  });
  assertEquals(cleared.status, 200);
  assertEquals((rpcCall(cleared.calls, "write_expense_account_map")[0].bodyJson as Record<string, unknown>).p_account_key, "project_direct_cost");
});

Deno.test("pmo erp read actions are Admin-only: Executive, Project Manager and Finance are refused with 403", async () => {
  for (const role of ["Executive", "Project Manager", "Finance", "Engineer"]) {
    for (const setupAction of ["verify-links", "readiness", "list-projects"]) {
      const status = await withFetchMock([...base(role)], async () =>
        (await handleSetCompanyRequest(await request({ tier: "erpnext", setupAction }))).status);
      assertEquals(status, 403, `${role} ${setupAction}`);
    }
  }
});

async function verifyLinks(projects: unknown[], erpDoc: Record<string, unknown> | null) {
  const result = await withFetchMock([
    ...base(),
    supabaseSelect("projects", () => jsonResponse(projects)),
    erp("erp.example.test", "/api/resource/Project/ERP-PROJECT-1", () =>
      erpDoc ? jsonResponse({ data: erpDoc }) : jsonResponse({ message: "not found" }, { status: 404 })),
  ], async () => {
    const response = await handleSetCompanyRequest(await request({ tier: "erpnext", setupAction: "verify-links" }));
    return { status: response.status, body: await response.json() };
  });
  assertEquals(result.status, 200);
  return result.body as { checked: number; mismatches: Array<Record<string, unknown>> };
}
const erpProjectDoc = (over: Record<string, unknown> = {}) => ({
  name: "ERP-PROJECT-1", project_name: "PMO Project", company: "Example Company", is_active: "Yes", ...over,
});

Deno.test("pmo erp verify-links reports a mapped project valid when ERPNext auto-named it differently from the PMO code", async () => {
  // ensure-project creates by project_name and stores whatever key ERPNext allocates; the PMO code is not that key.
  const body = await verifyLinks([{ id: "project-1", name: "PMO Project", code: "CLIENT-77" }], erpProjectDoc());
  assertEquals(body, { checked: 1, mismatches: [] });
});

Deno.test("pmo erp verify-links still flags a mapped ERP project whose name, company or active state is wrong", async () => {
  const project = [{ id: "project-1", name: "PMO Project", code: "CLIENT-77" }];
  const named = await verifyLinks(project, erpProjectDoc({ project_name: "Different ERP Name" }));
  assertEquals(named.mismatches.map((m) => [m.reason, m.erp_project, m.erp_project_name]), [["name_mismatch", "ERP-PROJECT-1", "Different ERP Name"]]);
  const company = await verifyLinks(project, erpProjectDoc({ company: "Other Company" }));
  assertEquals(company.mismatches.map((m) => m.reason), ["missing_or_invalid_erp_project"]);
  const inactive = await verifyLinks(project, erpProjectDoc({ is_active: "No" }));
  assertEquals(inactive.mismatches.map((m) => m.reason), ["missing_or_invalid_erp_project"]);
  const missing = await verifyLinks(project, null);
  assertEquals(missing.mismatches.map((m) => m.reason), ["missing_or_invalid_erp_project"]);
  const renamed = await verifyLinks(project, erpProjectDoc({ name: "ERP-PROJECT-9" }));
  assertEquals(renamed.mismatches.map((m) => [m.reason, m.erp_project]), [["identity_changed", "ERP-PROJECT-9"]]);
});

Deno.test("pmo erp verify-links reports an ERP outage or refusal as a retryable failure, not as broken project links", async () => {
  for (const status of [500, 401, 403]) {
    const result = await withFetchMock([
      ...base(),
      supabaseSelect("projects", () => jsonResponse([{ id: "project-1", name: "PMO Project", code: "C-1" }])),
      erp("erp.example.test", "/api/resource/Project/ERP-PROJECT-1", () => jsonResponse({ message: "boom" }, { status })),
    ], async () => {
      const response = await handleSetCompanyRequest(await request({ tier: "erpnext", setupAction: "verify-links" }));
      return { status: response.status, body: await response.json() };
    });
    assertEquals(result.status >= 400, true, `status ${status}`);
    assertEquals(result.body.mismatches, undefined, `status ${status}`);
  }
});

Deno.test("pmo erp verify-links reports an ERP permission refusal as forbidden, not as unreachable", async () => {
  const result = await withFetchMock([
    ...base(),
    supabaseSelect("projects", () => jsonResponse([{ id: "project-1", name: "PMO Project", code: "C-1" }])),
    erp("erp.example.test", "/api/resource/Project/ERP-PROJECT-1", () => jsonResponse({ message: "no" }, { status: 403 })),
  ], async () => {
    const response = await handleSetCompanyRequest(await request({ tier: "erpnext", setupAction: "verify-links" }));
    return { status: response.status, text: await response.text() };
  });
  assertEquals(result.status, 403, result.text);
  assertEquals(result.text.includes("could not be reached"), false, result.text);
});

Deno.test("pmo erp verify-links stops calling the ERP once one check has failed", async () => {
  const ids = Array.from({ length: 30 }, (_, i) => `project-${i}`);
  const map = Object.fromEntries(ids.map((id, i) => [id, `ERP-${i}`]));
  const erpProjects = new Set<string>();
  const result = await withFetchMock([
    supabaseSelect("external_org_bindings", () => jsonResponse({ ...binding, config: { ...binding.config, project_map: map } })),
    ...base(),
    supabaseSelect("projects", () => jsonResponse(ids.map((id) => ({ id, name: `P ${id}`, code: null })))),
    { label: "erp-projects", host: "erp.example.test", pathname: /^\/api\/resource\/Project\/ERP-\d+$/, response: async (call) => {
      erpProjects.add(call.url.pathname);
      if (call.url.pathname.endsWith("/ERP-0")) return jsonResponse({ message: "no" }, { status: 403 });
      await new Promise((r) => setTimeout(r, 5));
      const name = decodeURIComponent(call.url.pathname.split("/").pop()!);
      return jsonResponse({ data: { name, project_name: `P project-${name.slice(4)}`, company: "Example Company", is_active: "Yes" } });
    } },
  ], async () => {
    const response = await handleSetCompanyRequest(await request({ tier: "erpnext", setupAction: "verify-links" }));
    await new Promise((r) => setTimeout(r, 50));
    return response.status;
  });
  assertEquals(result, 403);
  assertEquals(erpProjects.size <= 10, true, `projects checked ${erpProjects.size}`);
});

Deno.test("pmo erp verify-links checks mapped projects with bounded concurrency", async () => {
  const ids = Array.from({ length: 25 }, (_, i) => `project-${i}`);
  const map = Object.fromEntries(ids.map((id, i) => [id, `ERP-${i}`]));
  let inFlight = 0;
  let peak = 0;
  const result = await withFetchMock([
    supabaseSelect("external_org_bindings", () => jsonResponse({ ...binding, config: { ...binding.config, project_map: map } })),

    ...base(),
    supabaseSelect("projects", () => jsonResponse(ids.map((id) => ({ id, name: `P ${id}`, code: null })))),
    { label: "erp-projects", host: "erp.example.test", pathname: /^\/api\/resource\/Project\/ERP-\d+$/, response: async (call) => {
      inFlight++;
      peak = Math.max(peak, inFlight);
      await new Promise((r) => setTimeout(r, 5));
      inFlight--;
      const name = decodeURIComponent(call.url.pathname.split("/").pop()!);
      const id = ids[Number(name.slice(4))];
      return jsonResponse({ data: { name, project_name: `P ${id}`, company: "Example Company", is_active: "Yes" } });
    } },
  ], async () => {
    const response = await handleSetCompanyRequest(await request({ tier: "erpnext", setupAction: "verify-links" }));
    return { status: response.status, body: await response.json() };
  });
  assertEquals(result.status, 200);
  assertEquals(result.body, { checked: 25, mismatches: [] });
  assertEquals(peak > 1 && peak <= 5, true, `peak ${peak}`);
});

// ── #775 phase B — the `expenses` employ switch (FR-EXP-118, DD-EXP-22). It opens only with #901 (the release guard
// `EXPENSES_EMPLOYABLE`, bound to the shipped GL fetch by expenseEnablement.test.ts); until then it refuses cleanly.
Deno.test("AC-EXP-128 employ-domain expenses: refused before #901 with nothing probed or written; once open, probes then records", async () => {
  const result = await withFetchMock([
    ...base(),
    {
      label: "erp read probes", host: "erp.example.test", method: "GET", pathname: /^\/api\/resource\//,
      response: () => jsonResponse({ data: [] }),
    },
    supabaseRpc("admin_change_domain_ownership", () => jsonResponse(null)),
  ], async ({ calls }) => {
    const res = await handleSetCompanyRequest(await request({ tier: "erpnext", setupAction: "employ-domain", domain: "expenses" }));
    return { status: res.status, text: await res.text(), calls };
  });
  const probed = result.calls.filter((c) => c.url.host === "erp.example.test").map((c) => decodeURIComponent(c.url.pathname));
  if (!EXPENSES_EMPLOYABLE) {
    assertEquals(result.status, 422, result.text);
    assertEquals(result.text.includes("not available yet"), true, result.text);
    assertEquals(probed, []);
    assertEquals(rpcCall(result.calls, "admin_change_domain_ownership").length, 0);
    return;
  }
  assertEquals(result.status, 200, result.text);
  assertEquals((rpcCall(result.calls, "admin_change_domain_ownership")[0].bodyJson as Record<string, unknown>).p_domain, "expenses");
  for (const doctype of ["Journal Entry", "Payment Entry", "Employee"]) {
    assertEquals(probed.some((p) => p.includes(`/api/resource/${doctype}`)), true, `${doctype} was not probed`);
  }
});

Deno.test("AC-EXP-128 the other domains are unchanged by the expenses guard", async () => {
  const result = await withFetchMock([
    ...base(),
    {
      label: "erp read probes", host: "erp.example.test", method: "GET", pathname: /^\/api\/resource\//,
      response: () => jsonResponse({ data: [] }),
    },
    supabaseRpc("admin_change_domain_ownership", () => jsonResponse(null)),
  ], async ({ calls }) => {
    const res = await handleSetCompanyRequest(await request({ tier: "erpnext", setupAction: "employ-domain", domain: "timesheets" }));
    return { status: res.status, calls };
  });
  assertEquals(result.status, 200);
  assertEquals((rpcCall(result.calls, "admin_change_domain_ownership")[0].bodyJson as Record<string, unknown>).p_domain, "timesheets");
});

for (const method of ["DELETE", "PATCH", "POST"]) {
  Deno.test(`AC-EXP-120 concurrent ${method} refuses a changed mapping without auditing success`, async () => {
    const result = await withFetchMock([
      supabaseRpc("write_expense_account_map", () => jsonResponse({ code: "40001", message: "stale" }, { status: 409 })),
      ...base(), companyRoute,
      erp("erp.example.test", "/api/resource/Account/Employee%20Payable%20-%20EX", () => ACCOUNT("Employee Payable - EX")),
    ], async ({ calls }) => {
      const res = await handleSetCompanyRequest(await request({
        tier: "erpnext", setupAction: method === "DELETE" ? "clear-expense-account-if-current" : "save-expense-account-if-current",
        accountKey: "employee_payable", erpAccount: "Employee Payable - EX", operationId: "12345678-1234-4234-8234-123456789abc",
        expectedAccount: method === "POST" ? null : "Old & Co - EX",
      }));
      return { status: res.status, text: await res.text(), calls };
    });
    assertEquals(result.status, 409, result.text);
    assertEquals(result.text.includes("expense-account-changed"), true);
    assertEquals(rpcCall(result.calls, "log_audit").length, 0);
    const args = rpcCall(result.calls, "write_expense_account_map")[0].bodyJson as Record<string, unknown>;
    assertEquals(args.p_expected_account, method === "POST" ? null : "Old & Co - EX");
  });
}

Deno.test("AC-EXP-120 updating an observed account checks the prior name and audits the new one", async () => {
  const result = await withFetchMock([
    ...base(), companyRoute, { ...mapWrite("PATCH"), response: () => jsonResponse([{ account_key: "employee_payable" }]) },
    erp("erp.example.test", "/api/resource/Account/Employee%20Payable%20-%20EX", () => ACCOUNT("Employee Payable - EX")),
  ], async ({ calls }) => {
    const res = await handleSetCompanyRequest(await request({
      tier: "erpnext", setupAction: "save-expense-account-if-current", operationId: "12345678-1234-4234-8234-123456789abc", accountKey: "employee_payable",
      erpAccount: "Employee Payable - EX", expectedAccount: "Old - EX",
    }));
    return { status: res.status, calls };
  });
  assertEquals(result.status, 200);
  const args = rpcCall(result.calls, "write_expense_account_map")[0].bodyJson as Record<string, unknown>;
  assertEquals([args.p_expected_account, args.p_new_account], ["Old - EX", "Employee Payable - EX"]);
  assertEquals(rpcCall(result.calls, "log_audit").length, 0);
});

Deno.test("AC-EXP-120 clearing without an observed account cannot remove a mapping", async () => {
  for (const expectedAccount of [null, undefined, ""]) {
    await withFetchMock(base(), async ({ calls }) => {
      const res = await handleSetCompanyRequest(await request({
        tier: "erpnext", setupAction: "clear-expense-account-if-current", operationId: "12345678-1234-4234-8234-123456789abc", accountKey: "Meals", expectedAccount,
      }));
      assertEquals(res.status, 400);
      assertEquals(restCall(calls, "expense_account_map").length, 0);
      assertEquals(rpcCall(calls, "log_audit").length, 0);
    });
  }
});

const expenseOperationId = "12345678-1234-4234-8234-123456789abc";
Deno.test("expense writes use the atomic receipt RPC and resolution is read only", async () => {
  await withFetchMock([
    ...base(), companyRoute,
    erp("erp.example.test", "/api/resource/Account/Employee%20Payable%20-%20EX", () => ACCOUNT("Employee Payable - EX")),
    supabaseRpc("write_expense_account_map", () => jsonResponse("committed")),
    supabaseRpc("resolve_expense_account_map_operation", () => jsonResponse("committed")),
  ], async ({ calls }) => {
    const intent = { accountKey: "employee_payable", expectedAccount: null, erpAccount: "Employee Payable - EX", operationId: expenseOperationId };
    const write = await handleSetCompanyRequest(await request({ tier: "erpnext", setupAction: "save-expense-account-if-current", ...intent }));
    assertEquals(write.status, 200);
    assertEquals(await write.json(), { ok: true });
    assertEquals(rpcCall(calls, "write_expense_account_map")[0].bodyJson, { p_org_id: "org-1", p_actor_id: "admin-1", p_operation_id: expenseOperationId, p_account_key: intent.accountKey, p_expected_account: null, p_new_account: intent.erpAccount });
    const resolve = await handleSetCompanyRequest(await request({ tier: "erpnext", setupAction: "resolve-expense-account-operation", ...intent }));
    assertEquals(await resolve.json(), { status: "committed" });
    assertEquals(restCall(calls, "expense_account_map").length, 0);
    assertEquals(rpcCall(calls, "log_audit").length, 0);
  });
});
Deno.test("legacy expense actions require a refresh", async () => {
  for (const setupAction of ["save-expense-account", "clear-expense-account", "save-expense-account-if-current"]) {
    await withFetchMock(base(), async ({ calls }) => {
      const res = await handleSetCompanyRequest(await request({ tier: "erpnext", setupAction, accountKey: "Meals", erpAccount: "Meals - EX" }));
      assertEquals((await res.text()).toLowerCase().includes("refresh"), true);
      assertEquals(restCall(calls, "expense_account_map").length, 0);
    });
  }
});

Deno.test("expense resolution accepts a clear receipt and unknown without ERP reads or writes", async () => {
  await withFetchMock([
    supabaseRpc("resolve_expense_account_map_operation", () => jsonResponse("unknown")), ...base(),
  ], async ({ calls }) => {
    const res = await handleSetCompanyRequest(await request({ tier: "erpnext", setupAction: "resolve-expense-account-operation", accountKey: "Meals", expectedAccount: " Old - EX ", erpAccount: null, operationId: expenseOperationId }));
    assertEquals(await res.json(), { status: "unknown" });
    const args = rpcCall(calls, "resolve_expense_account_map_operation")[0].bodyJson as Record<string, unknown>;
    assertEquals([args.p_expected_account, args.p_new_account], [" Old - EX ", null]);
    assertEquals(rpcCall(calls, "write_expense_account_map").length, 0);
    assertEquals(restCall(calls, "expense_account_map").length, 0);
    assertEquals(calls.filter((c) => c.url.host === "erp.example.test").length, 0);
  });
});
Deno.test("expense operation identity and active Admin are required", async () => {
  for (const [role, active, operationId, status] of [["Admin", true, "invalid", 400], ["Admin", false, expenseOperationId, 403], ["Finance", true, expenseOperationId, 403]] as const) {
    await withFetchMock(base(role, active), async ({ calls }) => {
      const res = await handleSetCompanyRequest(await request({ tier: "erpnext", setupAction: "resolve-expense-account-operation", accountKey: "Meals", expectedAccount: "Old", erpAccount: null, operationId }));
      assertEquals(res.status, status);
      assertEquals(rpcCall(calls, "resolve_expense_account_map_operation").length, 0);
    });
  }
});

Deno.test("expense RPC refusals map 42501 to 403 FORBIDDEN and 22023 to 400 BAD_REQUEST with refresh guidance", async () => {
  const actions = [
    {
      setupAction: "save-expense-account-if-current",
      rpc: "write_expense_account_map",
      extra: { accountKey: "employee_payable", expectedAccount: null, erpAccount: "Employee Payable - EX" },
      erpMocks: [companyRoute, erp("erp.example.test", "/api/resource/Account/Employee%20Payable%20-%20EX", () => ACCOUNT("Employee Payable - EX"))],
    },
    {
      setupAction: "clear-expense-account-if-current",
      rpc: "write_expense_account_map",
      extra: { accountKey: "Meals", expectedAccount: "Old - EX" },
      erpMocks: [],
    },
    {
      setupAction: "resolve-expense-account-operation",
      rpc: "resolve_expense_account_map_operation",
      extra: { accountKey: "Meals", expectedAccount: "Old - EX", erpAccount: null },
      erpMocks: [],
    },
  ] as const;

  for (const action of actions) {
    await withFetchMock([
      supabaseRpc(action.rpc, () => jsonResponse({ code: "42501", message: "active organisation Admin required" }, { status: 403 })),
      ...base(),
      ...action.erpMocks,
    ], async ({ calls }) => {
      const res = await handleSetCompanyRequest(await request({ tier: "erpnext", setupAction: action.setupAction, operationId: expenseOperationId, ...action.extra }));
      const body = await res.json();
      assertEquals(res.status, 403, `${action.setupAction} 42501: ${JSON.stringify(body)}`);
      assertEquals(body.error, "FORBIDDEN");
      assertEquals(rpcCall(calls, action.rpc).length, 1);
      assertEquals(restCall(calls, "expense_account_map").length, 0);
      assertEquals(rpcCall(calls, "log_audit").length, 0);
    });

    await withFetchMock([
      supabaseRpc(action.rpc, () => jsonResponse({ code: "22023", message: "operation ID already used for another request" }, { status: 400 })),
      ...base(),
      ...action.erpMocks,
    ], async ({ calls }) => {
      const res = await handleSetCompanyRequest(await request({ tier: "erpnext", setupAction: action.setupAction, operationId: expenseOperationId, ...action.extra }));
      const body = await res.json();
      assertEquals(res.status, 400, `${action.setupAction} 22023: ${JSON.stringify(body)}`);
      assertEquals(body.error, "BAD_REQUEST");
      assertEquals(String(body.message).toLowerCase().includes("refresh"), true, body.message);
      assertEquals(rpcCall(calls, action.rpc).length, 1);
      assertEquals(restCall(calls, "expense_account_map").length, 0);
      assertEquals(rpcCall(calls, "log_audit").length, 0);
    });
  }
});

Deno.test("expense RPC conflict on resolve and unexpected failures fail closed without direct writes", async () => {
  await withFetchMock([
    supabaseRpc("resolve_expense_account_map_operation", () => jsonResponse({ code: "40001", message: "stale" }, { status: 409 })),
    ...base(),
  ], async ({ calls }) => {
    const res = await handleSetCompanyRequest(await request({
      tier: "erpnext",
      setupAction: "resolve-expense-account-operation",
      accountKey: "Meals",
      expectedAccount: "Old - EX",
      erpAccount: null,
      operationId: expenseOperationId,
    }));
    const body = await res.json();
    assertEquals(res.status, 409);
    assertEquals(body.error, "expense-account-changed");
    assertEquals(restCall(calls, "expense_account_map").length, 0);
    assertEquals(rpcCall(calls, "log_audit").length, 0);
  });

  await withFetchMock([
    supabaseRpc("write_expense_account_map", () => jsonResponse({ code: "23505", message: "unexpected unique violation" }, { status: 500 })),
    ...base(),
    companyRoute,
    erp("erp.example.test", "/api/resource/Account/Employee%20Payable%20-%20EX", () => ACCOUNT("Employee Payable - EX")),
  ], async ({ calls }) => {
    const res = await handleSetCompanyRequest(await request({
      tier: "erpnext",
      setupAction: "save-expense-account-if-current",
      accountKey: "employee_payable",
      expectedAccount: null,
      erpAccount: "Employee Payable - EX",
      operationId: expenseOperationId,
    }));
    const body = await res.json();
    assertEquals(res.status, 500);
    assertEquals(body.error, "23505");
    assertEquals(restCall(calls, "expense_account_map").length, 0);
    assertEquals(rpcCall(calls, "log_audit").length, 0);
  });

  await withFetchMock([
    supabaseRpc("resolve_expense_account_map_operation", () => jsonResponse("unexpected")),
    ...base(),
  ], async ({ calls }) => {
    const res = await handleSetCompanyRequest(await request({
      tier: "erpnext",
      setupAction: "resolve-expense-account-operation",
      accountKey: "Meals",
      expectedAccount: "Old - EX",
      erpAccount: null,
      operationId: expenseOperationId,
    }));
    const body = await res.json();
    assertEquals(res.status, 500);
    assertEquals(body.error, "INTERNAL_ERROR");
    assertEquals(restCall(calls, "expense_account_map").length, 0);
    assertEquals(rpcCall(calls, "log_audit").length, 0);
  });
});

Deno.test("legacy expense actions fail closed with HTTP 400 BAD_REQUEST and refresh guidance", async () => {
  for (const setupAction of ["save-expense-account", "clear-expense-account"]) {
    await withFetchMock(base(), async ({ calls }) => {
      const res = await handleSetCompanyRequest(await request({
        tier: "erpnext",
        setupAction,
        accountKey: "Meals",
        erpAccount: "Meals - EX",
      }));
      const body = await res.json();
      assertEquals(res.status, 400, setupAction);
      assertEquals(body.error, "BAD_REQUEST", setupAction);
      assertEquals(String(body.message).toLowerCase().includes("refresh"), true, body.message);
      assertEquals(rpcCall(calls, "write_expense_account_map").length, 0);
      assertEquals(rpcCall(calls, "resolve_expense_account_map_operation").length, 0);
      assertEquals(restCall(calls, "expense_account_map").length, 0);
      assertEquals(rpcCall(calls, "log_audit").length, 0);
      assertEquals(calls.filter((c) => c.url.host === "erp.example.test").length, 0);
    });
  }
});
