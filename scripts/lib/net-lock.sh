#!/usr/bin/env bash
#
# net-lock.sh — box-wide reader/writer lock around Docker's host-interface churn.
#
# On the shared test box every slot runs its own Supabase Docker stack. When ANY
# stack starts, stops or resets its DB container, Docker creates and destroys veth
# interfaces on the host; each change is a netlink event, and Chromium aborts every
# in-flight request on one (net::ERR_NETWORK_CHANGED) — so one slot's reset can fail
# another slot's browser run mid-journey (2 Dec, contabo-test2 slot 4: 77 asset
# loads failed, a lazy chunk import crashed the page, two journeys red that pass
# elsewhere). This wrapper is the smallest fix that holds: every container
# create/destroy step takes the box-wide lock EXCLUSIVE; the Playwright phase of an
# e2e run takes it SHARED for its whole duration (scripts/e2e-local.sh), so
# interface churn and in-flight requests never overlap. The lock is an ADVISORY
# flock(1) on the box-wide path PMO_NET_LOCK (~/net.lock, exported by
# scripts/test-box-remote.sh); the kernel releases it the instant the holding
# process exits (crash included), so there is never a stale lock to clean up.
#
#   scripts/lib/net-lock.sh x <command...>   # exclusive: supabase start/stop/db reset
#   scripts/lib/net-lock.sh s <command...>   # shared: the Playwright phase
#
# Pass-through no-op when PMO_NET_LOCK is unset (a lone machine has one stack and no
# second slot to churn it) or when flock(1) is missing (macOS ships none). Shared
# holders run concurrently; a shared hold makes a writer WAIT for the whole phase —
# that serialization is the fix, not a bug.
#
# ── ACQUISITION ORDER: db -> net (net is always INSIDE a slot's db lock) ──
# Callers take their per-slot with-db-lock.sh hold first and this lock inside it;
# never the reverse, so no cross-lock cycle can form.
set -euo pipefail

DIR="$(cd "$(dirname "$0")" && pwd)"

# Real-process checks (temp lock paths only; CI's "Lock wrapper process tests" discovers them).
if [ "${1:-}" = "--self-test" ]; then
  exec python3 "$DIR/../tests/test_net_lock.py" -v
fi

[ "$#" -ge 2 ] || { echo "usage: $0 <s|x> <command...>   (s = shared, x = exclusive)" >&2; exit 2; }
mode="$1"; shift
case "$mode" in
  s|x) ;;
  *) echo "net-lock: mode must be s (shared) or x (exclusive), got '$mode'" >&2; exit 2 ;;
esac

if [ -z "${PMO_NET_LOCK:-}" ] || ! command -v flock >/dev/null 2>&1; then
  exec "$@"
fi
exec flock "-$mode" "$PMO_NET_LOCK" "$@"
