#!/usr/bin/env bash
# ============================================================
# hiradbox — export-d1.sh
# خروجی JSON از دیتابیس D1 (Cloudflare) برای انتقال به MariaDB.
# اجرا توسط «مالک»؛ هیچ توکنی در فایل/لاگ/آرگومان ذخیره نمی‌شود
# (wrangler خودش احراز هویت را از session محلی خودش برمی‌دارد).
#
# مصرف (روی سیستم خود مالک، با wrangler نصب‌شده):
#   node netafraz/tools/export-d1.sh            ← D1 از راه دور (remote)
#   bash netafraz/tools/export-d1.sh --local    ← فقط برای تست محلی
#
# خروجی: d1-export/<table>.json (فرمت خروجی wrangler: {results:[...]})
# جدول‌های نشست (sessions، login_attempts) عمداً خروجی نمی‌گیرند — سیاست انتقال:
#   نشست‌ها منتقل نمی‌شوند؛ همهٔ کاربران بعد از انتقال دوباره وارد می‌شوند.
# ============================================================
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$REPO_ROOT"

MODE="--remote"
if [[ "${1:-}" == "--local" ]]; then MODE="--local"; fi

OUT_DIR="$REPO_ROOT/d1-export"
mkdir -p "$OUT_DIR"

# جدول‌های قابل انتقال (به ترتیب منطقی؛ ترتیب INSERT در import-d1.php رعایت می‌شود)
TABLES=(
  customers
  board_rates
  cover_rates
  users
  counters
  app_settings
  quotes
  quote_snapshots
  audit_logs
)

echo "==> export D1 ($MODE) → $OUT_DIR"
for t in "${TABLES[@]}"; do
  npx wrangler d1 execute DB "$MODE" --json --command "SELECT * FROM $t" \
    > "$OUT_DIR/$t.json"
  # گزارش تعداد
  count=$(node -e "
    const d = JSON.parse(require('fs').readFileSync('$OUT_DIR/$t.json','utf8'));
    const rows = Array.isArray(d) ? (d[0]?.results ?? []) : (d.results ?? []);
    console.log(rows.length);
  ")
  echo "    $t: $count رکورد"
done

echo "==> sessions و login_attempts عمداً منتقل نمی‌شوند (سیاست: ورود مجدد همهٔ کاربران)"
echo "OK: $OUT_DIR"
