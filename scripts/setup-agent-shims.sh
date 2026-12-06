#!/usr/bin/env bash
# Wire the agent shims onto PATH for every shell an Orca worker or the main session spawns.
#
#   scripts/setup-agent-shims.sh              install (idempotent — run once per machine)
#   scripts/setup-agent-shims.sh --uninstall  remove exactly what install added
#   scripts/setup-agent-shims.sh --check      report drift between the repo copies and the
#                                             installed copies (rc 1 on drift / not installed)
#   scripts/setup-agent-shims.sh --self-test  prove install/idempotency/uninstall and fresh-shell
#                                             resolution inside throwaway homes (never the real one)
#
# What install does:
#   1. syncs scripts/agent-git-shim/{git,pkill,killall} into $HOME/.orca/agent-shims/
#      (a stable location that survives worktree removal);
#   2. writes a managed PATH block into $HOME/.zshenv AND $HOME/.zprofile.
#
# Why both rc files: a block in .zshenv alone LOSES on login shells — /etc/zprofile's
# path_helper re-prepends /usr/bin ahead of it (measured 2026-12-01: in `zsh -l -c` the shim
# dir landed 10 positions behind /usr/bin). .zprofile runs after path_helper and IS read by
# login non-interactive shells (`zsh -l -c`, which .zshrc is NOT — zsh sources .zshrc only
# when interactive), so the pair covers every spawn: login `zsh -l -c` (workers) via
# .zprofile, non-login `zsh -c` via .zshenv, interactive shells via either.
#
# The shims enforce only in agent sessions (ORCA_AGENT_SESSION_ID set): every Orca worker,
# sub-worker and the main session carries it; the owner's own shell keeps the documented escape
# hatch. Per-dispatch `PATH="$PWD/scripts/agent-git-shim:$PATH"` stays valid as defense in depth.
set -euo pipefail

script_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
repo_dir=$(CDPATH= cd -- "$script_dir/.." && pwd)
src_dir="$repo_dir/scripts/agent-git-shim"
# Derived from the CURRENT $HOME — self_test reassigns HOME to a throwaway dir and must aim
# every path at that home, so these are set via set_paths, never frozen at startup.
shim_home=
zshenv=
zprofile=
set_paths() {
  shim_home="$HOME/.orca/agent-shims"
  zshenv="$HOME/.zshenv"
  zprofile="$HOME/.zprofile"
}
set_paths
START='# >>> agent-shims (scripts/setup-agent-shims.sh) — managed block, do not edit >>>'
END='# <<< agent-shims (scripts/setup-agent-shims.sh) <<<'

sync_shims() {
  [ -d "$src_dir" ] || { echo "✗ shims not found at $src_dir" >&2; exit 1; }
  mkdir -p "$shim_home"
  local name
  for name in git pkill killall; do
    cp "$src_dir/$name" "$shim_home/$name"
    chmod 755 "$shim_home/$name"
  done
}

block_content() {
  printf '%s\n%s\n%s\n%s\n' \
    "$START" \
    '# Orca agent shims: git --no-verify refusal + pkill/killall name-kill refusal in agent sessions.' \
    'export PATH="$HOME/.orca/agent-shims:$PATH"' \
    "$END"
}

# F6/F3 gate: a start marker without its end marker (hand-edited or a truncated write) means a
# block-removal would eat every user line after it. Refuse BEFORE touching anything.
validate_rc_files() {
  local file rc=0
  for file in "$zshenv" "$zprofile"; do
    [ -f "$file" ] || continue
    if grep -qF "$START" "$file" && ! grep -qF "$END" "$file"; then
      echo "✗ $file has a start marker without its end marker — refusing to remove; fix or remove the block by hand" >&2
      rc=1
    fi
  done
  if [ "$rc" -eq 0 ]; then return 0; fi
  return 1
}

ensure_block() {
  local file=$1
  [ -f "$file" ] || : > "$file"
  if grep -qF "$START" "$file"; then
    grep -qF "$END" "$file" || { echo "✗ $file has a start marker without its end marker — fix it by hand or --uninstall" >&2; exit 1; }
    return 0
  fi
  [ -s "$file" ] && printf '\n' >> "$file"
  block_content >> "$file"
}

remove_block() {
  local file=$1
  [ -f "$file" ] || return 0
  local tmp
  tmp=$(mktemp "${file}.shims-XXXXXX")
  # Drop the block and the blank separator line install put in front of it (buffered prev-line
  # pattern: awk cannot unprint, so hold one line back until the next line is known).
  awk -v start="$START" -v endmark="$END" '
    BEGIN { skip = 0; haveprev = 0 }
    function flushprev() { if (haveprev) print prev; haveprev = 0 }
    index($0, start) == 1 {
      if (haveprev && prev == "") { haveprev = 0 } else { flushprev() }
      skip = 1; next
    }
    skip { if (index($0, endmark) == 1) skip = 0; next }
    { flushprev(); prev = $0; haveprev = 1 }
    END { flushprev() }
  ' "$file" > "$tmp"
  local content
  content=$(cat "$tmp")
  rm -f "$tmp"
  if [ -z "$content" ]; then
    rm -f "$file" # the file only ever held our block — we created it, we remove it
  else
    printf '%s\n' "$content" > "$file"
  fi
}

