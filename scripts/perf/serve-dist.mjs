#!/usr/bin/env node
// Serves a built dist/ the way production hosting does for the facts that matter to open time: the
// Cache-Control rules of public/_headers, gzip for text files, and the single-page fallback to index.html.
// `vite preview` ignores _headers, which would make every repeat open look uncached.
// usage: node scripts/perf/serve-dist.mjs <dist dir> <port>
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const [dist, portArg] = process.argv.slice(2);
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

http.createServer((req, res) => {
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
}).listen(port, '127.0.0.1', () => console.log(`serving ${dist} on ${port}`));
