#!/usr/bin/env bash
# Reproducible disposable integration harness for D1/Worker ⇄ PHP/MariaDB API parity.
# Only CI disposable databases and synthetic credentials are used.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
: "${MARIADB_ROOT_PASSWORD:?MARIADB_ROOT_PASSWORD must be set for the disposable CI MariaDB service}"

if [[ -e .dev.vars || -e netafraz/app/config/config.local.php ]]; then
  echo 'Refusing to overwrite local configuration files.' >&2
  exit 2
fi

mkdir -p netafraz/app/config
cleanup() {
  local result=$?
  if (( result != 0 )); then
    echo "Parity harness failed (exit ${result}); service logs follow:" >&2
    for log in "${RUNNER_TEMP:-/tmp}/wrangler-parity.log" "${RUNNER_TEMP:-/tmp}/php-parity.log"; do
      if [[ -f "$log" ]]; then
        local details
        details="$(tail -c 6000 "$log" | tr '\n' ' ' | sed 's/%/%25/g; s/\r/%0D/g')"
        echo "::error title=Parity service log::${details}"
        cat "$log" >&2
      fi
    done
  fi
  [[ -n "${WRANGLER_PID:-}" ]] && kill "$WRANGLER_PID" 2>/dev/null || true
  [[ -n "${PHP_PID:-}" ]] && kill "$PHP_PID" 2>/dev/null || true
  wait "${WRANGLER_PID:-}" 2>/dev/null || true
  wait "${PHP_PID:-}" 2>/dev/null || true
  rm -f .dev.vars netafraz/app/config/config.local.php
}
trap cleanup EXIT

# Isolated credentials: never used outside CI test instances.
cat > .dev.vars <<'EOF'
SESSION_SECRET=ci-parity-only-session-secret-0123456789
EOF
cat > netafraz/app/config/config.local.php <<'PHP'
<?php
return [
  'db' => [
    'host' => '127.0.0.1', 'port' => 3306, 'database' => 'hiradbox_parity',
    'name' => 'hiradbox_parity', 'user' => 'root', 'username' => 'root',
    'password' => getenv('MARIADB_ROOT_PASSWORD'),
  ],
  'sessionSecret' => 'ci-parity-only-session-secret-0123456789',
  'environment' => 'development',
  'uploadsPath' => __DIR__ . '/../uploads',
  'varPath' => __DIR__ . '/../var',
];
PHP

# Create fresh schemas in disposable engines.
mysql --protocol=tcp -h 127.0.0.1 -uroot -p"$MARIADB_ROOT_PASSWORD" -e 'CREATE DATABASE hiradbox_parity CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;'
for migration in migrations-mariadb/0001_initial_schema.sql migrations-mariadb/0002_seed_settings.sql migrations-mariadb/0003_primary_account_permissions.sql migrations-mariadb/0004_order_pricing.sql; do
  mysql --protocol=tcp -h 127.0.0.1 -uroot -p"$MARIADB_ROOT_PASSWORD" hiradbox_parity < "$migration"
done
npx wrangler d1 migrations apply DB --local

# Build static assets for Wrangler's configured assets binding.
npm run build

npx wrangler dev --local --ip 127.0.0.1 --port 8787 > "$RUNNER_TEMP/wrangler-parity.log" 2>&1 &
WRANGLER_PID=$!
php -S 127.0.0.1:8090 -t netafraz/public_html netafraz/public_html/router.php > "$RUNNER_TEMP/php-parity.log" 2>&1 &
PHP_PID=$!

wait_for_url() {
  local url="$1"
  for _ in $(seq 1 60); do
    if curl --silent --show-error --fail "$url" >/dev/null 2>&1; then return 0; fi
    sleep 1
  done
  echo "Timed out waiting for $url" >&2
  cat "$RUNNER_TEMP/wrangler-parity.log" "$RUNNER_TEMP/php-parity.log" >&2 || true
  return 1
}
wait_for_url http://127.0.0.1:8787/api/health/live
wait_for_url http://127.0.0.1:8090/api/health/live

set +e
HIRADBOX_PARITY=1 \
PARITY_D1_BASE=http://127.0.0.1:8787 \
PARITY_PHP_BASE=http://127.0.0.1:8090 \
npm run test:parity > "$RUNNER_TEMP/parity-test.log" 2>&1
parity_status=$?
set -e
cat "$RUNNER_TEMP/parity-test.log"
if (( parity_status != 0 )); then
  details="$(tail -c 6000 "$RUNNER_TEMP/parity-test.log" | tr '\n' ' ' | sed 's/%/%25/g; s/\r/%0D/g')"
  echo "::error title=API parity assertion details::${details}"
  exit "$parity_status"
fi
