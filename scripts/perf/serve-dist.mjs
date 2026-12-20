#!/usr/bin/env node
// Serves a built dist/ the way production hosting does for the facts that matter to open time: HTTP/2 over TLS,
// the Cache-Control rules of public/_headers, gzip for text files, and the single-page fallback to index.html.
// `vite preview` ignores _headers, which would make every repeat open look uncached. Over plain HTTP a browser holds
// at most 6 requests in flight, so a first open queued its page files (#3617, F1). The certificate is the throwaway
// pair of scripts/lib/e2e-tls-cert.sh, so the browser must ignore certificate errors (route-sweep.mjs does).
// usage: node scripts/perf/serve-dist.mjs <dist dir> <port> [--http1]   (--http1: plain HTTP/1.1, the old behaviour)
import http from 'node:http';
import http2 from 'node:http2';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const http1 = args.includes('--http1');
const [dist, portArg] = args.filter((arg) => arg !== '--http1');
const port = Number(portArg ?? 4173);
const rules = [];
let current = null;
for (const line of fs.readFileSync(path.join(dist, '_headers'), 'utf8').split('\n')) {
  if (!line.trim() || line.trim().startsWith('#')) continue;
  if (!/^\s/.test(line)) { current = { pattern: new RegExp('^' + line.trim().replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$'), headers: {} }; rules.push(current); continue; }
  const [k, ...v] = line.trim().split(':');
  current.headers[k.trim()] = v.join(':').trim();
}
const types = { '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.html': 'text/html', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };

const handler = (req, res) => {
  const urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  let file = path.join(dist, urlPath);
  let servedPath = urlPath;
  if (!file.startsWith(dist) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { file = path.join(dist, 'index.html'); servedPath = '/index.html'; }
  const ext = path.extname(file);
  const headers = { 'Content-Type': types[ext] ?? 'application/octet-stream' };
  for (const r of rules) if (r.pattern.test(servedPath)) Object.assign(headers, r.headers);
  let body = fs.readFileSync(file);
  if (/\.(js|css|json|html|svg|webmanifest)$/.test(ext) && /gzip/.test(req.headers['accept-encoding'] ?? '')) { body = zlib.gzipSync(body); headers['Content-Encoding'] = 'gzip'; }
  headers['Content-Length'] = body.length;
  res.writeHead(200, headers);
  res.end(body);
};

const tls = () => {
  const script = fileURLToPath(new URL('../lib/e2e-tls-cert.sh', import.meta.url));
  const [key, cert] = execFileSync('bash', [script], { encoding: 'utf8' }).trim().split('\n');
  return { key: fs.readFileSync(key), cert: fs.readFileSync(cert) };
};
const server = http1 ? http.createServer(handler) : http2.createSecureServer({ ...tls(), allowHTTP1: true }, handler);
server.listen(port, '127.0.0.1', () => console.log(`serving ${dist} on ${http1 ? 'http' : 'https'}://127.0.0.1:${port} (${http1 ? 'HTTP/1.1' : 'HTTP/2'})`));
