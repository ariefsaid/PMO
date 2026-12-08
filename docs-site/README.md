# PMO docs site

The user guide as a website, built with [Starlight](https://starlight.astro.build) (Astro).

**Write pages in `docs/user-guide/`, not here.** `npm run sync` (run automatically before `dev`
and `build`) copies them into `src/content/docs/` (gitignored): each page's first `# Heading`
becomes its title, and relative `.md` links become site links. The page's `## Bahasa Indonesia`
part becomes a separate page under `/id/`, so the header's language menu switches between the two. The sidebar groups are in
`astro.config.mjs`; a new page in an existing folder shows up on its own, while a new folder needs
a line there.

```
npm ci          # lock was generated on Linux; regenerate it only in a node:22 container
npm run dev     # http://localhost:4321
npm run build   # static site in dist/
npm test        # converter tests
```

⚑ This repo is public, and so is everything this site publishes. Keep it to user-facing guides.

## Publishing

Cloudflare Pages project `pmo-docs` builds the branch `docs-live` and serves it at
`docs.pmo-portal.com` (also `pmo-docs-3f0.pages.dev`). Preview builds are off, so no other branch builds. No CI workflow runs on `docs-live`, and only a move of that branch deploys
the site.

To publish, move `docs-live` to the commit you want live, usually the `main` tip after a release:

```
gh api -X PATCH repos/ariefsaid/PMO/git/refs/heads/docs-live -f sha=$(git rev-parse origin/main)
```

The call refuses anything except a fast-forward, so a publish never drops a commit.

## Cloudflare Pages setup

| Setting | Value |
|---|---|
| Production branch | `docs-live` |
| Root directory | `docs-site` |
| Build command | `npm run build` |
| Build output directory | `dist` |
| Environment variable | `NODE_VERSION` = `22` |
| Preview deployments | None |
| Custom domain | `docs.pmo-portal.com` |

The build reads `../docs/user-guide`, so the project needs the whole repo checkout (the default).
