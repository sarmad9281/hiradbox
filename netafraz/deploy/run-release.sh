#!/usr/bin/env bash
# ============================================================
# hiradbox — run-release.sh (bootstrap ثابت Cron انتشار)
# بخشی از release نیست: یک‌بار نصب می‌شود و هنگام swap دست نمی‌خورد
# (طبق docs/NETAFRAZ-ARCHITECTURE.md بخش ۷).
#
# مصرف (مالک در DirectAdmin Cron یا دستی):
#   ~/app/deploy/run-release.sh SHA=<40hex> [TAG=<برچسب>] PACKAGE=/مسیر/بسته.tar.gz
#   ~/app/deploy/run-release.sh SHA=<40hex> [TAG=<برچسب>] URL=https://…/بسته.tar.gz
#   ~/app/deploy/run-release.sh --rollback
#
# بستهٔ انتشار: خروجی `npm run release:package` (build واقعی Vite — نه منبع خام).
# نصبِ منبع خام/placeholder هرگز پذیرفته نمی‌شود (اعتبارسنجی asset واقعی).
#
# قواعد امنیتی:
#   - SHA الزامی است (40 کاراکتر hex)؛ نصب شاخهٔ متحرک بدون SHA ممنوع.
#   - احراز هویت ندارد: فقط مخزن/میزبان عمومی یا بستهٔ آپلودشدهٔ توسط مالک (PACKAGE=).
#     هیچ توکنی در URL، فرمان، لاگ یا فایل مخزن نگرفته و ذخیره نمی‌شود.
#   - قفل flock: اجرای همزمان → خروج بی‌صدا با کد ۷5.
#   - دانلود/استخراج/اعتبارسنجی خراب → حذف staging، خروج غیرصفر، نسخهٔ جاری دست‌نخورده.
#   - تأیید رمزنگارانهٔ اتصال به commit: (۱) .sha256 جداگانه از کانال مستقل + (۲) نام ریشه
#     دقیقاً hiradbox-<SHA> + (۳) MANIFEST.sha256 داخل بسته (hash همهٔ فایل‌ها پس از استخراج).
#     بدون فایل .sha256 نصب متوقف می‌شود (missing_checksum).
#   - swap اتمیک با mv + rollback فوری؛ config.local.php و var/ جایگزین نمی‌شوند؛
#     public_html/uploads در هر سه حالت (موفق/شکست/rollback) حفظ می‌شود.
#   - وضعیت: var/status.json (غیرعمومی)؛ لاگ: var/logs/deploy.log.
#
# هوک‌های تست (failure injection — فقط برای تست‌ها):
#   TARBALL / PACKAGE=<file>   ← بدون دانلود، از فایل محلی
#   URL=<url>                  ← دانلود بسته از آدرس عمومی
#   RELEASE_BASE=<url>         ← پایهٔ دانلود (میزبان جایگزین برای تست)
#   TEST_FAIL_STAGE=after_src_prev|after_web_prev ← شبیه‌سازی شکست حین swap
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
  # uploads فعلی (شامل فایل‌های آپلودی بعد از آخرین انتشار) قبل از جابه‌جایی نگه داشته می‌شود
  KEEP_UPLOADS="$STAGING_ROOT/uploads.keep.$$"
  rm -rf "$KEEP_UPLOADS"
  if [[ -d "$APP_ROOT/public_html/uploads" ]]; then
    cp -a "$APP_ROOT/public_html/uploads" "$KEEP_UPLOADS"
  fi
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
    rm -rf "$KEEP_UPLOADS"
    die 69 "rollback_failed" "خطا در جابه‌جایی rollback"  # EX_UNAVAILABLE
  fi
  # ادغام uploads نسخهٔ جاری داخل نسخهٔ بازگردانده‌شده (فایل‌های جدید از بین نروند)
  if [[ -d "$KEEP_UPLOADS" ]]; then
    mkdir -p "$APP_ROOT/public_html/uploads"
    cp -a "$KEEP_UPLOADS/." "$APP_ROOT/public_html/uploads/"
    rm -rf "$KEEP_UPLOADS"
  fi
  log "ROLLBACK ok (uploads حفظ شد)"
  write_status "rollback_ok" 0 ""
  exit 0
