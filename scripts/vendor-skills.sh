#!/usr/bin/env bash
# Vendor four third-party skills into .claude/skills/ (diagnosing-bugs, and the three design skills
# the restructure skill uses),
# then overlay the project's own skills from .claude/skill-overrides/. Gitignored: run once after cloning.
# Add another skill here only when a specific failure shows it is needed.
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
echo "==> diagnosing-bugs (mattpocock/skills, MIT) — build a failing command before any theory"
# Pinned 2026-12-02. The only skill taken from that set.
MP_REV="fe3b143d813e0d9f0b22531e4e4c5f239745d643"
git clone --depth 1 --filter=blob:none --sparse https://github.com/mattpocock/skills.git "$TMP/mp"
git -C "$TMP/mp" fetch --depth 1 origin "$MP_REV"
git -C "$TMP/mp" checkout --detach "$MP_REV"
git -C "$TMP/mp" sparse-checkout set skills/engineering/diagnosing-bugs
rm -rf "${DEST:?}/diagnosing-bugs"
cp -R "$TMP/mp/skills/engineering/diagnosing-bugs" "$DEST/diagnosing-bugs"
printf '%s\n' "$MP_REV" > "$DEST/diagnosing-bugs/.upstream-revision"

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
fi # REUSE

# --- Project overrides (OVERLAY, not replace) — ported from the MOS convention 2026-08-06 ---
# Our upgraded files (git-tracked in THIS repo under .claude/skill-overrides/) are OVERLAID on top of
# the pristine vendored skill — our SKILL.md wins while upstream SIBLINGS (tests.md, agents/…) are
# KEPT. Before overlaying, snapshot the pristine upstream to .claude/skill-original/<name>/
# (gitignored) so `diff .claude/skill-original/<s>/SKILL.md .claude/skill-overrides/<s>/SKILL.md`
# shows exactly our delta, and a re-vendor reveals upstream drift. Edit skills ONLY in
# skill-overrides/ — edits in .claude/skills/ are destroyed by the next run.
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
# A bad pin or an upstream rename must fail loudly, naming the skill.
rm -rf "${DEST:?}/cso"
MISSING=""
for s in restructure friction-walk diagnosing-bugs taste impeccable stageshow; do
  [ -s "$DEST/$s/SKILL.md" ] || MISSING="$MISSING $s"
done
if [ -n "$MISSING" ]; then
  echo "ERROR: no non-empty SKILL.md for:$MISSING — vendoring stopped." >&2
  exit 1
fi

echo "Vendored: diagnosing-bugs impeccable taste stageshow. Project skills: $(ls "$OVERRIDES" 2>/dev/null | tr '\n' ' ')"
node "$ROOT/scripts/sync-agent-surfaces.mjs" --write --skills-only
