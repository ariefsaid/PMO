import { handleMcpCatalogRequest } from "./index.ts";

Deno.test("missing bearer is refused", async () => {
  const response = await handleMcpCatalogRequest(new Request("http://localhost/mcp", { method: "POST" }));
  if (response.status !== 401) throw new Error(`expected 401, got ${response.status}`);
});

import { generateKeyPair, exportJWK, SignJWT } from "jose";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

Deno.test("authenticated client discovers catalog tools", async () => {
  Deno.env.set("SUPABASE_URL", "http://localhost");
  const { publicKey, privateKey } = await generateKeyPair("ES256", { extractable: true });
  const key = { ...(await exportJWK(publicKey)), kid: "test", alg: "ES256" };
  const token = await new SignJWT({}).setProtectedHeader({ alg: "ES256", kid: "test" }).setSubject("user").setIssuer("http://localhost/auth/v1").setAudience("authenticated").setExpirationTime("5m").sign(privateKey);
  const original = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const req = new Request(input, init);
    if (req.url.endsWith("/.well-known/jwks.json")) return Response.json({ keys: [key] });
    return await handleMcpCatalogRequest(req);
  };
  const client = new Client({ name: "test", version: "1" });
  try {
    await client.connect(new StreamableHTTPClientTransport(new URL("http://localhost/mcp"), { requestInit: { headers: { Authorization: `Bearer ${token}` } }, fetch: globalThis.fetch }));
    const names = (await client.listTools()).tools.map((t: { name: string }) => t.name).sort();
    if (names.join(",") !== "act,confirm_act,find,read") throw new Error(`unexpected tools: ${names}`);
  } finally { await client.close(); globalThis.fetch = original; }
});
