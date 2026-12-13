#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WORKSPACE="${PROPR_WORKSPACE:-$(cd "$SCRIPT_DIR/.." && pwd)}"
PROPR_CACHE_DIR="${PROPR_CACHE_DIR:-/tmp/propr-setup-cache}"

if ! command -v node >/dev/null 2>&1 || ! node -e '
  const [major, minor] = process.versions.node.split(".").map(Number);
  process.exit((major === 24 && minor >= 15) || major >= 26 ? 0 : 1);
'; then
  echo "Workspace setup requires Node.js 24.15+ within 24.x or Node.js 26+. Current version: $(node -v 2>/dev/null || echo missing)" >&2
  exit 1
fi

export npm_config_cache="$PROPR_CACHE_DIR/npm"
mkdir -p "$npm_config_cache"

npm ci --prefix "$WORKSPACE"
npm ci --prefix "$WORKSPACE/cors-proxy-worker"
npm ci --prefix "$WORKSPACE/cloudflare-worker"
