#!/usr/bin/env bash
# v0.50 (origin/main) vs v0.51 (current checkout) cold-open speed on the main screens (#3489).
# Run from the repo root of a release/v0.51.0 checkout with node_modules installed in pmo-portal/ and a
# running local Supabase stack. Needs: docker, git, node 22, npx playwright chromium.
# Env: DB_CONTAINER (default supabase_db_pmo-portal), RUNS (default 3), CPU (default 4), OUTDIR (default ~/tmp/speed).
set -euo pipefail
ROOT=$(pwd); OUTDIR=${OUTDIR:-$HOME/tmp/speed}; RUNS=${RUNS:-3}; CPU=${CPU:-4}
DBC=${DB_CONTAINER:-supabase_db_pmo-portal}
mkdir -p "$OUTDIR"
log() { echo "[speed] $(date +%H:%M:%S) $*" >&2; }
lock() { if [ -n "${PMO_NET_LOCK:-}" ] && [ -x scripts/lib/net-lock.sh ]; then scripts/lib/net-lock.sh x "$@"; else "$@"; fi; }

log "reset database with seed, then load the large test organisation"
lock supabase db reset </dev/null 2>&1 | tail -2
for f in scripts/perf/large-org-seed.sql scripts/perf/large-org-field-seed.sql; do
  [ -f "$f" ] && { log "load $f"; docker exec -i "$DBC" psql -q -v ON_ERROR_STOP=1 -U postgres -d postgres < "$f" >/dev/null; }
done
eval "$(supabase status -o env 2>/dev/null | grep -E '^(API_URL|ANON_KEY)=')"
export VITE_SUPABASE_URL="$API_URL" VITE_SUPABASE_ANON_KEY="$ANON_KEY"
BIG=$(docker exec -i "$DBC" psql -At -U postgres -d postgres -c "select p.id from projects p join work_orders w on w.project_id=p.id group by p.id order by count(*) desc, p.id limit 1")
log "large project $BIG"

log "build v0.51 (this checkout) and v0.50 (origin/main)"
git fetch -q origin tag v0.50.0
rm -rf "$OUTDIR/v050src"; git worktree prune; git worktree add -q --detach "$OUTDIR/v050src" v0.50.0
(cd "$OUTDIR/v050src/pmo-portal" && npm ci --no-audit --no-fund --silent)
(cd pmo-portal && npx vite build --outDir "$OUTDIR/dist-new" --emptyOutDir >/dev/null 2>&1) &
(cd "$OUTDIR/v050src/pmo-portal" && npx vite build --outDir "$OUTDIR/dist-v050" --emptyOutDir >/dev/null 2>&1) &
wait
node scripts/perf/serve-dist.mjs "$OUTDIR/dist-v050" 4301 & S1=$!
node scripts/perf/serve-dist.mjs "$OUTDIR/dist-new" 4302 & S2=$!
trap 'kill $S1 $S2 2>/dev/null; git worktree remove --force "$OUTDIR/v050src" 2>/dev/null || true' EXIT
sleep 2

