#!/usr/bin/env bash
# Fail when an e2e spec does not correctly declare its parallel-isolation class.
# Every pmo-portal/e2e/**/*.spec.ts must carry `// @e2e-isolation: <class>` where class is one of
# read-only | self-isolated | dedicated-row | serial. `serial` specs must live under e2e/serial/.
# This is the forcing function that keeps workers:4 e2e green as new specs are added (design
# 2026-07-11-e2e-parallel-isolation). Heuristic, not a proof — see the ceiling note in the design.
# Run with --self-test to prove it catches violations.
set -euo pipefail

VALID='read-only|self-isolated|dedicated-row|serial'
# Shared SEED-PROJECT ids that specs mutate — a service-role write touching one, outside the
# serial/dedicated-row lanes, is the mode-2 collision smell. NOTE: the org id
# (00000000-…-0001) is deliberately NOT here — nearly every self-isolated spec references it to
# scope its OWN uniquely-named row, so flagging it is a false positive. P001/P002/SP-2401 are the
# heavily-read shared projects whose mutation actually collides.
SHARED_IDS='40000000-0000-0000-0000-000000000001|40000000-0000-0000-0000-000000000002|41000000-0000-0000-0000-000000000001'
# Direct-DB-write signal: the service-role admin client. Bare .insert(/.delete( are NOT used — they
# false-match HTTP clients (api.delete(mailpit)) and array/string methods. UI-driven writes are not
# statically detectable; the author classifies those (heuristic ceiling — see the design doc).
WRITE_SIGNAL='requireServiceRoleKey'
# Mailpit is one process-global inbox. Clearing it is a shared-state write even
# when the spec does not touch Postgres, so every Mailpit journey is serial.
MAILPIT_SIGNAL='clearMailpit|api/v1/messages'

