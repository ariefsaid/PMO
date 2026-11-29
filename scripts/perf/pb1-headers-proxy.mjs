#!/usr/bin/env node
// Local only. Sits in front of `vite preview` and gives /assets/* the cache header production serves
// (pmo-portal/public/_headers: immutable, one year), which vite preview does not send (it sends no-cache), so a warm
// open in the pb1 measurement caches scripts the way the real site does. Nothing else is changed.
// usage: node scripts/perf/pb1-headers-proxy.mjs [listenPort=3219] [upstreamPort=3218]
import http from 'node:http';
const [listen, up] = [Number(process.argv[2] ?? 3219), Number(process.argv[3] ?? 3218)];
http.createServer((req, res) => {
  const p = http.request({ host: '127.0.0.1', port: up, path: req.url, method: req.method, headers: req.headers }, (r) => {
    const h = { ...r.headers };
    if (req.url.startsWith('/assets/')) h['cache-control'] = 'public, max-age=31536000, immutable';
    res.writeHead(r.statusCode, h);
    r.pipe(res);
  });
  p.on('error', () => { res.writeHead(502); res.end(); });
  req.pipe(p);
}).listen(listen, '127.0.0.1');
