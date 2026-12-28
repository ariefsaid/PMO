// Passes local requests on to one hosted address over a few connections that stay open.
// The separation test starts one curl per check, and a new secure connection can stall for seconds on a slow line.
//   node scripts/keep-open-proxy.mjs https://<ref>.supabase.co    prints its local address, runs until stopped
import http from 'node:http';
import https from 'node:https';

const target = new URL(process.argv[2] ?? '');
const client = target.protocol === 'https:' ? https : http;
const agent = new client.Agent({ keepAlive: true, maxSockets: 8 });

const server = http.createServer((req, res) => {
  const out = client.request(
    { host: target.hostname, port: target.port || undefined, path: req.url, method: req.method, agent, headers: { ...req.headers, host: target.host }, timeout: 20_000 },
    (answer) => { res.writeHead(answer.statusCode, answer.headers); answer.pipe(res); answer.on('error', () => res.destroy()); },
  );
  out.on('timeout', () => out.destroy(new Error('timeout')));
  // The caller sees a dropped connection, never an invented answer, and tries again.
  out.on('error', () => res.destroy());
  req.pipe(out);
});
// This machine only: the requests carry sign-in keys.
server.listen(0, '127.0.0.1', () => console.log(`http://127.0.0.1:${server.address().port}`));