check_dir() {
  local root="$1" rc=0 f tag base
  while IFS= read -r f; do
    tag=$(grep -m1 -oE "@e2e-isolation: (${VALID})" "$f" | sed -E 's/.*: //') || true
    if [[ -z "$tag" ]]; then
      echo "  MISSING/invalid @e2e-isolation tag: $f" >&2; rc=1; continue
    fi
    base="${f#"$root"/}"
    # lane consistency
    if [[ "$tag" == "serial" && "$base" != e2e/serial/* ]]; then
      echo "  serial-tagged but not under e2e/serial/: $f" >&2; rc=1
    fi
    if [[ "$tag" != "serial" && "$base" == e2e/serial/* ]]; then
      echo "  under e2e/serial/ but not tagged serial: $f" >&2; rc=1
    fi
    if [[ "$tag" != "serial" ]] && grep -qE "$MAILPIT_SIGNAL" "$f"; then
      echo "  ${tag} spec mutates the shared Mailpit inbox (use the serial lane): $f" >&2; rc=1
    fi
    # read-only must not do direct DB writes (service-role admin)
    if [[ "$tag" == "read-only" ]] && grep -qE "$WRITE_SIGNAL" "$f"; then
      echo "  read-only tag but uses the service-role admin client (a DB write): $f" >&2; rc=1
    fi
    # non-serial/non-dedicated must not service-role-write a shared SEED PROJECT
    if [[ "$tag" != "serial" && "$tag" != "dedicated-row" ]] && grep -qE "$SHARED_IDS" "$f" \
        && grep -qE "$WRITE_SIGNAL" "$f"; then
      echo "  ${tag} spec service-role-writes a SHARED seed project (use dedicated-row or serial): $f" >&2; rc=1
    fi
    # ⚑ Guard polarity: a spec must gate on whether its DEPENDENCY is present, never on which
    # environment it is in. We have shipped this backwards twice — the bench specs threw *in* CI
    # assuming CI had an ERPNext bench (#371/#372), and AC-INV-001 skipped *in* CI while being
    # permanently 503-red locally (#386). `[edge_runtime] enabled = false` and "no bench" are true
    # in BOTH places, so `process.env.CI` can never be the right question.
    # Strip comment lines first — otherwise documenting this very rule trips it.
    if grep -vE '^\s*(//|\*|/\*)' "$f" | grep -qE "process\\.env\\.CI"; then
      echo "  gates on process.env.CI — gate on the dependency instead (e.g. SUPABASE_FUNCTIONS_URL): $f" >&2; rc=1
    fi
    # ⚑ #3186: Sign out is GLOBAL — it deletes every refresh token of that user, including the shared
    # fixture session signIn() replays, so every later spec signing in as that seed user lands on /login
    # once its access token expires (long lanes). A spec may click Sign out only as its own throwaway
    # user: the last sign-in before each sign-out must not be a literal seed email.
    if grep -vE '^\s*(//|\*|/\*)' "$f" | grep -qiE "name: /\^?sign out"; then
      if awk '
        /(signIn|login)\(page, *'"'"'[^'"'"']*@(acme|pmo)\.test'"'"'/ { seed = 1; next }
        /(signIn|login)\(|\.signIn\(/ { seed = 0 }
        /^\s*(\/\/|\*)/ { next }
        /name: \/\^?sign out/ { if (seed) bad = 1 }
        END { exit bad ? 0 : 1 }' "$f"; then
        echo "  signs out as a shared seed user (global sign-out kills its fixture session) — use throwawayLike() from e2e/support/throwawaySession.ts: $f" >&2; rc=1
      fi
    fi
  done < <(find "$root/e2e" -name '*.spec.ts' | sort)
  # isVisible/isHidden/isEnabled return at once; their `timeout` option is ignored, so a call that
  # passes one reads as a wait and is not (a test race). Use expect(...).toBeVisible() etc. instead.
  # Scans specs AND support files.
  local hits
  hits=$(grep -rnE '\.(isVisible|isHidden|isEnabled)\([^)]*timeout' "$root/e2e" --include='*.ts' | grep -vE ':[0-9]+:\s*(//|\*)' || true)
  if [[ -n "$hits" ]]; then
    echo "  isVisible/isHidden/isEnabled with a timeout never waits — use a web-first expect:" >&2
    echo "$hits" | sed 's/^/    /' >&2; rc=1
  fi
  # ⚑ Profile deletes race other journeys (2026-12-04, CI round 6, AC-PAR-013): a submit for approval reads every Admin/
  # Project Manager/Finance/Executive profile and then inserts one notice each in one transaction; a cleanup that deletes a
  # profile in between fails the OTHER journey's submit (notifications_owner_id_fkey). support/jobRole.ts's cleanup retires the
  # profile from the recipient lists and waits before it deletes, so disposable users come from jobRoleUser/roleJobUser. A file
  # that deletes a profile or login itself must be on support/profile-delete-allowlist.txt (a ratchet: shrink it, never grow
  # it); a listed file that no longer deletes one fails too, so the list cannot go stale.
  local allow="$root/e2e/support/profile-delete-allowlist.txt" listed hit p
  listed=$(grep -vE '^\s*(#|$)' "$allow" 2>/dev/null || true)
  hit=$(grep -rlE "from\(['\"]profiles['\"]\)\s*\.delete\(|auth\.admin\.deleteUser" "$root/e2e" --include='*.ts' || true)
  while IFS= read -r p; do
    [[ -z "$p" || "${p#"$root"/e2e/}" == support/jobRole.ts ]] && continue
    grep -qxF "${p#"$root"/e2e/}" <<<"$listed" || { echo "  deletes a profile/login itself (use jobRoleUser's cleanup, which retires it from recipient lists first; or list it in support/profile-delete-allowlist.txt): $p" >&2; rc=1; }
  done <<<"$hit"
  while IFS= read -r p; do
    [[ -z "$p" ]] && continue
    grep -qxF "$root/e2e/$p" <<<"$hit" || { echo "  stale profile-delete allowlist entry (file no longer deletes a profile/login): $p" >&2; rc=1; }
  done <<<"$listed"
  return $rc
}

if [[ "${1:-}" == "--self-test" ]]; then
  tmp=$(mktemp -d) && trap 'rm -rf "$tmp"' EXIT
  mkdir -p "$tmp/e2e/serial"
  printf '// @e2e-isolation: read-only\n' > "$tmp/e2e/ok.spec.ts"
  check_dir "$tmp" >/dev/null || { echo "self-test FAIL: valid tree flagged" >&2; exit 1; }
  printf 'no tag here\n' > "$tmp/e2e/bad.spec.ts"
  if check_dir "$tmp" >/dev/null 2>&1; then echo "self-test FAIL: untagged not caught" >&2; exit 1; fi
  rm "$tmp/e2e/bad.spec.ts"
  printf '// @e2e-isolation: serial\n' > "$tmp/e2e/wrongdir.spec.ts"   # serial tag, not in serial/
  if check_dir "$tmp" >/dev/null 2>&1; then echo "self-test FAIL: lane mismatch not caught" >&2; exit 1; fi
  rm "$tmp/e2e/wrongdir.spec.ts"
  printf '// @e2e-isolation: read-only\nclearMailpit();\n' > "$tmp/e2e/mailpit.spec.ts"
  if check_dir "$tmp" >/dev/null 2>&1; then echo "self-test FAIL: shared Mailpit mutation not caught" >&2; exit 1; fi
  rm "$tmp/e2e/mailpit.spec.ts"
  printf '// @e2e-isolation: read-only\nconst SERVED = !process.env.CI;\n' > "$tmp/e2e/cigate.spec.ts"
  if check_dir "$tmp" >/dev/null 2>&1; then echo "self-test FAIL: process.env.CI gate not caught" >&2; exit 1; fi
  rm "$tmp/e2e/cigate.spec.ts"
  printf '// @e2e-isolation: read-only\nawait signIn(page, '"'"'pm@acme.test'"'"');\nawait page.getByRole('"'"'menuitem'"'"', { name: /sign out/i }).click();\n' > "$tmp/e2e/signout.spec.ts"
  if check_dir "$tmp" >/dev/null 2>&1; then echo "self-test FAIL: sign-out as a shared seed user not caught" >&2; exit 1; fi
  printf '// @e2e-isolation: self-isolated\nawait signIn(page, '"'"'pm@acme.test'"'"');\nawait user.signIn(page);\nawait page.getByRole('"'"'menuitem'"'"', { name: /sign out/i }).click();\nawait signIn(page, '"'"'admin@acme.test'"'"');\n' > "$tmp/e2e/signout.spec.ts"
  check_dir "$tmp" >/dev/null 2>&1 || { echo "self-test FAIL: throwaway sign-out flagged" >&2; exit 1; }
  rm "$tmp/e2e/signout.spec.ts"
  mkdir -p "$tmp/e2e/support"
  printf 'await page.getByRole("menu").isVisible({ timeout: 2000 });\n' > "$tmp/e2e/support/nowait.ts"
  if check_dir "$tmp" >/dev/null 2>&1; then echo "self-test FAIL: non-waiting isVisible with timeout not caught" >&2; exit 1; fi
  rm "$tmp/e2e/support/nowait.ts"
  printf '// @e2e-isolation: self-isolated\nawait db.auth.admin.deleteUser(id);\n' > "$tmp/e2e/del.spec.ts"
  if check_dir "$tmp" >/dev/null 2>&1; then echo "self-test FAIL: direct login delete not caught" >&2; exit 1; fi
  printf 'del.spec.ts\n' > "$tmp/e2e/support/profile-delete-allowlist.txt"
  check_dir "$tmp" >/dev/null 2>&1 || { echo "self-test FAIL: allowlisted delete flagged" >&2; exit 1; }
  printf '// @e2e-isolation: self-isolated\nawait admin.from("profiles").delete().eq("id", id);\n' > "$tmp/e2e/del.spec.ts"
  check_dir "$tmp" >/dev/null 2>&1 || { echo "self-test FAIL: allowlisted profile delete flagged" >&2; exit 1; }
  printf '// @e2e-isolation: self-isolated\n' > "$tmp/e2e/del.spec.ts"
  if check_dir "$tmp" >/dev/null 2>&1; then echo "self-test FAIL: stale allowlist entry not caught" >&2; exit 1; fi
  rm "$tmp/e2e/del.spec.ts" "$tmp/e2e/support/profile-delete-allowlist.txt"
  echo "self-test OK"; exit 0
fi

root="${1:-$(dirname "$0")/../pmo-portal}"
if check_dir "$root"; then
  echo "e2e isolation OK ($(find "$root/e2e" -name '*.spec.ts' | wc -l | tr -d ' ') specs tagged)"
else
  echo "ERROR: e2e isolation violations above — fix before pushing (see docs/e2e-parallel-conventions.md)." >&2
  exit 1
fi
