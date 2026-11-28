import { handleMcpCatalogRequest, isOutsideAction, claimProposal, createProposal } from "./index.ts";

Deno.test("missing bearer is refused", async () => {
  const response = await handleMcpCatalogRequest(new Request("http://localhost/mcp", { method: "POST" }));
  if (response.status !== 401) throw new Error(`expected 401, got ${response.status}`);
});

import { UNTRUSTED_RESULT_NOTICE } from "../agent-chat/untrustedEnvelope.ts";
import { generateKeyPair, exportJWK, SignJWT } from "jose";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

Deno.test("authenticated client discovers catalog tools", async () => {
  Deno.env.set("SUPABASE_URL", "http://localhost");
  Deno.env.set("SUPABASE_ANON_KEY", "test-key");
  const { publicKey, privateKey } = await generateKeyPair("ES256", { extractable: true });
  const key = { ...(await exportJWK(publicKey)), kid: "test", alg: "ES256" };
  const token = await new SignJWT({}).setProtectedHeader({ alg: "ES256", kid: "test" }).setSubject("user").setIssuer("http://localhost/auth/v1").setAudience("authenticated").setExpirationTime("5m").sign(privateKey);
  const otherToken = await new SignJWT({}).setProtectedHeader({ alg: "ES256", kid: "test" }).setSubject("other").setIssuer("http://localhost/auth/v1").setAudience("authenticated").setExpirationTime("5m").sign(privateKey);
  const original = globalThis.fetch;
  let proposal: unknown;
  let claimed = false;
  let businessWrites = 0;
  globalThis.fetch = async (input, init) => {
    const req = new Request(input, init);
    if (req.url.endsWith("/.well-known/jwks.json")) return Response.json({ keys: [key] });
    if (req.url.includes("/rest/v1/")) {
      if (![ `Bearer ${token}`, `Bearer ${otherToken}` ].includes(req.headers.get("authorization") ?? "")) throw new Error("caller token not forwarded");
      if (req.url.includes("/agent_threads")) return Response.json({ id: "thread" });
      if (req.url.includes("/agent_runs")) return new Response(null, { status: 201 });
      if (req.url.includes("/agent_events")) {
        if (req.method === "GET") return Response.json({ owner_id: "user", created_at: new Date().toISOString(), payload: proposal });
        const body = await req.json();
        if (body.seq === 0) { proposal = body.payload; return new Response(null, { status: 201 }); }
        if (claimed) return Response.json({ message: "duplicate" }, { status: 409 });
        claimed = true; return new Response(null, { status: 201 });
      }
      if (req.url.includes("/tasks") && req.method === "PATCH") { businessWrites++; return Response.json([{ id: "123e4567-e89b-42d3-a456-426614174000", status: "Done" }]); }
      if (req.url.includes("/profiles")) return Response.json({ org_id: "org", role: "Admin" });
      if (req.url.includes("/rpc/")) return Response.json([]);
      if (req.url.includes("/projects")) return Response.json([{ id: "visible" }]);
      throw new Error(`unexpected database request: ${req.url}`);
    }
    return await handleMcpCatalogRequest(req);
  };
  const rejected = await handleMcpCatalogRequest(new Request("http://localhost/mcp", { method: "POST", headers: { Authorization: `Bearer ${token}invalid` } }));
  if (rejected.status !== 401) throw new Error("invalid bearer must be refused");
  const client = new Client({ name: "test", version: "1" });
  try {
    await client.connect(new StreamableHTTPClientTransport(new URL("http://localhost/mcp"), { requestInit: { headers: { Authorization: `Bearer ${token}` } }, fetch: globalThis.fetch }));
    const tools = (await client.listTools()).tools;
    const read = tools.find((t: { name: string }) => t.name === "read");
    for (const field of ["columns", "filter", "order_by", "group_by", "sum", "limit", "as"]) {
      if (!(field in (read?.inputSchema.properties ?? {}))) throw new Error(`missing read field ${field}`);
    }
    const names = tools.map((t: { name: string }) => t.name).sort();
    if (names.join(",") !== "act,confirm_act,find,read") throw new Error(`unexpected tools: ${names}`);
    const missing = await client.callTool({ name: "read", arguments: { entity: "not_an_entity" } });
    if (!missing.isError) throw new Error("read errors must be marked for the client");
    const found = await client.callTool({ name: "find", arguments: { query: "projects", kind: "record" } });
    if (found.isError || !JSON.stringify(found.content).includes("projects")) throw new Error("find must return catalog matches");
    if (JSON.parse((found.content as { text: string }[])[0].text).untrusted_record_data !== true) throw new Error("find results carry the untrusted-data envelope");
    const result = await client.callTool({ name: "read", arguments: { entity: "projects", columns: ["id"] } });
    if (result.isError || !JSON.stringify(result.content).includes("visible")) throw new Error("read did not return caller-visible rows");
    const readBody = JSON.parse((result.content as { text: string }[])[0].text);
    if (readBody.untrusted_record_data !== true || readBody.notice !== UNTRUSTED_RESULT_NOTICE || !JSON.stringify(readBody.result).includes("visible")) throw new Error("read results carry the untrusted-data envelope");
    const closed = await client.callTool({ name: "act", arguments: { name: "draft_invoice", args: {} } });
    if (!closed.isError || !JSON.stringify(closed.content).includes("app")) throw new Error("closed action must direct the caller to the app");
    const proposed = await client.callTool({ name: "act", arguments: { name: "update_task_status", args: { taskId: "123e4567-e89b-42d3-a456-426614174000", status: "Done" } } });
    const content = proposed.content as { type: string; text: string }[];
    const proposedBody = JSON.parse(content[0].text);
    if (proposedBody.untrusted_record_data !== true) throw new Error("act proposals carry the untrusted-data envelope");
    const id = proposedBody.result.proposal_id;
    if (!id || businessWrites !== 0) throw new Error("act must propose without writing");
    const other = new Client({ name: "other", version: "1" });
    try {
      await other.connect(new StreamableHTTPClientTransport(new URL("http://localhost/mcp"), { requestInit: { headers: { Authorization: `Bearer ${otherToken}` } }, fetch: globalThis.fetch }));
      const refused = await other.callTool({ name: "confirm_act", arguments: { proposal_id: id } });
      if (!refused.isError || businessWrites !== 0) throw new Error("another user must not confirm");
    } finally { await other.close(); }
    const confirmed = await client.callTool({ name: "confirm_act", arguments: { proposal_id: id } });
    if (confirmed.isError || Number(businessWrites) !== 1) throw new Error("confirmation must execute once");
    if (JSON.parse((confirmed.content as { text: string }[])[0].text).untrusted_record_data !== true) throw new Error("confirmed results carry the untrusted-data envelope");
    const replay = await client.callTool({ name: "confirm_act", arguments: { proposal_id: id } });
    if (!replay.isError || Number(businessWrites) !== 1) throw new Error("confirmation replay must be refused");
  } finally { await client.close(); globalThis.fetch = original; }
});