install_all() {
  validate_rc_files || return 1 # F6: before ANY mutation, so a bad marker leaves no partial state
  sync_shims
  ensure_block "$zshenv"
  ensure_block "$zprofile"
  echo "✓ agent shims synced to $shim_home"
  echo "✓ PATH block ensured in $zshenv and $zprofile"
  echo "  New agent sessions pick this up on their next spawn; already-running ones on restart."
}

uninstall_all() {
  validate_rc_files || return 1 # F3: refuse before removing — a stray marker protects user lines
  remove_block "$zshenv"
  remove_block "$zprofile"
  rm -rf "$shim_home"
  echo "✓ removed the agent-shims PATH block from $zshenv and $zprofile and the shim dir"
}

# Report drift between the repo copies and the installed copies (the installed shims are copies,
# not symlinks — a repo edit is not live until a reinstall). rc 1 on drift or on not-installed.
check_all() {
  if [ ! -d "$shim_home" ]; then
    echo "✗ not installed: $shim_home is missing (run without --check to install)"
    return 1
  fi
  local name bad=0
  for name in git pkill killall; do
    if [ ! -f "$shim_home/$name" ]; then
      echo "✗ drift: $shim_home/$name is missing"
      bad=1
    elif ! cmp -s "$src_dir/$name" "$shim_home/$name"; then
      echo "✗ drift: $shim_home/$name differs from $src_dir/$name — rerun install to resync"
      bad=1
    fi
  done
  if [ "$bad" -eq 0 ]; then
    echo "✓ installed shims match the repo copies ($shim_home)"
    return 0
  fi
  return 1
}

self_test() {
  local saved_home=$HOME failures=0 probe tmp
  tmp=$(mktemp -d "${TMPDIR:-/tmp}/agent-shims-selftest.XXXXXX")
  tmp=$(CDPATH= cd -- "$tmp" && pwd -P) # TMPDIR can end in a slash — normalize before use
  HOME=$tmp
  set_paths
  pass() { echo "  ✓ $1"; }
  fail() { echo "  ✗ $1" >&2; failures=$((failures + 1)); }

  install_all >/dev/null
  local name
  for name in git pkill killall; do
    [ -x "$shim_home/$name" ] && pass "synced executable $shim_home/$name" || fail "$name missing/not executable"
  done
  if grep -qF "$START" "$zshenv" && grep -qF "$START" "$zprofile"; then
    pass "managed block present in .zshenv and .zprofile"
  else
    fail "managed block missing from an rc file"
  fi

  install_all >/dev/null
  [ "$(grep -cF "$START" "$zshenv")" = 1 ] && [ "$(grep -cF "$START" "$zprofile")" = 1 ] &&
    pass "second install is idempotent (one block per file)" ||
    fail "second install duplicated the block"

  if command -v zsh >/dev/null 2>&1; then
    probe=$(zsh -l -c 'command -v pkill')
    [ "$probe" = "$shim_home/pkill" ] && pass "fresh zsh -l resolves the shim" ||
      fail "fresh zsh -l resolved pkill to '$probe' (path_helper burial?)"
    # Capture output and status separately: the shim exits 1 when it blocks (correctly!), and
    # pipefail would turn the probe pipeline false on that honest exit regardless of the match.
    probe_rc=0
    probe_out=$(ORCA_AGENT_SESSION_ID=agent-shim-proof zsh -l -c 'pkill -f definitely-not-a-real-process-0123456789' 2>&1) || probe_rc=$?
    if [ "$probe_rc" -ne 0 ] && printf '%s' "$probe_out" | grep -i blocked >/dev/null; then
      pass "fresh zsh -l with ORCA_AGENT_SESSION_ID blocks name-based pkill"
    else
      fail "agent-session pkill was not blocked in a fresh login shell"
    fi
    probe_rc=0
    probe_out=$(env -u ORCA_AGENT_SESSION_ID zsh -l -c 'pkill -f definitely-not-a-real-process-0123456789' 2>&1) || probe_rc=$?
    if printf '%s' "$probe_out" | grep -i blocked >/dev/null; then
      fail "pkill blocked outside an agent session (escape hatch lost)"
    else
      pass "fresh zsh -l without the agent variable passes through"
    fi
  else
    echo "  (zsh not installed — shell-resolution probes skipped)"
  fi

  uninstall_all >/dev/null
  [ ! -e "$shim_home" ] && pass "uninstall removed the shim dir" || fail "shim dir survived uninstall"
  if ! grep -qF "$START" "$zshenv" 2>/dev/null && ! grep -qF "$START" "$zprofile" 2>/dev/null; then
    pass "uninstall removed the managed blocks"
  else
    fail "a managed block survived uninstall"
  fi

  HOME=$saved_home
  set_paths
  rm -rf "$tmp"
  if [ "$failures" -eq 0 ]; then
    echo "setup-agent-shims self-test ok"
    return 0
  fi
  echo "setup-agent-shims self-test FAILED ($failures)" >&2
  return 1
}

case "${1:-}" in
  --uninstall) uninstall_all ;;
  --check) check_all ;;
  --self-test) self_test ;;
  '') install_all ;;
  *) echo "usage: $0 [--uninstall|--check|--self-test]" >&2; exit 2 ;;
esac
