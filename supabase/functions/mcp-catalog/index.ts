import { findAction } from "../agent-chat/catalog/findAction.ts";
import { serveWithErrorReporting } from "../_shared/serveWithErrorReporting.ts";
import { actAction } from "../agent-chat/actAction.ts";
import { getPermissionCheck } from "../agent-chat/confirmedAction.ts";
import { agentCan } from "../agent-chat/agentCan.ts";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { readAction } from "../agent-chat/readAction.ts";
import { wrapUntrustedToolResult } from "../agent-chat/untrustedEnvelope.ts";
import { loadOrgFeatureSwitches } from "../agent-chat/featureResolution.ts";
import type { DeputyContext } from "../../../pmo-portal/src/lib/agent/runtime/port.ts";
import { CATALOG } from "../agent-chat/catalog/catalog.generated.ts";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";
import { bearerToken, verifyCallerJwt, jwksFromUrl, type JwksResolver } from "../../../pmo-portal/src/lib/auth/verifyCallerJwt.ts";

let jwks: JwksResolver | undefined;

const outsideActions = new Set(["create_task", "update_task_status", "create_meeting", "create_phase", "log_crm_activity"]);

export function isOutsideAction(name: string, entries: readonly { name: string }[]): boolean {
  return outsideActions.has(name) && entries.some(action => action.name === name);
}

export async function createProposal(client: SupabaseClient, value: unknown): Promise<string> {
  const { data: thread, error: threadError } = await client.from("agent_threads").insert({ title: "External assistant proposal" }).select("id").single();
  if (threadError || !thread?.id) throw new Error("Unable to record proposal");
  const id = crypto.randomUUID();
  const { error: runError } = await client.from("agent_runs").insert({ id, thread_id: thread.id, title: "External assistant proposal", status: "needs-approval" });
  if (runError) throw new Error("Unable to record proposal");
  const { error } = await client.from("agent_events").insert({ run_id: id, seq: 0, type: "status", payload: value });
  if (error) throw new Error("Unable to record proposal");
  return id;
}

export async function claimProposal(client: SupabaseClient, proposalId: string, userId: string): Promise<unknown | null> {
  const { data, error } = await client.from("agent_events").select("owner_id,created_at,payload").eq("run_id", proposalId).eq("seq", 0).single();
  if (error || !data || data.owner_id !== userId) return null;
  const age = Date.now() - Date.parse(data.created_at);
  if (!Number.isFinite(age) || age < 0 || age > 5 * 60 * 1000) return null;
  const { error: claimError } = await client.from("agent_events").insert({ run_id: proposalId, seq: 1, type: "status", payload: { event: "confirmed" } });
  return claimError ? null : data.payload;
}

export async function handleMcpCatalogRequest(req: Request): Promise<Response> {
  const token = bearerToken(req.headers.get("Authorization"));
  if (!token) return unauthorized();
  const url = (Deno.env.get("SUPABASE_URL") ?? "").replace(/\/$/, "");
  let userId: string;
  try {
    jwks ??= jwksFromUrl(`${url}/auth/v1/.well-known/jwks.json`);
    userId = (await verifyCallerJwt(token, jwks, { issuer: Deno.env.get("EDGE_JWT_ISSUER") ?? `${url}/auth/v1`, audience: "authenticated", algorithms: ["ES256"] })).sub;
  } catch { return unauthorized(); }
  const client = createClient(url, Deno.env.get("SUPABASE_ANON_KEY") ?? "", {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  async function context(): Promise<DeputyContext> {
    const { data, error } = await client.from("profiles").select("org_id, role").eq("id", userId).single();
    if (error || !data || typeof data.org_id !== "string") throw new Error("Unable to resolve caller profile");
    return { jwt: token!, userId, orgId: data.org_id, role: data.role, supabase: client as unknown as DeputyContext["supabase"], featureSwitches: await loadOrgFeatureSwitches(client) };
  }
  const server = new McpServer({ name: "pmo-catalog", version: "1.0.0" });
  server.registerTool("find", { inputSchema: { query: z.string().min(1).max(200), kind: z.enum(["record", "action", "guide"]).optional(), limit: z.number().int().min(1).max(8).optional() } }, async (input: unknown) => {
    try {
      const result = await findAction.run(input, await context());
      return enveloped(result);
    } catch { return failure("Unable to search the catalog."); }
  });
  server.registerTool("read", { inputSchema: {
    entity: z.string().max(64), columns: z.array(z.string()).optional(),
    filter: z.array(z.object({ column: z.string(), op: z.enum(["eq", "in", "neq", "lt", "lte", "gt", "gte"]), value: z.unknown() }).strict()).min(1).max(3).optional(),
    order_by: z.object({ column: z.string(), direction: z.enum(["asc", "desc"]) }).strict().optional(),
    group_by: z.string().optional(), sum: z.string().optional(), limit: z.number().int().min(1).max(50).optional(), as: z.literal("table").optional(),
  } }, async (input: unknown) => {
    try {
      const result = await readAction.run(input, await context());
      const failed = !!result && typeof result === "object" && "error" in result;
      return enveloped(result, failed);
    } catch { return { content: [{ type: "text" as const, text: "Unable to read records." }], isError: true }; }
  });
  server.registerTool("act", { inputSchema: { name: z.string(), args: z.record(z.string(), z.unknown()) } }, async (input: { name: string; args: Record<string, unknown> }) => {
    if (!isOutsideAction(input.name, CATALOG.actions)) return failure("Use the app for this action.");
    try {
      const prepared = await actAction.prepare!(input, await context());
      if (!prepared.ok) return failure(JSON.stringify(prepared.error));
      const proposal_id = await createProposal(client, prepared.value);
      return enveloped({ proposal_id, summary: prepared.summary });
    } catch { return failure("Unable to prepare this action."); }
  });
  server.registerTool("confirm_act", { inputSchema: { proposal_id: z.string() } }, async ({ proposal_id }: { proposal_id: string }) => {
    try {
      const ctx = await context();
      const payload = await claimProposal(client, proposal_id, userId);
      if (!payload) return failure("Proposal unavailable or expired.");
      const validated = actAction.validatePrepared!(payload);
      if (!validated.ok) return failure("Proposal unavailable or expired.");
      const value = validated.value as { name: string; args: Record<string, unknown> };
      if (!isOutsideAction(value.name, CATALOG.actions)) return failure("Use the app for this action.");
      const permission = getPermissionCheck("act", value);
      if (permission && !agentCan(permission.action, permission.entity, { realRole: ctx.role ?? null })) return failure("Action unavailable.");
      const result = await actAction.run(value, { ...ctx, approvalId: proposal_id });
      const failed = !!result && typeof result === "object" && ("error" in result || "refused" in result);
      return enveloped(result, failed);
    } catch { return failure("Unable to confirm this action."); }
  });
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  try { return await transport.handleRequest(req); } finally { await server.close(); }
}

/** Every result that can carry record text goes out inside the untrusted-data envelope agent-chat uses. */
function enveloped(result: unknown, failed = false) {
  return { content: [{ type: "text" as const, text: wrapUntrustedToolResult(result) }], ...(failed ? { isError: true } : {}) };
}

function failure(message: string) { return { content: [{ type: "text" as const, text: message }], isError: true }; }

function unauthorized(): Response {
  return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32000, message: "Unauthorized" } }, { status: 401, headers: { "WWW-Authenticate": "Bearer" } });
}

if (import.meta.main) serveWithErrorReporting("mcp-catalog", handleMcpCatalogRequest);
