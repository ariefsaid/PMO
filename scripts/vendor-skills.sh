#!/usr/bin/env bash
# Install the skills into .claude/skills/ (gitignored: run once after cloning).
# - Three design skills are cloned from upstream at a pinned commit: impeccable, taste, stageshow.
# - Every other skill is tracked in .claude/skill-overrides/ and copied over: the project's own two,
#   and the engineering set merged from four MIT sources (.claude/skill-overrides/NOTICE.md).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DEST="$ROOT/.claude/skills"
# Orca clones .claude/skills from the main checkout, or links it when it cannot clone. A link is shared: install there.
if [ -L "$DEST" ] || [ -L "$ROOT/.agents/skills" ]; then echo "skills are linked from the main checkout; run this script there"; exit 0; fi
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
mkdir -p "$DEST"

# A linked worktree reuses the main checkout's vendored set: no nine clones per worker, and an
# upstream rename cannot leave a worker without its skills. `--fresh` clones upstream again.
MAIN="$(git -C "$ROOT" worktree list --porcelain | sed -n '1s/^worktree //p')"
REUSE=0
if [ "${1:-}" != "--fresh" ] && [ "$MAIN" != "$ROOT" ] && [ -f "$MAIN/.claude/skills/impeccable/SKILL.md" ]; then
  REUSE=1
  echo "==> reusing the vendored skills of $MAIN (run with --fresh to clone upstream)"
  # BMad links point back into .agents. Seed their targets before mirroring a new worktree.
  for source in "$MAIN/.claude/skills/"*; do
    s="$(basename "$source")"
    if [ -L "$source" ] && [ "$(readlink "$source")" = "../../.agents/skills/$s" ]; then
      if [ ! -d "$ROOT/.agents/skills/$s" ]; then
        mkdir -p "$ROOT/.agents/skills"
        cp -R "$MAIN/.agents/skills/$s" "$ROOT/.agents/skills/$s"
      fi
      [ -e "$DEST/$s" ] || ln -s "../../.agents/skills/$s" "$DEST/$s"
    else
      cp -R "$source" "$DEST/"
    fi
  done
  # The two vendored tools still supply proof scripts even when their interactive skills are parked.
  for s in taste stageshow; do
    if [ ! -d "$DEST/$s" ] && [ -d "$MAIN/.claude/skills-parked/$s" ]; then
      cp -R "$MAIN/.claude/skills-parked/$s" "$DEST/"
    fi
  done
  # Where the main checkout overlaid an override, start from its pristine snapshot so THIS
  # worktree's overrides are what gets overlaid below.
  for o in "$MAIN/.claude/skill-original"/*/; do
    [ -d "$o" ] || continue
    s="$(basename "$o")"; rm -rf "${DEST:?}/$s"; cp -R "$o" "$DEST/$s"
  done
fi

if [ "$REUSE" = 0 ]; then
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
echo "==> Emil Kowalski's design-engineering skills (emilkowalski/skills, MIT): motion, taste, layout shift"
# Web-app subset. Left out: prototype (name taken by ours), native and Swift ones, ask-* greeters.
EMIL_REV="8660acef2380863cd8a6f40febd208e4f396d0d2"
EMIL_SKILLS="emil-design-eng learn-taste animate animation-vocabulary animation-performance review-animations improve-animations find-animation-opportunities remove-animations choreograph gestures fix-layout-shift break-ui interrupt-ui pick-ui-library"
git clone --depth 1 --filter=blob:none https://github.com/emilkowalski/skills.git "$TMP/emil"
git -C "$TMP/emil" fetch --depth 1 origin "$EMIL_REV"
git -C "$TMP/emil" checkout --detach "$EMIL_REV"
for s in $EMIL_SKILLS; do
  rm -rf "${DEST:?}/$s"
  cp -R "$TMP/emil/skills/$s" "$DEST/$s"
  cp "$TMP/emil/LICENSE" "$DEST/$s/LICENSE"
  printf '%s\n' "$EMIL_REV" > "$DEST/$s/.upstream-revision"
  [ -s "$DEST/$s/SKILL.md" ] || { echo "ERROR: pinned emilkowalski/skills is missing $s; vendoring stopped." >&2; exit 1; }
done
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
for s in taste impeccable stageshow $(ls "$OVERRIDES"); do
  [ -d "$OVERRIDES/$s" ] || [ -d "$DEST/$s" ] || continue
  [ -s "$DEST/$s/SKILL.md" ] || MISSING="$MISSING $s"
done
if [ -n "$MISSING" ]; then
  echo "ERROR: no non-empty SKILL.md for:$MISSING — vendoring stopped." >&2
  exit 1
fi

echo "Cloned: impeccable taste stageshow and Emil's skills. Tracked skills: $(ls "$OVERRIDES" 2>/dev/null | tr '\n' ' ')"
# Parked skills (.claude/skills-parked.txt) leave the loaded folder; one line removed brings one back.
for s in $(grep -v '^#' "$ROOT/.claude/skills-parked.txt" 2>/dev/null); do
  [ -d "$DEST/$s" ] || continue
  mkdir -p "$ROOT/.claude/skills-parked"; rm -rf "$ROOT/.claude/skills-parked/$s"
  mv "$DEST/$s" "$ROOT/.claude/skills-parked/$s"; echo "==> parked: $s"
done
node "$ROOT/scripts/sync-agent-surfaces.mjs" --write --skills-only
