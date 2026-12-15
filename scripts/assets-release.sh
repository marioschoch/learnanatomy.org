#!/usr/bin/env bash
# Publishes the generated assets that git does not hold (public/models/, public/thumbs/) as a GitHub Release, and
# points .assets-version at it. The deploy workflow (.github/workflows/deploy.yml) builds with that release.
#
# Run it after `npm run assets:build` or `npm run seo:thumbs`, then commit .assets-version: the push deploys the
# site with the new assets.
#
#   scripts/assets-release.sh
#
# Needs the GitHub CLI, signed in: brew install gh && gh auth login
#
# In an iCloud-synced folder, files iCloud has offloaded are fetched one by one while packing, which can take hours
# for the ~5 000 page images. Right-click public/ in Finder → "Keep Downloaded" first.
set -euo pipefail
cd "$(dirname "$0")/.."

command -v gh >/dev/null || { echo 'Needs the GitHub CLI: brew install gh && gh auth login' >&2; exit 1; }
test -f public/models/manifest.json || { echo 'public/models/ is empty: run npm run assets:build first' >&2; exit 1; }
test -d public/thumbs || { echo 'public/thumbs/ is missing: run npm run seo:thumbs first' >&2; exit 1; }

tag="assets-$(date -u +%Y%m%d-%H%M)"
# Outside the repo: the project may sit in an iCloud-synced folder.
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

# No macOS metadata (._ files, xattrs) and no iCloud conflict copies ("name 2.webp").
COPYFILE_DISABLE=1 tar --no-xattrs -czf "$tmp/site-assets.tar.gz" \
  --exclude='.DS_Store' --exclude='* [0-9]' --exclude='* [0-9].*' \
  public/models public/thumbs

gh release create "$tag" "$tmp/site-assets.tar.gz" \
  --title "Generated assets $tag" \
  --notes 'public/models/ and public/thumbs/ for the deploy workflow. Licences: assets.LICENSE and ATTRIBUTION.md in the repository.' \
  --latest=false

echo "$tag" > .assets-version
echo "Released $tag. Commit .assets-version to deploy with it."
