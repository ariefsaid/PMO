#!/usr/bin/env bash
# Re-vendor the project's cherry-picked Claude Code skills into .claude/skills/.
# These skills are third-party and GITIGNORED — run this once after cloning.
# (superpowers is a Claude Code plugin, installed separately — see the note at the end.)
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DEST="$ROOT/.claude/skills"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
mkdir -p "$DEST"

# A linked worktree reuses the main checkout's vendored set: no nine clones per worker, and an
# upstream rename cannot leave a worker without its skills. `--fresh` clones upstream again.
MAIN="$(git -C "$ROOT" worktree list --porcelain | sed -n '1s/^worktree //p')"
REUSE=0
if [ "${1:-}" != "--fresh" ] && [ "$MAIN" != "$ROOT" ] && [ -f "$MAIN/.claude/skills/restructure/SKILL.md" ]; then
  REUSE=1
  echo "==> reusing the vendored skills of $MAIN (run with --fresh to clone upstream)"
  cp -R "$MAIN/.claude/skills/." "$DEST/"
  # Where the main checkout overlaid an override, start from its pristine snapshot so THIS
  # worktree's overrides are what gets overlaid below.
  for o in "$MAIN/.claude/skill-original"/*/; do
    [ -d "$o" ] || continue
    s="$(basename "$o")"; rm -rf "${DEST:?}/$s"; cp -R "$o" "$DEST/$s"
  done
fi

if [ "$REUSE" = 0 ]; then
echo "==> gstack (cherry-picked; project-scoped — we do NOT run gstack's global ./setup)"
# cso dropped from this list: upstream REMOVED the /cso security-audit skill in v1.104.0 (gstack
# #4833 — "a plain audit request finds more"); it did not move. Run /qa plus a manual audit instead.
# Pinned 2026-12-02 at main tip — RE-VET ON EVERY RE-VENDOR (bump the REV deliberately, like taste).
GSTACK_REV="02c2f7ac17b0b05176b5a9ef71d31df6cb376ae7"
git clone --single-branch --depth 1 https://github.com/garrytan/gstack.git "$TMP/gstack"
git -C "$TMP/gstack" fetch --depth 1 origin "$GSTACK_REV"
git -C "$TMP/gstack" checkout --detach "$GSTACK_REV"
for s in careful freeze guard design-review design-consultation; do
  # An upstream folder that was renamed or removed must not abort the run: every skill below
  # (restructure, taste, impeccable, ...) would then be missing in a new worktree.
  if [ ! -d "$TMP/gstack/$s" ]; then echo "WARN: gstack/$s is gone upstream; skipped" >&2; continue; fi
  rm -rf "${DEST:?}/$s"
  cp -R "$TMP/gstack/$s" "$DEST/$s"
  printf '%s\n' "$GSTACK_REV" > "$DEST/$s/.upstream-revision"
  rm -f "$DEST/$s/SKILL.md.tmpl"
done

echo "==> jeffallan/claude-skills (feature-forge + spec-miner only)"
# Upstream moved skills/* -> plugin/skills/* (repo restructure); sparse paths follow the new layout.
# Pinned 2026-12-02 at main tip (content identical to the old skills/ paths at that commit).
JEFF_REV="111c923e6f2dd4ce293265af55662f1c36deb823"
git clone --depth 1 --filter=blob:none --sparse https://github.com/jeffallan/claude-skills.git "$TMP/jeff"
git -C "$TMP/jeff" fetch --depth 1 origin "$JEFF_REV"
git -C "$TMP/jeff" checkout --detach "$JEFF_REV"
git -C "$TMP/jeff" sparse-checkout set plugin/skills/feature-forge plugin/skills/spec-miner
for s in feature-forge spec-miner; do
  rm -rf "${DEST:?}/$s"
  cp -R "$TMP/jeff/plugin/skills/$s" "$DEST/$s"
  printf '%s\n' "$JEFF_REV" > "$DEST/$s/.upstream-revision"
done

echo "==> harden spec-miner: read-only + Write (drop Bash)"
sed -i.bak 's/^allowed-tools:.*/allowed-tools: Read, Grep, Glob, Write/' "$DEST/spec-miner/SKILL.md"
rm -f "$DEST/spec-miner/SKILL.md.bak"