fi

SHA=""; TAG=""; PACKAGE=""; URL=""
for arg in "$@"; do
  case "$arg" in
    SHA=*)    SHA="${arg#SHA=}" ;;
    TAG=*)    TAG="${arg#TAG=}" ;;
    PACKAGE=*) PACKAGE="${arg#PACKAGE=}" ;;
    TARBALL=*) PACKAGE="${arg#TARBALL=}" ;;   # نام سابق — همچنان پشتیبانی می‌شود
    URL=*)    URL="${arg#URL=}" ;;
    REPO=*)   ;;                              # برای سازگاری بی‌صدا پذیرفته می‌شود (دانلود با URL/PACKAGE)
    *) die 64 "usage" "آرگومان نامعتبر: $arg" ;;   # EX_USAGE
  esac
done

[[ "$SHA" =~ ^[0-9a-f]{40}$ ]] || die 64 "usage" "SHA باید 40 کاراکتر hex باشد (شاخهٔ متحرک بدون SHA ممنوع)"
if [[ -z "$PACKAGE" && -z "$URL" ]]; then
  die 64 "usage" "منبع بسته لازم است: PACKAGE=/مسیر/بسته.tar.gz یا URL=https://…/بسته.tar.gz (ساخت بسته: npm run release:package)"
fi

log "START sha=$SHA tag=$TAG src=${PACKAGE:-$URL}"

# ---------- دریافت ----------
STAGING="$STAGING_ROOT/staging.$$"
cleanup() { rm -rf "$STAGING"; }
trap cleanup EXIT

