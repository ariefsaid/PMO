// diag only: logs every request the vite preview server handles (arrival, finish, bytes) + event-loop lag.
if (process.argv.some((a) => a === 'preview') && process.env.PROBE_SRVLOG) {
  const fs = require('fs'); const http = require('http');
  const out = fs.createWriteStream(process.env.PROBE_SRVLOG, { flags: 'a' });
  const orig = http.Server.prototype.emit;
  http.Server.prototype.emit = function (ev, req, res) {
    if (ev === 'request') {
      const t0 = Date.now();
      res.on('finish', () => out.write(JSON.stringify({ t0, t1: Date.now(), u: req.url, ua: (req.headers['user-agent'] || '').slice(-12), sw: req.headers['service-worker'] || req.headers['sec-fetch-dest'], enc: res.getHeader('content-encoding') || '' }) + '\n'));
    }
    return orig.apply(this, arguments);
  };
  let last = Date.now();
  setInterval(() => { const n = Date.now(); if (n - last > 120) out.write(JSON.stringify({ lag: n - last - 50, at: n }) + '\n'); last = n; }, 50).unref();
}
