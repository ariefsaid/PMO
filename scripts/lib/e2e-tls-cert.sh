#!/usr/bin/env bash
# e2e-tls-cert.sh — throwaway self-signed certificate for the e2e app servers (#3415).
#
# The e2e build must be served the way production is: over HTTP/2. `vite preview` over plain http
# is HTTP/1.1, so Chrome holds at most 6 requests to it in flight; a cold open of a heavy screen
# pulls ~230 files and its own locale files sit in that queue for 3.6-4.4 s, which is what made the
# procurement journeys read late (#3415). `preview.https` (vite.config.ts) makes Vite serve HTTP/2
# with an HTTP/1.1 fallback, as Cloudflare does in production.
#
# Prints the key path then the cert path, one line each. The pair is generated once and reused
# while it still matches, so the several Playwright processes that load the config in one run
# never race a regeneration. It lives OUTSIDE the repository by default (never committed); a
# caller that points E2E_TLS_DIR inside the tree is covered by .gitignore.
#
#   scripts/lib/e2e-tls-cert.sh           # -> <dir>/key.pem, <dir>/cert.pem (TMPDIR/pmo-e2e-tls)
set -euo pipefail

dir="${E2E_TLS_DIR:-${TMPDIR:-/tmp}/pmo-e2e-tls}"
key="$dir/key.pem"
cert="$dir/cert.pem"
mkdir -p "$dir"

pair_matches() {
  [ -s "$key" ] && [ -s "$cert" ] || return 1
  [ "$(openssl x509 -noout -modulus -in "$cert" 2>/dev/null)" = \
    "$(openssl rsa -noout -modulus -in "$key" 2>/dev/null)" ]
}

if ! pair_matches; then
  tmp="$(mktemp -d "$dir/.gen-XXXXXX")"
  trap 'rm -rf "$tmp"' EXIT
  # SANs for both loopback names Playwright and the preview server use. Valid two days: the file is
  # throwaway and regenerated whenever the pair is missing or mismatched.
  openssl req -x509 -newkey rsa:2048 -nodes -days 2 \
    -subj '/CN=localhost' \
    -addext 'subjectAltName=DNS:localhost,IP:127.0.0.1' \
    -keyout "$tmp/key.pem" -out "$tmp/cert.pem" >/dev/null 2>&1
  mv -f "$tmp/key.pem" "$key"
  mv -f "$tmp/cert.pem" "$cert"
  rm -rf "$tmp"
  trap - EXIT
fi

printf '%s\n%s\n' "$key" "$cert"
