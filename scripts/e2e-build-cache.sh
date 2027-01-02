#!/usr/bin/env bash
# Content-addressed bundles: include the actual build environment and command (consent differs).
# COMPONENT_GALLERY decides whether the bundle holds the gallery page (pmo-portal/src/lib/build/componentGallery.ts).
set -euo pipefail
out=$1
shift
# CI takes the cache unconditionally. Non-CI callers opt in EXPLICITLY with E2E_BUILD_CACHE=1 (the
# box pre-build in e2e-local.sh) — never by faking CI, which the key's HEAD/env hash would betray.
if [ "${CI:-}" != "true" ] && [ "${E2E_BUILD_CACHE:-}" != "1" ]; then
  exec npx vite build --outDir "$out" "$@"
fi
key=$( { git rev-parse HEAD; if [ -f .env.local ]; then cat .env.local; fi; env | sort | sed -n -e '/^VITE_/p' -e '/^COMPONENT_GALLERY=/p'; printf '%s\n' "$out" "$*"; } | sha256sum | cut -d' ' -f1)
# RUNNER_TEMP exists only in CI; the test box exports a per-slot TMPDIR (~/tmp/s$k), so honor it
# before falling back to /tmp — box caches stay per-slot and off the shared /tmp.
cache_dir="${RUNNER_TEMP:-${TMPDIR:-/tmp}}/pmo-e2e-builds/$key"
if [ -d "$cache_dir" ]; then
  rm -rf "$out"
  cp -a "$cache_dir" "$out"
else
  npx vite build --outDir "$out" "$@"
  mkdir -p "$(dirname "$cache_dir")"
  cp -a "$out" "$cache_dir"
fi