echo "==> mattpocock/skills — full engineering + productivity sets"
# Vetted 2026-07-31 (MOS) and RE-VETTED 2026-08-06 at HEAD — RE-VET ON EVERY RE-VENDOR: eng+prod
# skills are prompt-only .md + a harmless per-skill codex `agents/openai.yaml`; executables as of
# 2026-08-06 are diagnosing-bugs/scripts/hitl-loop.template.sh and wizard/template.sh (both benign
# interactive human-in-the-loop templates — no net/eval/telemetry; wizard writes .env/gh secrets
# only when a HUMAN runs a generated wizard). New since the first vet: wizard, wait-what,
# to-questionnaire, writing-for-agents (renamed from writing-great-skills).
# We vendor ONLY engineering/ + productivity/ (skip deprecated/in-progress/personal/misc).
# Pinned 2026-12-02 at main tip — RE-VET ON EVERY RE-VENDOR (see the vetting note above).
MP_REV="fe3b143d813e0d9f0b22531e4e4c5f239745d643"
git clone --depth 1 --filter=blob:none --sparse https://github.com/mattpocock/skills.git "$TMP/mp"
git -C "$TMP/mp" fetch --depth 1 origin "$MP_REV"
git -C "$TMP/mp" checkout --detach "$MP_REV"
git -C "$TMP/mp" sparse-checkout set skills/engineering skills/productivity
for cat in engineering productivity; do
  for d in "$TMP/mp/skills/$cat"/*/; do            # */ matches dirs only → category README.md skipped
    s="$(basename "$d")"
    rm -rf "${DEST:?}/$s"
    cp -R "$d" "$DEST/$s"
    printf '%s\n' "$MP_REV" > "$DEST/$s/.upstream-revision"
  done
done
# caveat (kept from the grill-with-docs-only era): retarget the glossary output. ADRs already land in
# docs/adr/ (matches this repo); the root CONTEXT.md glossary -> docs/glossary.md (do NOT use
# docs/decisions.md — that's locked OD-* decisions, not a glossary). Upstream refactored: the
# glossary logic now lives in domain-modeling (grill-with-docs merely composes /grilling +
# /domain-modeling), so the sed targets domain-modeling; docs/agents/domain.md states the mapping.
sed -i.bak 's#CONTEXT\.md#docs/glossary.md#g' "$DEST/domain-modeling/SKILL.md"
rm -f "$DEST/domain-modeling/SKILL.md.bak"

echo "==> disler/super-simple-software-factory — the sssf orchestrator skill (ADW factory)"
# Vetted 2026-08-06 — RE-VET ON EVERY RE-VENDOR: scripts/{install,make_adw,make_config}.py are
# local file-stampers (no network); apps/visualizer is a bun/Vue app serving localhost only.
# The factory itself is STAMPED into the repo (adws/, tracked) — this vendors the operating
# skill (/sssf routing, cookbooks, the visualizer). PMO adaptations live in the stamped files,
# not skill overrides: the roster (adws/adw_sssf_config/sssf.config.yaml) runs zai + openai-codex
# per docs/archive/pi-delegation.md §2 — openrouter/fireworks (upstream's defaults) are banned here.
# Pinned 2026-12-02 at main tip — RE-VET ON EVERY RE-VENDOR (see the vetting note above).
SSSF_REV="de31374882e7a4e3e5b7bb9bd09e69dc2f779356"
git clone --depth 1 https://github.com/disler/super-simple-software-factory.git "$TMP/sssf"
git -C "$TMP/sssf" fetch --depth 1 origin "$SSSF_REV"
git -C "$TMP/sssf" checkout --detach "$SSSF_REV"
rm -rf "${DEST:?}/sssf"
cp -R "$TMP/sssf/.claude/skills/sssf" "$DEST/sssf"
printf '%s\n' "$SSSF_REV" > "$DEST/sssf/.upstream-revision"

# --- UI/UX design skills (vetted SAFE-with-caveats; see docs/design-workflow.md) ---
echo "==> impeccable (pbakaus/impeccable) — design/critique/extract; phone-home DISABLED"
# Pinned 2026-12-02 at main tip. Upstream no longer ships skill/scripts/context.mjs (the version
# phone-home is gone); the disable guard below stays as defense if it ever returns.
IMPECCABLE_REV="4a08cfc95d786d23f2d648ed993f0afed62e449f"
git clone --depth 1 https://github.com/pbakaus/impeccable.git "$TMP/impeccable"
git -C "$TMP/impeccable" fetch --depth 1 origin "$IMPECCABLE_REV"
git -C "$TMP/impeccable" checkout --detach "$IMPECCABLE_REV"
rm -rf "${DEST:?}/impeccable"
cp -R "$TMP/impeccable/skill" "$DEST/impeccable"
printf '%s\n' "$IMPECCABLE_REV" > "$DEST/impeccable/.upstream-revision"
[ -f "$DEST/impeccable/SKILL.src.md" ] && mv "$DEST/impeccable/SKILL.src.md" "$DEST/impeccable/SKILL.md"
# caveat: hard-disable the impeccable.style version phone-home in the vendored copy
if [ -f "$DEST/impeccable/scripts/context.mjs" ]; then
  sed -i.bak 's#if (process.env.IMPECCABLE_NO_UPDATE_CHECK) return null;#return null; // vendored: phone-home disabled#' "$DEST/impeccable/scripts/context.mjs"
  rm -f "$DEST/impeccable/scripts/context.mjs.bak"
