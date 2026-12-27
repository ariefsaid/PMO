#!/usr/bin/env bash
# CI only: free the Supabase host ports (54321-54329) before `supabase start`.
# They sit inside the runner's ephemeral range, so an outbound connection can hold one when a container binds it
# ('address already in use': 54324 in run 43675525098, 54322 in runs 43688317045 and 52071802153). Reserving stops new
# connections from taking one. A connection that is older than the reservation keeps its port, so it is closed here; its
# owner reconnects from another port. Nothing listens on these ports yet, and only outbound connections are closed.
set -euo pipefail
[ "${CI:-}" = true ] || { echo "ci-free-db-ports: for CI machines only" >&2; exit 2; }
sudo sysctl -w net.ipv4.ip_local_reserved_ports=54320-54329
range='( sport >= :54320 and sport <= :54329 )'
sudo ss -Htnp state connected "$range"
sudo ss -K state connected "$range" > /dev/null
