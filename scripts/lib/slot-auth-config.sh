#!/usr/bin/env bash
#
# slot-auth-config.sh — point a box slot's auth at that slot's OWN app origin (AC-CTM-017).
#
# The committed supabase/config.toml pins the auth site_url and the redirect allowlist at the
# common :3000 — correct for slot 1 and every Mac worktree, whose app really is on :3000. A box
# slot k>1 serves its app on 3000+(k-1)*10 (scripts/test-box-remote.sh exports that as E2E_PORT),
# and GoTrue builds the OAuth consent redirect from site_url: a slot still announcing :3000 sends
# the browser to a port where nothing runs, and the journey dies with ERR_CONNECTION_REFUSED.
# This rewrites ONLY the two live auth lines (site_url, additional_redirect_urls) of a slot's
# config copy; comments are left intact and nothing else in the file moves.
#
#   scripts/lib/slot-auth-config.sh <config.toml path> <app port>
#
# Pure file mutation — no docker, no supabase CLI, no network — so
# scripts/test-box-slot-auth.test.mjs can prove the produced config on any machine.
# Callers invoke this only for slots k>1; slot 1 and the Mac's local stack keep :3000.
set -euo pipefail

cfg="${1:-}"; port="${2:-}"
[ -f "$cfg" ] || { echo "slot-auth-config: no such config file: '$cfg'" >&2; exit 2; }
case "$port" in ''|*[!0-9]*) echo "slot-auth-config: bad port: '$port'" >&2; exit 2;; esac

tmp="$(mktemp "${cfg}.slot-auth-XXXXXX")"
trap 'rm -f "$tmp"' EXIT
# Address-scoped so only the two live config lines move (GNU and BSD sed agree on this form).
sed \
  -e "/^site_url = /s|3000|$port|g" \
  -e "/^additional_redirect_urls = /s|3000|$port|g" \
  "$cfg" > "$tmp"
mv "$tmp" "$cfg"
trap - EXIT

# Fail loudly rather than silently leaving a slot on the common port: if the anchors above no
# longer match (config.toml reshaped), site_url still says :3000 and every non-default slot's
# OAuth redirect breaks exactly as AC-CTM-017 did. Also catches a caller handing us :3000.
if ! grep -q "^site_url = \"http://127.0.0.1:$port\"$" "$cfg"; then
  echo "slot-auth-config: site_url does not name :$port after the rewrite - did the config.toml anchors move?" >&2
  exit 1
fi