fi

echo "==> taste (Leonxlnx/taste-skill) — anti-slop craft discipline"
# The app run and inspector live on v2.2-scenes, not upstream's default branch.
TASTE_REV="e96625ecb815b93bf596b968ddb1162c9275d98e"
git clone --depth 1 --filter=blob:none --sparse --branch v2.2-scenes https://github.com/Leonxlnx/taste-skill.git "$TMP/taste"
git -C "$TMP/taste" fetch --depth 1 origin "$TASTE_REV"
git -C "$TMP/taste" checkout --detach "$TASTE_REV"
git -C "$TMP/taste" sparse-checkout set skills/taste-skill
rm -rf "${DEST:?}/taste"
cp -R "$TMP/taste/skills/taste-skill" "$DEST/taste"
for canary in references/app-screens.md scripts/inspect.mjs; do
  if [ ! -s "$DEST/taste/$canary" ]; then echo "ERROR: pinned taste is missing $canary; vendoring stopped." >&2; exit 1; fi
done
for notice in LICENSE LICENSE.md NOTICE NOTICE.md; do
  if [ -f "$TMP/taste/$notice" ]; then cp "$TMP/taste/$notice" "$DEST/taste/$notice"; fi
done
printf '%s\n' "$TASTE_REV" > "$DEST/taste/.upstream-revision"
mkdir -p "$ROOT/.claude/skill-original"
rm -rf "${ROOT:?}/.claude/skill-original/taste"
cp -R "$DEST/taste" "$ROOT/.claude/skill-original/taste"

echo "==> stageshow (benjitaylor/skills, MIT) — craft references + marketing product shots"
STAGESHOW_REV="299140fafd08df55a9c234e610c3f64af3f45531"
git clone --depth 1 --filter=blob:none --sparse https://github.com/benjitaylor/skills.git "$TMP/stageshow"
git -C "$TMP/stageshow" fetch --depth 1 origin "$STAGESHOW_REV"
git -C "$TMP/stageshow" checkout --detach "$STAGESHOW_REV"
git -C "$TMP/stageshow" sparse-checkout set stageshow
rm -rf "${DEST:?}/stageshow"
cp -R "$TMP/stageshow/stageshow" "$DEST/stageshow"
for canary in references/craft.md scripts/layout.mjs; do
  if [ ! -s "$DEST/stageshow/$canary" ]; then echo "ERROR: pinned stageshow is missing $canary; vendoring stopped." >&2; exit 1; fi
done
# Preserve upstream notices in the generated distribution; brand SVGs stay untracked with it.
for notice in LICENSE LICENSE.md NOTICE NOTICE.md; do
  if [ -f "$TMP/stageshow/$notice" ]; then cp "$TMP/stageshow/$notice" "$DEST/stageshow/$notice"; fi
done
printf '%s\n' "$STAGESHOW_REV" > "$DEST/stageshow/.upstream-revision"
mkdir -p "$ROOT/.claude/skill-original"
rm -rf "${ROOT:?}/.claude/skill-original/stageshow"
cp -R "$DEST/stageshow" "$ROOT/.claude/skill-original/stageshow"

echo "==> ui-ux-pro-max (nextlevelbuilder) — CORE skills only (skip Gemini generative sub-skills)"
# Pinned 2026-12-02 at main tip — RE-VET ON EVERY RE-VENDOR.
UUPM_REV="1edeab8d34078fe4d785c80889de447ed1c9fa86"
git clone --depth 1 https://github.com/nextlevelbuilder/ui-ux-pro-max-skill.git "$TMP/uupm"
git -C "$TMP/uupm" fetch --depth 1 origin "$UUPM_REV"
git -C "$TMP/uupm" checkout --detach "$UUPM_REV"
for s in ui-ux-pro-max design-system ui-styling; do
  if [ -d "$TMP/uupm/.claude/skills/$s" ]; then
    rm -rf "${DEST:?}/$s"
    cp -R "$TMP/uupm/.claude/skills/$s" "$DEST/$s"
    printf '%s\n' "$UUPM_REV" > "$DEST/$s/.upstream-revision"
  fi
done
# NOTE: deliberately NOT vendoring design/banner/slides/brand sub-skills (Gemini-API generative; need GEMINI_API_KEY).

