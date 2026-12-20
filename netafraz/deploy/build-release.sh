#!/usr/bin/env bash
# ============================================================
# hiradbox — build-release.sh
# ساخت «بستهٔ انتشار واقعی»: typecheck + Vite build + کپی dist/client
# روی public_html (جایگزینی placeholder با index.html + assets/ واقعی).
#
# خروجی: dist-release/hiradbox-<SHA>.tar.gz  +  hiradbox-<SHA>.tar.gz.sha256
#   ریشهٔ archive: hiradbox-<SHA> (اتصال محتوا به SHA در run-release.sh)
#   داخل بسته: MANIFEST.sha256 (hash همهٔ فایل‌ها — اعتبارسنجی مستقل پس از استخراج)
#
# مصرف:
#   npm run release:package                  ← SHA از git rev-parse HEAD
#   bash netafraz/deploy/build-release.sh <SHA-40hex>
#
# نکته: هرگز config.local.php، var/ یا uploads/ داخل بسته قرار نمی‌گیرد.
# ============================================================
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$REPO_ROOT"

SHA="${1:-$(git rev-parse HEAD 2>/dev/null || true)}"
if [[ ! "$SHA" =~ ^[0-9a-f]{40}$ ]]; then
  echo "ERROR: SHA باید 40 کاراکتر hex باشد (git rev-parse HEAD یا آرگومان دستی)" >&2
  exit 64
fi

OUT_DIR="$REPO_ROOT/dist-release"
STAGE="$OUT_DIR/stage/hiradbox-$SHA"

echo "==> npm run build (typecheck + vite)"
npm run build

echo "==> staging $STAGE"
rm -rf "$OUT_DIR/stage"
mkdir -p "$STAGE/netafraz/app/config"
cp -a netafraz/app/src "$STAGE/netafraz/app/src"
cp -a netafraz/app/config/config.example.php "$STAGE/netafraz/app/config/config.example.php"
cp -a netafraz/public_html "$STAGE/netafraz/public_html"
# build واقعی کلاینت روی public_html می‌نشیند (index.html + assets/)
cp -a dist/client/. "$STAGE/netafraz/public_html/"

# سلامت‌سنجی داخلی: بسته نباید placeholder داشته باشد
if grep -q "HIRADBOX_PLACEHOLDER" "$STAGE/netafraz/public_html/index.html"; then
  echo "ERROR: index.html هنوز placeholder است — build کلاینت انجام نشد" >&2
  exit 65
fi
if ! compgen -G "$STAGE/netafraz/public_html/assets/*.js" >/dev/null; then
  echo "ERROR: assets/*.js در بسته نیست — build کلاینت انجام نشد" >&2
  exit 65
fi

# MANIFEST داخل بسته: sha256 همهٔ فایل‌ها (run-release پس از استخراج، مستقل از خودِ بسته، بررسی می‌کند)
(
  cd "$STAGE"
  find . -type f ! -name MANIFEST.sha256 -print0 | LC_ALL=C sort -z | xargs -0 sha256sum > MANIFEST.sha256
)
echo "MANIFEST: $(wc -l < "$STAGE/MANIFEST.sha256") فایل"

TARBALL="$OUT_DIR/hiradbox-$SHA.tar.gz"
tar -czf "$TARBALL" -C "$OUT_DIR/stage" "hiradbox-$SHA"
rm -rf "$OUT_DIR/stage"

# کنارِ بسته: فقط hash (نام فایل داخل فایل نیست — برای دانلود با نام دیگر هم قابل تطباق)
sha256sum "$TARBALL" | awk '{print $1}' > "$TARBALL.sha256"

echo "OK: $TARBALL"
echo "OK: $TARBALL.sha256 ($(cat "$TARBALL.sha256"))"
echo "نصب: bash netafraz/deploy/run-release.sh SHA=$SHA PACKAGE=$TARBALL"
echo "  (آپلود/انتشار هر دو فایل: tar.gz و tar.gz.sha256 — Cron بدون .sha256 نمی‌پذیرد)"
