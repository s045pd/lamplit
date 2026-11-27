#!/bin/sh
# Double-click in Finder, or run ./Deploy.command in a macOS or Linux shell:
# puts Lamplit on your own Cloudflare account (deploy.mjs explains each step).
set -eu
cd "$(dirname "$0")"
if ! command -v node >/dev/null 2>&1; then
  echo "Install Node.js 22 or later from https://nodejs.org/ and open this file again." >&2
  exit 1
fi
if ! node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 22 ? 0 : 1)'; then
  echo "Lamplit needs Node.js 22 or later (this is $(node -v)). Update it from https://nodejs.org/ and open this file again." >&2
  exit 1
fi
exec node app/deploy.mjs "$@"
