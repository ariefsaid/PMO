#!/usr/bin/env node
// LOCAL ONLY (#3199). Serves a built dist/ with the SPA fallback; with --upstream it also answers /rest/v1 and /auth/v1 through the
// REAL Pages Function handler (pmo-portal/functions/_lib/proxy.ts), so a production build can be measured same-origin without Cloudflare.
//   node scripts/perf/same-origin-preview.mjs <dist> <port> [--upstream http://127.0.0.1:54321] [--hop-ms 30]
// It speaks HTTP/2 over TLS (a throwaway self-signed certificate from --cert/--key), like the static host: over HTTP/1.1 the browser's six
// connections per origin would make reads queue behind asset downloads, which the real host does not do.
// --hop-ms adds a fixed delay before each proxied request, standing in for the edge-to-API leg of a real deployment.
import http2 from 'node:http2';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { handleProxy } from '../../pmo-portal/functions/_lib/proxy.ts';

const [dist, port] = process.argv.slice(2);
const opt = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : undefined; };
const upstream = opt('--upstream'), hop = Number(opt('--hop-ms') ?? 0);
const tls = { key: fs.readFileSync(opt('--key')), cert: fs.readFileSync(opt('--cert')), allowHTTP1: true };
const plain = (h) => Object.fromEntries(Object.entries(h).filter(([k]) => !k.startsWith(':')));
const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png' };

http2.createSecureServer(tls, async (req, res) => {
  const url = new URL(req.url, `https://localhost:${port}`);
  if (upstream && /^\/(rest|auth)\/v1\//u.test(url.pathname)) {
    const body = req.method === 'GET' || req.method === 'HEAD' ? undefined : Readable.toWeb(req);
    const request = new Request(url, { method: req.method, headers: plain(req.headers), body, duplex: 'half' });
    if (hop) await new Promise((r) => setTimeout(r, hop));
    const out = await handleProxy(request, { API_UPSTREAM_ORIGIN: upstream });
    res.writeHead(out.status, plain(Object.fromEntries(out.headers)));
    return out.body ? Readable.fromWeb(out.body).pipe(res) : res.end();
  }
  let file = path.join(dist, decodeURIComponent(url.pathname));
  if (!file.startsWith(path.resolve(dist)) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(dist, 'index.html');
  const long = url.pathname.startsWith('/assets/') || url.pathname.startsWith('/catalogues/');
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'cache-control': long ? 'public, max-age=31536000, immutable' : 'no-cache' });
  fs.createReadStream(file).pipe(res);
}).listen(Number(port), () => console.log(`serving ${dist} on :${port}${upstream ? ` (proxy -> ${upstream}, hop ${hop} ms)` : ''}`));
