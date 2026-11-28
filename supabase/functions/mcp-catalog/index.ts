import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";
import { bearerToken, verifyCallerJwt, jwksFromUrl, type JwksResolver } from "../../../pmo-portal/src/lib/auth/verifyCallerJwt.ts";

let jwks: JwksResolver | undefined;

export async function handleMcpCatalogRequest(req: Request): Promise<Response> {
  const token = bearerToken(req.headers.get("Authorization"));
  if (!token) return unauthorized();
  const url = (Deno.env.get("SUPABASE_URL") ?? "").replace(/\/$/, "");
  try {
    jwks ??= jwksFromUrl(`${url}/auth/v1/.well-known/jwks.json`);
    await verifyCallerJwt(token, jwks, { issuer: Deno.env.get("EDGE_JWT_ISSUER") ?? `${url}/auth/v1`, audience: "authenticated", algorithms: ["ES256"] });
  } catch { return unauthorized(); }
  const server = new McpServer({ name: "pmo-catalog", version: "1.0.0" });
  const unavailable = () => Promise.resolve({ content: [{ type: "text" as const, text: "Catalog is not available yet." }], isError: true });
  server.registerTool("find", { inputSchema: { query: z.string().min(1).max(200), kind: z.enum(["record", "action", "guide"]).optional(), limit: z.number().int().min(1).max(8).optional() } }, unavailable);
  server.registerTool("read", { inputSchema: { entity: z.string().max(64) } }, unavailable);
  server.registerTool("act", { inputSchema: { name: z.string(), args: z.record(z.string(), z.unknown()) } }, unavailable);
  server.registerTool("confirm_act", { inputSchema: { proposal_id: z.string() } }, unavailable);
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  try { return await transport.handleRequest(req); } finally { await server.close(); }
}

function unauthorized(): Response {
  return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32000, message: "Unauthorized" } }, { status: 401, headers: { "WWW-Authenticate": "Bearer" } });
}

if (import.meta.main) Deno.serve(handleMcpCatalogRequest);
