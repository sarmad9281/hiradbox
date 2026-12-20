#!/usr/bin/env bash
# ============================================================
# hiradbox — run-release.sh (bootstrap ثابت Cron انتشار)
# بخشی از release نیست: یک‌بار نصب می‌شود و هنگام swap دست نمی‌خورد
# (طبق docs/NETAFRAZ-ARCHITECTURE.md بخش ۷).
#
# مصرف (مالک در DirectAdmin Cron یا دستی):
#   ~/app/deploy/run-release.sh REPO=<owner>/<repo> SHA=<40hex> [TAG=<برچسب>]
#   ~/app/deploy/run-release.sh --rollback
#
# قواعد امنیتی:
#   - SHA الزامی است (40 کاراکتر hex)؛ نصب شاخهٔ متحرک بدون SHA ممنوع.
#   - قفل flock: اجرای همزمان → خروج بی‌صدا با کد ۷5.
#   - دانلود/استخراج/اعتبارسنجی خراب → حذف staging، خروج غیرصفر، نسخهٔ جاری دست‌نخورده.
#   - swap اتمیک با mv + rollback فوری در صورت خطا؛ config.local.php، uploads/، var/
#     هرگز جایگزین نمی‌شوند.
#   - وضعیت: var/status.json (غیرعمومی)؛ لاگ: var/logs/deploy.log.
#
# هوک‌های تست (failure injection):
#   TARBALL=/path/file.tar.gz   ← بدون دانلود، از فایل محلی
#   RELEASE_BASE=<url>          ← پایهٔ دانلود (پیش‌فرض https://codeload.github.com)
# ============================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"          # ~/app (در سرور) | netafraz/ (در مخزن)
LOCK_FILE="$APP_ROOT/var/locks/deploy.lock"
STATUS_FILE="$APP_ROOT/var/status.json"
LOG_FILE="$APP_ROOT/var/logs/deploy.log"
STAGING_ROOT="$APP_ROOT/var/deploy"
RELEASE_BASE="${RELEASE_BASE:-https://codeload.github.com}"
MIN_SIZE_KB=100                                   # کمینهٔ حجم منطقی release

mkdir -p "$(dirname "$LOCK_FILE")" "$(dirname "$LOG_FILE")" "$STAGING_ROOT"

log() { printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" >>"$LOG_FILE"; }

write_status() { # write_status <result> <exit_code> <sha> <tag>
  # status.json فقط داخل ~/app است (از وب قابل دسترسی نیست)
  printf '{"result":"%s","exitCode":%s,"sha":"%s","tag":"%s","time":"%s"}\n' \
    "$1" "$2" "${3:-}" "${4:-}" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" >"$STATUS_FILE"
}

die() { # die <code> <result> <message> [sha] [tag]
  local code="$1" result="$2" msg="$3"
  log "FAIL($code) $msg"
  write_status "$result" "$code" "${4:-}" "${5:-}"
  exit "$code"
}

# ---------- قفل اجرای همزمان ----------
exec 9>"$LOCK_FILE"
if ! flock -n 9; then
  log "SKIP: lock held (اجرای همزمان) — نسخهٔ جاری دست‌نخورده"
  exit 75   # EX_TEMPFAIL — خروج بی‌صدا
fi

# ---------- ورودی‌ها ----------
MODE="${1:-}"
if [[ "$MODE" == "--rollback" ]]; then
  log "ROLLBACK آغاز"
  [[ -d "$APP_ROOT/app/src.prev" && -d "$APP_ROOT/public_html.prev" ]] \
    || die 78 "rollback_failed" "نسخهٔ قبلی (.prev) موجود نیست"  # EX_CONFIG
  set +e
  mv "$APP_ROOT/app/src" "$APP_ROOT/app/src.rollback_tmp"
  mv "$APP_ROOT/app/src.prev" "$APP_ROOT/app/src"
  mv "$APP_ROOT/app/src.rollback_tmp" "$APP_ROOT/app/src.prev"
  mv "$APP_ROOT/public_html" "$APP_ROOT/public_html.rollback_tmp"
  mv "$APP_ROOT/public_html.prev" "$APP_ROOT/public_html"
  mv "$APP_ROOT/public_html.rollback_tmp" "$APP_ROOT/public_html.prev"
  local_rc=$?
  set -e
  if [[ $local_rc -ne 0 ]]; then
    die 69 "rollback_failed" "خطا در جابه‌جایی rollback"  # EX_UNAVAILABLE
  fi
  log "ROLLBACK ok"
  write_status "rollback_ok" 0 ""
  exit 0
fi

REPO=""; SHA=""; TAG=""
for arg in "$@"; do
  case "$arg" in
    REPO=*) REPO="${arg#REPO=}" ;;
    SHA=*)  SHA="${arg#SHA=}" ;;
    TAG=*)  TAG="${arg#TAG=}" ;;
    *) die 64 "usage" "آرگومان نامعتبر: $arg" ;;   # EX_USAGE
  esac
done