FULL_URL=""
if [[ -n "$URL" ]]; then
  # URL ممکن است RELEASE_BASE جایگزین (تست) داشته باشد؛ در غیر این صورت همان URL کامل است
  if [[ "$URL" == RELEASE_BASE/* ]]; then
    FULL_URL="$RELEASE_BASE/${URL#RELEASE_BASE/}"
  else
    FULL_URL="$URL"
  fi
fi

TARBALL_PATH="$PACKAGE"
if [[ -z "$TARBALL_PATH" ]]; then
  TARBALL_PATH="$STAGING/release.tar.gz"
  mkdir -p "$STAGING"
  log "download $FULL_URL"
  if ! curl -fsSL --max-time 300 --retry 2 -o "$TARBALL_PATH.part" "$FULL_URL" 9>&-; then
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

[[ -f "$TARBALL_PATH" ]] || die 65 "download_failed" "فایل بسته یافت نشد: $TARBALL_PATH" "$SHA" "$TAG"

# ---------- checksum مستقل (کانال جدا از خودِ بسته) ----------
# سازندهٔ بسته، فایل .sha256 (فقط hash) کنار tar.gz می‌سازد؛ نصب بدون آن پذیرفته نمی‌شود.
CHECKSUM_FILE="$TARBALL_PATH.sha256"
if [[ -n "$URL" ]]; then
  # دانلود جداگانهٔ .sha256 از همان میزبان — نه از داخل خودِ بسته
  if ! curl -fsSL --max-time 60 -o "$CHECKSUM_FILE.part" "${FULL_URL}.sha256" 9>&-; then
    rm -f "$CHECKSUM_FILE.part"
    die 66 "missing_checksum" "فایل .sha256 در دسترس نیست — بدون تأیید checksum نصب نمی‌شود" "$SHA" "$TAG"
  fi
  mv "$CHECKSUM_FILE.part" "$CHECKSUM_FILE"
fi
[[ -f "$CHECKSUM_FILE" ]] || die 66 "missing_checksum" "فایل .sha256 کنار بسته نیست — بدون تأیید checksum نصب نمی‌شود" "$SHA" "$TAG"
EXPECTED_SHA256="$(tr -d '[:space:]' < "$CHECKSUM_FILE")"
if [[ ! "$EXPECTED_SHA256" =~ ^[0-9a-f]{64}$ ]]; then
  die 66 "checksum_mismatch" "محتوای .sha256 نامعتبر است (hash مربع‌شکل نیست)" "$SHA" "$TAG"
fi
ACTUAL_SHA256="$(sha256sum "$TARBALL_PATH" | awk '{print $1}')"
if [[ "$ACTUAL_SHA256" != "$EXPECTED_SHA256" ]]; then
  die 66 "checksum_mismatch" "sha256 بسته با .sha256 (کانال مستقل) نمی‌خواند — دانلود خراب/جایگزین‌شده" "$SHA" "$TAG"
fi
log "checksum ok sha256=$ACTUAL_SHA256"

# ---------- اعتبارسنجی ----------
if ! tar -tzf "$TARBALL_PATH" >/dev/null 2>&1; then
  die 66 "invalid_archive" "tar سالم نیست (فایل خراب/نیمه‌کاره) — staging حذف شد" "$SHA" "$TAG"
fi

mkdir -p "$STAGING/extract"
if ! tar -xzf "$TARBALL_PATH" -C "$STAGING/extract" 2>/dev/null; then
  die 66 "invalid_archive" "استخراج ناموفق — staging حذف شد" "$SHA" "$TAG"
fi

# ریشهٔ archive باید حاوی SHA درخواستی باشد → اتصال محتوا به SHA
ROOT_DIR="$(find "$STAGING/extract" -mindepth 1 -maxdepth 1 -type d | head -1 || true)"
[[ -n "$ROOT_DIR" ]] || die 66 "invalid_archive" "ساختار archive نامعتبر" "$SHA" "$TAG"
ROOT_NAME="$(basename "$ROOT_DIR")"
if [[ "$ROOT_NAME" != "hiradbox-$SHA" ]]; then
  die 66 "sha_mismatch" "نام ریشهٔ archive دقیقاً hiradbox-$SHA نیست: $ROOT_NAME" "$SHA" "$TAG"
fi


NEW_SRC="$ROOT_DIR/netafraz/app/src"
NEW_WEB="$ROOT_DIR/netafraz/public_html"
for f in "$NEW_SRC/bootstrap.php" "$NEW_WEB/api.php" "$NEW_WEB/.htaccess" "$NEW_WEB/index.html"; do
  [[ -f "$f" ]] || die 66 "missing_signature" "فایل امضایی یافت نشد: ${f#$ROOT_DIR/}" "$SHA" "$TAG"
done

# ---- رد نصب placeholder / اجبار به build واقعی Vite ----
INDEX="$NEW_WEB/index.html"
if grep -q "HIRADBOX_PLACEHOLDER" "$INDEX"; then
  die 66 "placeholder_rejected" \
    "index.html هنوز placeholder است — منبع خام نصب نمی‌شود؛ ابتدا npm run release:package بسازید" "$SHA" "$TAG"
fi
if ! grep -qE 'assets/[A-Za-z0-9._-]+\.js' "$INDEX"; then
  die 66 "missing_assets" "index.html به asset واقعی (assets/*.js) ارجاع نمی‌دهد — build انجام نشده است" "$SHA" "$TAG"
fi
shopt -s nullglob
ASSET_JS=("$NEW_WEB"/assets/*.js)
shopt -u nullglob
if [[ ${#ASSET_JS[@]} -lt 1 ]]; then
  die 66 "missing_assets" "فایل assets/*.js در بسته وجود ندارد — build انجام نشده است" "$SHA" "$TAG"
fi

# MANIFEST داخل بسته (از پیش در build-release.sh ساخته می‌شود) — اعتبارسنجی مستقل همهٔ فایل‌ها
if [[ ! -f "$ROOT_DIR/MANIFEST.sha256" ]]; then
  die 66 "missing_manifest" "MANIFEST.sha256 داخل بسته نیست — نصب متوقف شد" "$SHA" "$TAG"
fi
if ! (cd "$ROOT_DIR" && sha256sum -c --quiet MANIFEST.sha256 >/dev/null 2>&1); then
  die 66 "manifest_mismatch" "دستکاری/خرابی فایل‌ها با MANIFEST نمی‌خواند — نصب متوقف شد" "$SHA" "$TAG"
fi
log "manifest ok ($(wc -l < "$ROOT_DIR/MANIFEST.sha256") فایل تأیید شد)"

size_kb=$(du -sk "$NEW_SRC" "$NEW_WEB" | awk '{s+=$1} END {print s}')
[[ "$size_kb" -ge "$MIN_SIZE_KB" ]] || die 66 "too_small" "حجم release غیرمنطقی است (${size_kb}KB)" "$SHA" "$TAG"

# ---- حفظ uploads موجود در public_html/uploads ----
CUR_WEB="$APP_ROOT/public_html"
if [[ -d "$CUR_WEB/uploads" ]]; then
  mkdir -p "$NEW_WEB/uploads"
  cp -a "$CUR_WEB/uploads/." "$NEW_WEB/uploads/"
  log "uploads فعلی در بستهٔ جدید ادغام شد"
fi

# ---------- swap اتمیک با rollback فوری ----------
log "swap آغاز (src ${size_kb}KB)"
set +e
rm -rf "$APP_ROOT/app/src.prev" "$APP_ROOT/public_html.prev"
mv "$APP_ROOT/app/src" "$APP_ROOT/app/src.prev"
rc1=$?
rc2=0
if [[ $rc1 -eq 0 && "${TEST_FAIL_STAGE:-}" == "after_src_prev" ]]; then
  rc1=1   # هوک تست: شکست بعد از جابه‌جایی نسخهٔ قبلی، قبل از نصب جدید
else
  mv "$NEW_SRC" "$APP_ROOT/app/src"
  rc2=$?
fi
if [[ $rc1 -ne 0 || $rc2 -ne 0 ]]; then
  # rollback فوری
  [[ -d "$APP_ROOT/app/src.prev" && ! -d "$APP_ROOT/app/src" ]] && mv "$APP_ROOT/app/src.prev" "$APP_ROOT/app/src"
  set -e
  die 67 "swap_failed" "خطا در جابه‌جایی app/src — rollback شد" "$SHA" "$TAG"
fi
mv "$APP_ROOT/public_html" "$APP_ROOT/public_html.prev"
rc3=$?
rc4=0
if [[ $rc3 -eq 0 && "${TEST_FAIL_STAGE:-}" == "after_web_prev" ]]; then
  rc3=1   # هوک تست: شکست بعد از جابه‌جایی نسخهٔ قبلی، قبل از نصب جدید
else
  mv "$NEW_WEB" "$APP_ROOT/public_html"
  rc4=$?
fi
if [[ $rc3 -ne 0 || $rc4 -ne 0 ]]; then
  [[ -d "$APP_ROOT/public_html.prev" && ! -d "$APP_ROOT/public_html" ]] && mv "$APP_ROOT/public_html.prev" "$APP_ROOT/public_html"
  # برگرداندن src به حالت قبلی
  rm -rf "$APP_ROOT/app/src"
  mv "$APP_ROOT/app/src.prev" "$APP_ROOT/app/src"
  set -e
  die 67 "swap_failed" "خطا در جابه‌جایی public_html — هر دو برگردانده شد (uploads دست‌نخورده)" "$SHA" "$TAG"
fi
set -e

log "OK sha=$SHA (prev نگه داشته شد: app/src.prev + public_html.prev؛ uploads حفظ شد)"
write_status "ok" 0 "$SHA" "$TAG"
exit 0