cat > "$OUTDIR/sweep.mjs" <<'EOF'
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
const ROOT = process.env.ROOT;
const { routeSweepObserver } = await import(ROOT + '/scripts/perf/route-sweep-observer.mjs');
const { chromium } = createRequire(ROOT + '/pmo-portal/package.json')('playwright');
const builds = { v050: 'http://127.0.0.1:4301', new: 'http://127.0.0.1:4302' };
const RUNS = Number(process.env.RUNS), CPU = Number(process.env.CPU);
const SEEDP = '/projects/40000000-0000-0000-0000-000000000013', BIGP = '/projects/' + process.env.BIG;
process.env.PERF_URL = 'http://127.0.0.1:4173'; const _argv = process.argv; process.argv = [_argv[0], 'x', 'capture'];
const { buildRoutes, resolveIds } = await import(ROOT + '/scripts/perf/_ui-capture-sweep.mjs'); process.argv = _argv;
const routes = buildRoutes(resolveIds()).filter((r) => !r.missing && !/\/new\b|\/edit$|print$/.test(r.path)).map((r) => r.path);
const roles = { admin: 'admin@acme.test', executive: 'exec@acme.test', finance: 'finance@acme.test', pm: 'pm@acme.test', engineer: 'engineer@acme.test' };
const INIT = routeSweepObserver(new URL(process.env.API_URL).host);
const browser = await chromium.launch();
const st = {};
for (const [b, url] of Object.entries(builds).filter(([k]) => k === 'new')) for (const [r, email] of Object.entries(roles)) {
  const c = await browser.newContext(); const p = await c.newPage();
  await p.goto(url + '/login'); await p.getByLabel(/email/i).fill(email);
  await p.getByLabel(/password/i).fill('Passw0rd!dev'); await p.getByRole('button', { name: /sign in/i }).click();
  await p.waitForURL(url + '/', { timeout: 60000 }); st[b + r] = await c.storageState(); await c.close();
}
const out = [];
async function open(b, role, route) {
  const ctx = await browser.newContext({ storageState: st[b + role], serviceWorkers: 'block', viewport: { width: 1280, height: 720 } });
  await ctx.addInitScript(INIT);
  const page = await ctx.newPage(); const cdp = await ctx.newCDPSession(page);
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true }); await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU });
  const rec = {};
  try {
    await page.goto(builds[b] + route, { timeout: 30000 });
    const t0 = Date.now();
    for (;;) {
      const s = await page.evaluate(() => { const S = window.__sw; if (!S) return null; const fv = S.firstViewport; const before = S.reads.filter((r) => fv == null || r.s <= fv); return { fv, f: S.first, lastApi: S.lastApi, lastMut: S.lastMut, inflight: S.inflight, reads: S.reads.length, readsBefore: before.length, firstRead: S.reads.length ? Math.min(...S.reads.map((r) => r.s)) : null, shell: S.shell, peak: S.peak, longest: before.reduce((m, r) => (r.e != null && r.e - r.s > m.d ? { d: r.e - r.s, u: r.u } : m), { d: 0, u: '' }), now: performance.now() }; });
      const quiet = s && s.fv !== null && s.inflight === 0 && s.now - Math.max(s.lastApi, s.lastMut) > 800;
      if (quiet || Date.now() - t0 > 30000) {
        Object.assign(rec, { firstScreen: s?.fv != null ? Math.round(s.fv) : null, firstAll: s?.f != null ? Math.round(s.f) : null,
          settled: quiet ? Math.round(Math.max(s.lastApi, s.lastMut)) : null, reads: s?.reads ?? null, readsBefore: s?.readsBefore ?? null, firstRead: s?.firstRead != null ? Math.round(s.firstRead) : null, shell: s?.shell != null ? Math.round(s.shell) : null, peak: s?.peak ?? null, longestMs: s ? Math.round(s.longest.d) : null, longestRead: s?.longest.u ?? null, finalPath: new URL(page.url()).pathname });
        break;
      }
      await page.waitForTimeout(200);
    }
  } catch (e) { rec.error = String(e).slice(0, 160); }
  await ctx.close();
  return rec;
}
for (let i = 0; i < RUNS; i++) for (const role of Object.keys(roles)) for (const route of routes)
  for (const b of ['new']) {
    out.push({ run: i, build: b, role, route: route.replace(process.env.BIG, ':big').replace('40000000-0000-0000-0000-000000000013', ':seed'), ...(await open(b, role, route)) });
    writeFileSync(process.env.OUTDIR + '/results.json', JSON.stringify(out));
  }
await browser.close();
// Table: median first-screen per role and route, v0.50 vs v0.51.
const med = (a) => { const s = a.filter((x) => x != null).sort((x, y) => x - y); return s.length ? s[s.length >> 1] : null; };
const keys = [...new Set(out.map((r) => r.role + ' ' + r.route))];
const rows = keys.map((k) => { const [role, route] = k.split(' ');
  const g = (b, f) => med(out.filter((r) => r.role === role && r.route === route && r.build === b).map((r) => r[f]));
  const a = g('v050', 'firstScreen'), c = g('new', 'firstScreen');
  return { role, route, v050: a, v051: c, pct: a && c ? Math.round((c - a) / a * 100) : null, fr: g('new', 'firstRead'), rb: g('new', 'readsBefore'), pk: g('new', 'peak'), lm: g('new', 'longestMs'), lr: out.filter((r) => r.role === role && r.route === route && r.build === 'new').map((r) => r.longestRead).find(Boolean) ?? '' }; });
rows.sort((x, y) => (y.v051 ?? 99999) - (x.v051 ?? 99999));
const lines = ['| Role | Screen | v0.50 first screen | new first screen | Change | new: first read starts | new: reads before first screen | new: most at once | new: longest read ms | longest read |', '|---|---|---|---|---|---|---|---|---|---|',
  ...rows.map((r) => `| ${r.role} | ${r.route} | ${r.v050 ?? 'none'} | ${r.v051 ?? 'none'} | ${r.pct == null ? '' : (r.pct > 0 ? '+' : '') + r.pct + '%'} | ${r.fr ?? ''} | ${r.rb ?? ''} | ${r.pk ?? ''} | ${r.lm ?? ''} | ${r.lr} |`)];
writeFileSync(process.env.OUTDIR + '/table.md', lines.join('\n') + '\n');
console.log(lines.join('\n'));
EOF
log "sweep: 5 roles x 16 screens x 2 builds x $RUNS runs, CPU ${CPU}x, cold"
ROOT="$ROOT" RUNS="$RUNS" CPU="$CPU" BIG="$BIG" API_URL="$API_URL" OUTDIR="$OUTDIR" node "$OUTDIR/sweep.mjs"
log "done: $OUTDIR/table.md and $OUTDIR/results.json"