[[ -n "$REPO" && "$REPO" == */* ]] || die 64 "usage" "REPO=owner/repo الزامی است"
[[ "$SHA" =~ ^[0-9a-f]{40}$ ]] || die 64 "usage" "SHA باید 40 کاراکتر hex باشد (شاخهٔ متحرک بدون SHA ممنوع)"

log "START repo=$REPO sha=$SHA tag=$TAG"

# ---------- دریافت ----------
STAGING="$STAGING_ROOT/staging.$$"
cleanup() { rm -rf "$STAGING"; }
trap cleanup EXIT

TARBALL_PATH="${TARBALL:-}"
if [[ -z "$TARBALL_PATH" ]]; then
  TARBALL_PATH="$STAGING/release.tar.gz"
  mkdir -p "$STAGING"
  URL="$RELEASE_BASE/$REPO/tar.gz/$SHA"
  log "download $URL"
  if ! curl -fsSL --max-time 300 --retry 2 -o "$TARBALL_PATH.part" "$URL" 9>&-; then
    rm -f "$TARBALL_PATH.part"
    die 65 "download_failed" "دانلود ناموفق (قطع/404) — نسخهٔ جاری دست‌نخورده" "$SHA" "$TAG"
  fi
  # دانلود نیمه‌کاره: حداقل اندازه + سلامت tar
  size_kb=$(du -k "$TARBALL_PATH.part" | cut -f1)
  if [[ "$size_kb" -lt 10 ]]; then
    rm -f "$TARBALL_PATH.part"
    die 65 "download_failed" "فایل دانلودشده خیلی کوچک است (قطع دانلود)" "$SHA" "$TAG"
  fi
  mv "$TARBALL_PATH.part" "$TARBALL_PATH"
fi

# ---------- اعتبارسنجی ----------
if ! tar -tzf "$TARBALL_PATH" >/dev/null 2>&1; then
  die 66 "invalid_archive" "tar سالم نیست (فایل خراب/نیمه‌کاره) — staging حذف شد" "$SHA" "$TAG"
fi

mkdir -p "$STAGING/extract"
if ! tar -xzf "$TARBALL_PATH" -C "$STAGING/extract" 2>/dev/null; then
  die 66 "invalid_archive" "استخراج ناموفق — staging حذف شد" "$SHA" "$TAG"
fi

# ریشهٔ archive باید `<repo>-<sha>` باشد (نام codeload) → اتصال محتوا به SHA
ROOT_DIR="$(find "$STAGING/extract" -mindepth 1 -maxdepth 1 -type d | head -1 || true)"
[[ -n "$ROOT_DIR" ]] || die 66 "invalid_archive" "ساختار archive نامعتبر" "$SHA" "$TAG"
ROOT_NAME="$(basename "$ROOT_DIR")"
if [[ "$ROOT_NAME" != *"-$SHA" && "$ROOT_NAME" != *"$SHA"* ]]; then
  die 66 "sha_mismatch" "نام ریشهٔ archive با SHA درخواستی نمی‌خواند: $ROOT_NAME" "$SHA" "$TAG"
fi

NEW_SRC="$ROOT_DIR/netafraz/app/src"
NEW_WEB="$ROOT_DIR/netafraz/public_html"
for f in "$NEW_SRC/bootstrap.php" "$NEW_WEB/api.php" "$NEW_WEB/.htaccess"; do
  [[ -f "$f" ]] || die 66 "missing_signature" "فایل امضایی یافت نشد: ${f#$ROOT_DIR/}" "$SHA" "$TAG"
done
size_kb=$(du -sk "$NEW_SRC" "$NEW_WEB" | awk '{s+=$1} END {print s}')
[[ "$size_kb" -ge "$MIN_SIZE_KB" ]] || die 66 "too_small" "حجم release غیرمنطقی است (${size_kb}KB)" "$SHA" "$TAG"

# ---------- swap اتمیک با rollback فوری ----------
log "swap آغاز (src ${size_kb}KB)"
set +e
rm -rf "$APP_ROOT/app/src.prev" "$APP_ROOT/public_html.prev"
mv "$APP_ROOT/app/src" "$APP_ROOT/app/src.prev"
rc1=$?
mv "$NEW_SRC" "$APP_ROOT/app/src"
rc2=$?
if [[ $rc1 -ne 0 || $rc2 -ne 0 ]]; then
  # rollback فوری
  [[ -d "$APP_ROOT/app/src.prev" && ! -d "$APP_ROOT/app/src" ]] && mv "$APP_ROOT/app/src.prev" "$APP_ROOT/app/src"
  set -e
  die 67 "swap_failed" "خطا در جابه‌جایی app/src — rollback شد" "$SHA" "$TAG"
fi
mv "$APP_ROOT/public_html" "$APP_ROOT/public_html.prev"
rc3=$?
mv "$NEW_WEB" "$APP_ROOT/public_html"
rc4=$?
if [[ $rc3 -ne 0 || $rc4 -ne 0 ]]; then
  [[ -d "$APP_ROOT/public_html.prev" && ! -d "$APP_ROOT/public_html" ]] && mv "$APP_ROOT/public_html.prev" "$APP_ROOT/public_html"
  # برگرداندن src به حالت قبلی
  rm -rf "$APP_ROOT/app/src"
  mv "$APP_ROOT/app/src.prev" "$APP_ROOT/app/src"
  set -e
  die 67 "swap_failed" "خطا در جابه‌جایی public_html — هر دو برگردانده شد" "$SHA" "$TAG"
fi
set -e

log "OK sha=$SHA (prev نگه داشته شد: app/src.prev + public_html.prev)"
write_status "ok" 0 "$SHA" "$TAG"
exit 0
