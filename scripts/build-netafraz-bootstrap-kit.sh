#!/usr/bin/env bash
# Build the tiny one-time Cron bootstrap archive for a specific immutable commit.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SHA="${1:-${GITHUB_SHA:-}}"
if [[ ! "$SHA" =~ ^[0-9a-f]{40}$ ]]; then
  echo "ERROR: SHA must be exactly 40 lowercase hex characters" >&2
  exit 64
fi

OUT_DIR="$REPO_ROOT/dist-release"
KIT_NAME="hiradbox-netafraz-bootstrap-${SHA}.zip"
KIT_PATH="$OUT_DIR/$KIT_NAME"
STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT

mkdir -p "$OUT_DIR" "$STAGE/app/src" "$STAGE/app/config"
cp "$REPO_ROOT/netafraz/deploy/deploy_bootstrap.php" "$STAGE/deploy_bootstrap.php"
printf '{"sha":"%s"}\n' "$SHA" > "$STAGE/deploy_target.json"
: > "$STAGE/app/src/.keep"
cp "$REPO_ROOT/netafraz/app/config/config.example.php" "$STAGE/app/config/config.example.php"
cat > "$STAGE/START.txt" <<EOF
HiradBox Netafraz one-time Cron bootstrap
Release commit: $SHA

Extract this ZIP in the DirectAdmin domain folder that CONTAINS public_html.
It supplies only the bootstrap PHP script, its immutable release target, the empty initial app/src directory, and a config template. The app package itself is downloaded and installed by the one-time Cron job.

Before Cron: create app/config/config.local.php privately from config.example.php and fill in the database settings on the host. Never send secrets in chat.
The Cron job is temporary. After status result=ok, remove that job manually in DirectAdmin.
EOF

rm -f "$KIT_PATH"
(
  cd "$STAGE"
  zip -qr "$KIT_PATH" .
)
echo "OK: $KIT_PATH"