Deno.test("outside writes require both policy and catalog membership", () => {
  const entries = [{ name: "create_task" }, { name: "draft_invoice" }];
  if (!isOutsideAction("create_task", entries)) throw new Error("allowed catalog action refused");
  if (isOutsideAction("draft_invoice", entries)) throw new Error("closed catalog action accepted");
  if (isOutsideAction("create_meeting", entries)) throw new Error("uncatalogued action accepted");
});

Deno.test("proposal claims are owner-bound and single-use", async () => {
  const original = globalThis.fetch;
  let claimed = false;
  let createdAt = new Date(Date.now() - 6 * 60 * 1000).toISOString();
  globalThis.fetch = (input, init) => {
    const req = new Request(input, init);
    if (req.method === "GET") return Promise.resolve(Response.json({ owner_id: "owner", created_at: createdAt, payload: { name: "create_task", args: {} } }));
    if (req.method === "POST" && !claimed) { claimed = true; return Promise.resolve(new Response(null, { status: 201 })); }
    return Promise.resolve(Response.json({ message: "duplicate" }, { status: 409 }));
  };
  try {
    const { createClient } = await import("@supabase/supabase-js");
    const db = createClient("http://localhost", "test-key", { auth: { autoRefreshToken: false, persistSession: false } });
    if (await claimProposal(db, "proposal", "owner")) throw new Error("expired proposal accepted");
    createdAt = new Date().toISOString();
    if (await claimProposal(db, "proposal", "other")) throw new Error("wrong owner accepted");
    if (!(await claimProposal(db, "proposal", "owner"))) throw new Error("owner refused");
    if (await claimProposal(db, "proposal", "owner")) throw new Error("replay accepted");
  } finally { globalThis.fetch = original; }
});

Deno.test("preparing records a proposal without a business write", async () => {
  const original = globalThis.fetch;
  const writes: string[] = [];
  globalThis.fetch = (input, init) => {
    const req = new Request(input, init);
    writes.push(new URL(req.url).pathname);
    if (req.url.includes("agent_threads")) return Promise.resolve(Response.json({ id: "thread" }));
    return Promise.resolve(new Response(null, { status: 201 }));
  };
  try {
    const { createClient } = await import("@supabase/supabase-js");
    const db = createClient("http://localhost", "test-key", { auth: { autoRefreshToken: false, persistSession: false } });
    const id = await createProposal(db, { name: "create_task", args: {} });
    if (!id || writes.join(",") !== "/rest/v1/agent_threads,/rest/v1/agent_runs,/rest/v1/agent_events") throw new Error("proposal must be recorded before confirmation");
  } finally { globalThis.fetch = original; }
});
