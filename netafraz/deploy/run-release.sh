#!/usr/bin/env bash
# ============================================================
# hiradbox — run-release.sh (ابزار جایگزین/دستی انتشار)
# ورودی Cron اصلی: deploy_bootstrap.php (همان پوشه — فرمان DirectAdmin:
#   /usr/local/bin/php /home/USER/domains/DOMAIN/deploy_bootstrap.php)
# این اسکریپت برای نصب دستی/جایگزین است؛ بخشی از release نیست: یک‌بار نصب
# می‌شود و هنگام swap دست نمی‌خورد (طبق docs/NETAFRAZ-ARCHITECTURE.md بخش ۷).
#
# مصرف (دستی/جایگزین):
#   ~/app/deploy/run-release.sh SHA=<40hex> [TAG=<برچسب>] PACKAGE=/مسیر/بسته.tar.gz
#   ~/app/deploy/run-release.sh SHA=<40hex> [TAG=release-<40hex>] RELEASE=owner/repo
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
#   - تأیید رمزنگارانهٔ اتصال به commit (سه لایه + trust anchor):
#     حالت RELEASE: (۱) «digest» ثبت‌شده در API گیت‌هاب (کانال مستقل از فایل دانلودی) +
#     (۲) نام asset و TAG شامل SHA دقیق + (۳) نام ریشه hiradbox-<SHA> و MANIFEST داخل بسته.
#     حالت PACKAGE/URL: (۱) فایل .sha256 جداگانه (بدون آن = missing_checksum) + (۲)+(۳) مثل بالا.
#     checksum کنارِ همان بسته به‌تنهایی اثبات اصالت نیست.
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

SHA=""; TAG=""; PACKAGE=""; URL=""; RELEASE=""
for arg in "$@"; do
  case "$arg" in
    SHA=*)    SHA="${arg#SHA=}" ;;
    TAG=*)    TAG="${arg#TAG=}" ;;
    PACKAGE=*) PACKAGE="${arg#PACKAGE=}" ;;
    TARBALL=*) PACKAGE="${arg#TARBALL=}" ;;   # نام سابق — همچنان پشتیبانی می‌شود
    URL=*)    URL="${arg#URL=}" ;;
    RELEASE=*) RELEASE="${arg#RELEASE=}" ;;   # owner/repo — نصب از GitHub Release (بدون توکن، مخزن عمومی)
    REPO=*)   ;;                              # برای سازگاری بی‌صدا پذیرفته می‌شود (دانلود با URL/PACKAGE)
    *) die 64 "usage" "آرگومان نامعتبر: $arg" ;;   # EX_USAGE
  esac
done

[[ "$SHA" =~ ^[0-9a-f]{40}$ ]] || die 64 "usage" "SHA باید 40 کاراکتر hex باشد (شاخهٔ متحرک بدون SHA ممنوع)"
if [[ -n "$RELEASE" ]]; then
  [[ -z "$PACKAGE" && -z "$URL" ]] || die 64 "usage" "RELEASE با PACKAGE/URL هم‌زمان معنا ندارد"
  [[ "$RELEASE" =~ ^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$ ]] || die 64 "usage" "RELEASE باید به شکل owner/repo باشد"
  # برچسب release باید commit دقیق را مشخص کند (پیش‌فرض CI: release-<SHA>)
  TAG="${TAG:-release-$SHA}"
  [[ "$TAG" == *"$SHA"* ]] || die 66 "release_mismatch" "TAG باید شامل SHA دقیق ($SHA) باشد — metadata اصالت commit را مشخص نمی‌کند"
