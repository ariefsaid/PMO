#!/usr/bin/env bash
# Add a library part (shadcn or ReUI) without the three traps the raw CLI falls into here:
# it adds a bogus "cn" dependency, it offers to overwrite parts we already have, and it can append
# colour variables to index.css that clash with ours. A part that needs a package the project does not
# declare (drag and drop, virtual rows) will fail typecheck: delete that file or add the package with
# scripts/relock.sh.
#   scripts/ui-add.sh card badge            shadcn parts
#   scripts/ui-add.sh @reui/data-grid-pagination
set -euo pipefail
[ $# -gt 0 ] || { echo "usage: scripts/ui-add.sh <part>..." >&2; exit 2; }
cd "$(dirname "$0")/../pmo-portal"
git diff --quiet -- package.json package-lock.json || { echo "package.json or the lock file has changes; commit or revert them first" >&2; exit 1; }
cp index.css "${TMPDIR:-/tmp}/ui-add-index.css"
(yes n || true) | npx --yes shadcn@latest add "$@"
git checkout -- package.json package-lock.json   # the lock file is never regenerated on a Mac
rm -rf node_modules/cn
cp "${TMPDIR:-/tmp}/ui-add-index.css" index.css    # our theme stays; a part needing a new variable says so at render
grep -rl 'from "cn"' src/components | xargs -I{} sed -i.bak 's#from "cn"#from "@/src/components/shadcn/cn"#' {} 2>/dev/null || true
find src/components -name '*.bak' -delete
npm ci --silent   # the installer prunes node_modules to its own idea of the dependencies; put them back from the lock file
echo "Added. New files:"; git status --short -- src/components | grep '^??' || true