# --- agent-browser CLI skill (vercel-labs/agent-browser) — rendered UI/FE verification from Bash ---
# The CLI ships version-matched skills; we vendor only the lightweight DISCOVERY STUB so the Skill
# tool (and pi via path) learn to run `agent-browser skills get core` for always-fresh usage content.
echo "==> agent-browser (vercel-labs) — browser-automation CLI for rendered design-review / qa"
if command -v agent-browser >/dev/null 2>&1; then
  AB_SKILLS="$(agent-browser skills path 2>/dev/null | head -1)"
  if [ -n "$AB_SKILLS" ] && [ -f "$AB_SKILLS/agent-browser/SKILL.md" ]; then
    rm -rf "${DEST:?}/agent-browser"
    cp -R "$AB_SKILLS/agent-browser" "$DEST/agent-browser"
    # un-hide so it lists in the project's Skill picker (the upstream stub is hidden:true)
    sed -i.bak '/^hidden: true$/d' "$DEST/agent-browser/SKILL.md" && rm -f "$DEST/agent-browser/SKILL.md.bak"
  else
    echo "    !! agent-browser skills path not found — skipping stub vendor"
  fi
else
  echo "    !! agent-browser not installed. Install: npm i -g agent-browser && agent-browser install"
fi

# --- skill-creator (claude-plugins-official) — meta-skill for authoring PREDICTABLE agent skills ---
# Used to author the agent-chat query-skills (deterministic "Use when…" recipes) that make the weak
# deepseek-v4-flash reliably map questions to query_entity calls (evals/query-selection-probe.ts is the gate).
echo "==> skill-creator (claude-plugins-official) — author predictable agent query-skills"
SC_SRC="$HOME/.claude/plugins/marketplaces/claude-plugins-official/plugins/skill-creator/skills/skill-creator"
if [ -d "$SC_SRC" ]; then
  rm -rf "${DEST:?}/skill-creator"
  cp -R "$SC_SRC" "$DEST/skill-creator"
else
  echo "    !! skill-creator plugin not found. Install: claude plugin install skill-creator@claude-plugins-official --scope project"
fi

fi # REUSE

# --- Project overrides (OVERLAY, not replace) — ported from the MOS convention 2026-08-06 ---
# Our upgraded files (git-tracked in THIS repo under .claude/skill-overrides/) are OVERLAID on top of
# the pristine vendored skill — our SKILL.md wins while upstream SIBLINGS (tests.md, agents/…) are
# KEPT. Before overlaying, snapshot the pristine upstream to .claude/skill-original/<name>/
# (gitignored) so `diff .claude/skill-original/<s>/SKILL.md .claude/skill-overrides/<s>/SKILL.md`
# shows exactly our delta, and a re-vendor reveals upstream drift. Edit skills ONLY in
# skill-overrides/ — edits in .claude/skills/ are destroyed by the next run (docs/agents/skills.md).
OVERRIDES="$ROOT/.claude/skill-overrides"
ORIGINAL="$ROOT/.claude/skill-original"
if [ -d "$OVERRIDES" ]; then
  for d in "$OVERRIDES"/*/; do
    [ -d "$d" ] || continue
    s="$(basename "$d")"
    if [ -d "$DEST/$s" ]; then
      mkdir -p "$ORIGINAL"; rm -rf "${ORIGINAL:?}/$s"; cp -R "$DEST/$s" "$ORIGINAL/$s"   # snapshot pristine
    fi
    echo "==> override (overlay): $s — our files win, upstream siblings kept"
    mkdir -p "$DEST/$s"
    cp -R "$d". "$DEST/$s/"                                                              # overlay contents
  done
fi

# --- canary: the loop's core skills must survive every re-vendor ---------------------------
# A rename/removal upstream or a bad pin must fail LOUDLY naming the skill, never ship a
# silently crippled set to new worktrees. `-s` = exists and is non-empty.
# First, retire skills dropped upstream (gstack removed /cso in v1.104.0, #4833) from BOTH
# paths — a --fresh clone never copies it, but a reuse from the main checkout's older set would.
rm -rf "${DEST:?}/cso"
echo "==> canary check: core skills must have a non-empty SKILL.md"
MISSING=""
for s in restructure taste impeccable ui-ux-pro-max stageshow feature-forge spec-miner writing-for-agents; do
  [ -s "$DEST/$s/SKILL.md" ] || MISSING="$MISSING $s"
done
if [ -n "$MISSING" ]; then
  echo "ERROR: canary failed — no non-empty SKILL.md for:$MISSING — vendoring stopped." >&2
  exit 1
fi

echo
echo "Vendored: careful freeze guard design-review design-consultation feature-forge spec-miner agent-browser skill-creator impeccable taste stageshow ui-ux-pro-max design-system ui-styling sssf + mattpocock full eng+prod set"
echo "Project overrides applied from .claude/skill-overrides/ ($(ls "$OVERRIDES" 2>/dev/null | tr '\n' ' '))"
echo "==> mirror generated skill surfaces (.agents/skills, and .pi/skills if project .pi exists)"
node "$ROOT/scripts/sync-agent-surfaces.mjs" --write --skills-only
echo "superpowers (plugin) — install once with:"
echo "  claude plugin install superpowers@claude-plugins-official --scope project"