elif [[ -z "$PACKAGE" && -z "$URL" ]]; then
  die 64 "usage" "منبع بسته لازم است: RELEASE=owner/repo | PACKAGE=/مسیر/بسته.tar.gz | URL=https://…/بسته.tar.gz"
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
if [[ -n "$RELEASE" ]]; then
  # ---------- حالت RELEASE: دریافت از GitHub Release + تأیید با trust anchor مستقل ----------
  # trust anchor = «digest» ثبت‌شده توسط API گیت‌هاب برای asset (کانالی جدا از خودِ فایل دانلودی).
  # checksum کنارِ همان بسته به‌تنهایی اثبات اصالت نیست — پس اینجا از API خوانده می‌شود.
  TARBALL_PATH="$STAGING/release.tar.gz"
  mkdir -p "$STAGING"
  API_BASE="${GITHUB_API_BASE:-https://api.github.com}"
  API_URL="$API_BASE/repos/$RELEASE/releases/tags/$TAG"
  CURL_AUTH=()
  if [[ -n "${GITHUB_TOKEN:-}" ]]; then
    CURL_AUTH=(-H "Authorization: Bearer ${GITHUB_TOKEN}")   # فقط env؛ هرگز در آرگومان/لاگ
  fi
  log "release lookup $API_URL"
  if ! RELEASE_JSON="$(curl -fsSL --max-time 60 ${CURL_AUTH[@]+"${CURL_AUTH[@]}"} -H "Accept: application/vnd.github+json" "$API_URL" 9>&-)"; then
    die 65 "release_lookup_failed" "دریافت اطلاعات release از API ممکن نشد (404/قطع/محدودیت): $API_URL" "$SHA" "$TAG"
  fi
  # الگوها باید نسبت به فاصله/نبود فاصله بعد از ':' در JSON (فشرده یا pretty) بی‌تفاوت باشند
  if ! printf '%s' "$RELEASE_JSON" | grep -qE "\"tag_name\"[[:space:]]*:[[:space:]]*\"$TAG\"" ; then
    die 66 "release_mismatch" "tag_name پاسخ API با TAG درخواستی نمی‌خواند ($TAG)" "$SHA" "$TAG"
  fi
  PKG_NAME="hiradbox-$SHA.tar.gz"
  if ! printf '%s' "$RELEASE_JSON" | grep -qE "\"name\"[[:space:]]*:[[:space:]]*\"$PKG_NAME\"" ; then
    die 66 "asset_missing" "asset با نام $PKG_NAME در release $TAG نیست (نام بسته باید SHA دقیق را داشته باشد)" "$SHA" "$TAG"
  fi
  # بُعدِ بعد از نام asset: digest و browser_download_url همان asset
  TAIL_JSON="$(printf '%s' "$RELEASE_JSON" | tr -d '\n' | sed -E "s/.*\"name\"[[:space:]]*:[[:space:]]*\"$PKG_NAME\"//")"
  # «|| true» لازم است: pipefail + نبودِ match (مثلاً digest: null) نباید اسکریپت را بکشد
  DIGEST="$(printf '%s' "$TAIL_JSON" | grep -oE "\"digest\"[[:space:]]*:[[:space:]]*\"[^\"]*\"" | head -1 | cut -d'"' -f4 || true)"
  DL_URL="$(printf '%s' "$TAIL_JSON" | grep -oE "\"browser_download_url\"[[:space:]]*:[[:space:]]*\"[^\"]*\"" | head -1 | cut -d'"' -f4 || true)"
  if [[ ! "$DIGEST" =~ ^sha256:[0-9a-f]{64}$ ]]; then
    die 66 "digest_unavailable" "digest معتبر (sha256) در پاسخ API نیست — تأیید اصالت ممکن نشد؛ نصب متوقف" "$SHA" "$TAG"
  fi
  if [[ -z "$DL_URL" ]]; then
    die 66 "asset_missing" "browser_download_url در پاسخ API نیست" "$SHA" "$TAG"
  fi
  log "release asset: $PKG_NAME digest=$DIGEST"
  if ! curl -fsSL --max-time 300 --retry 2 -o "$TARBALL_PATH.part" "$DL_URL" 9>&-; then
    rm -f "$TARBALL_PATH.part"
    die 65 "download_failed" "دانلود asset از GitHub ناموفق (قطع/404) — نسخهٔ جاری دست‌نخورده" "$SHA" "$TAG"
  fi
  size_kb=$(du -k "$TARBALL_PATH.part" | cut -f1)
  if [[ "$size_kb" -lt 10 ]]; then
    rm -f "$TARBALL_PATH.part"
    die 65 "download_failed" "فایل دانلودشده خیلی کوچک است (قطع دانلود)" "$SHA" "$TAG"
  fi
  mv "$TARBALL_PATH.part" "$TARBALL_PATH"
  ACTUAL_DIGEST="sha256:$(sha256sum "$TARBALL_PATH" | awk '{print $1}')"
  if [[ "$ACTUAL_DIGEST" != "$DIGEST" ]]; then
    die 66 "checksum_mismatch" "sha256 دانلود با digest ثبت‌شده در API گیت‌هاب (trust anchor مستقل) نمی‌خواند" "$SHA" "$TAG"
  fi
  log "checksum ok (verified against GitHub API digest)"
elif [[ -z "$TARBALL_PATH" ]]; then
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

# ---------- checksum مستقل (کانال جدا از خودِ بسته) — حالت PACKAGE/URL ----------
# در حالت RELEASE، تأیید اصالت قبلاً با digest ثبت‌شده در API گیت‌هاب انجام شد.
# سازندهٔ بسته، فایل .sha256 (فقط hash) کنار tar.gz می‌سازد؛ نصب بدون آن پذیرفته نمی‌شود.
if [[ -n "$RELEASE" ]]; then
  :   # trust anchor قبلاً (digest API) تأیید شد — فایل sidecar لازم نیست
else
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
fi   # پایان حالت PACKAGE/URL (غیر از RELEASE)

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
