import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import test from 'node:test';

test('it passes requests on unchanged over an open connection, and never invents an answer', async () => {
  const sockets = new Set();
  const upstream = http.createServer(async (req, res) => {
    sockets.add(req.socket);
    if (req.url === '/drop') { req.socket.destroy(); return; }
    let body = '';
    for await (const part of req) body += part;
    res.writeHead(403, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ url: req.url, method: req.method, key: req.headers.apikey, host: req.headers.host, body }));
  }).listen(0, '127.0.0.1');
  await once(upstream, 'listening');
  const host = `127.0.0.1:${upstream.address().port}`;
  const proxy = spawn(process.execPath, [new URL('./keep-open-proxy.mjs', import.meta.url).pathname, `http://${host}`]);
  try {
    const base = String((await once(proxy.stdout, 'data'))[0]).trim();
    for (let i = 0; i < 5; i += 1) {
      const r = await fetch(`${base}/rest/v1/t?id=eq.${i}`, { method: 'PATCH', headers: { apikey: 'k' }, body: '{"a":1}' });
      assert.equal(r.status, 403);
      assert.deepEqual(await r.json(), { url: `/rest/v1/t?id=eq.${i}`, method: 'PATCH', key: 'k', host, body: '{"a":1}' });
    }
    assert.equal(sockets.size, 1);
    await assert.rejects(fetch(`${base}/drop`));
  } finally { proxy.kill(); upstream.closeAllConnections(); upstream.close(); }
});
