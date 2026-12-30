// @e2e-isolation: read-only — opens a page served by this test itself; it reads and writes no data.
/** A journey may end while the page still reads: the late answer of the test's own request handler must not turn it red. */
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test, expect } from '@playwright/test';

for (const own of [false, true]) test(`a request handler that answers after the journey ended does not fail it (${own ? 'own context' : 'default page'})`, async ({ page, browser }) => {
  const server = createServer((_request, response) => { response.setHeader('content-type', 'text/html'); response.end('<p>ready</p><script>fetch("/late")</script>'); });
  await new Promise<void>((done) => { server.listen(0, '127.0.0.1', done); });
  const context = own ? await browser.newContext() : null;
  const target = context ? await context.newPage() : page;
  let reached = () => {};
  const inHandler = new Promise<void>((done) => { reached = done; });
  await target.route('**/late', async (route) => {
    const response = await route.fetch();
    reached();
    await new Promise((done) => { setTimeout(done, 50); });
    await route.fulfill({ response, body: await response.text() });
  });
  await target.goto(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`);
  await expect(target.getByText('ready')).toBeVisible();
  await inHandler;
  server.close();
  await context?.close();
});
