# Measured checks

Run from the repository root against your own dev server on a 52xx port. A check that photographed
`/login` measured the wrong screen: read where each run landed before reading its findings.

## Sign in once per role
```bash
cd pmo-portal && npx vite --port 5288 --strictPort
node .claude/skill-overrides/restructure/scripts/signed-in-state.mjs --base http://localhost:5288 --email exec@acme.test
```
The state file lands in `.taste-skill/auth/` (git-ignored). Seeded role emails are in
`pmo-portal/e2e/auth.setup.ts`. Re-create it each day; an expired token still launches.

## The four checks
```bash
node scripts/proof.mjs /route --ref <reference url> --as <seed email>   # runs the taste and impeccable checks below at 2 widths x 3 text sizes
node .claude/skills/taste/scripts/inspect.mjs --app http://localhost:5288/route --widths 1440,768,390 --storage-state .taste-skill/auth/<email>.json --out .taste-skill/inspect
node .claude/skills/stageshow/scripts/layout.mjs http://localhost:5288/route --select body --width 1440 --strict --delay 1500 --storage-state .taste-skill/auth/<email>.json
.claude/skills/impeccable/scripts/impeccable detect <touched .tsx/.css files>
```
| Check | Catches | Misses |
|---|---|---|
| `proof.mjs` | the render beside its reference, all text sizes, and the checks below in one run; a raw colour | whether the order is right |
| taste inspector | ragged rows, empty panels, unused canvas edge, flat data colour | inner scroll panes; look at them yourself |
| stageshow layout | text against a control's edge, clipped bottoms and corners | optical centring, touching neighbours |
| impeccable detect | generic AI-made patterns (side stripes, equal-weight tiles) | composition |

Fix every FAIL. Fix each WARN or state the one reason it stands. Give the layout checker a `--delay`
that covers the data load, or it measures the loading state. Keep impeccable's telemetry off.

A clean run is a floor. The rendered screen, judged by a person, is the result.
