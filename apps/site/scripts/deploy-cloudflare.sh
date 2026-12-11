#!/bin/bash
# Builds the site with the docs under /docs/ and deploys it to align-site.pages.dev (Cloudflare
# Pages, project align-site). Needs `wrangler login` once on this machine.
set -euo pipefail
root="$(cd "$(dirname "$0")/../../.." && pwd)"
cd "$root"
pnpm --filter @align/contracts build && pnpm --filter @align/plugin-kernel build
pnpm --filter @align/mock build && pnpm --filter @align/ui build
pnpm --filter ./apps/site build
DOCS_BASE=/docs/ pnpm --filter ./apps/docs build
rm -rf apps/site/dist/docs && cp -R apps/docs/.vitepress/dist apps/site/dist/docs
npx -y wrangler@4 pages deploy apps/site/dist --project-name align-site --branch main --commit-dirty=true
