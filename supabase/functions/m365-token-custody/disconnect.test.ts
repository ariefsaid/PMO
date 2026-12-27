// The SERVED disconnect: a failed read of the connection is an outage, never "not connected" (#3799).
import { assertEquals } from "@std/assert";
import { makeScenarioRunner, newWorld, rpcBodies } from "./recordFolderTestKit.ts";
const { handler, setTestJwks } = await import("./index.ts");
const run = makeScenarioRunner(handler, setTestJwks);

Deno.test("a disconnect whose connection read fails asks for a retry and deletes nothing", async () => {
  await run(newWorld({ connectionReadError: true }), async ({ call, calls }) => {
    const response = await call({ action: "disconnect" });
    assertEquals([response.status, (await response.json()).error], [503, "INTERNAL_ERROR"]);
    assertEquals(rpcBodies(calls, "m365_delete_connection").length, 0);
  });
});

Deno.test("a disconnect without a connection still says not connected", async () => {
  await run(newWorld({ connectionMissing: true }), async ({ call }) => {
    const response = await call({ action: "disconnect" });
    assertEquals([response.status, (await response.json()).error], [404, "NOT_CONNECTED"]);
  });
});
