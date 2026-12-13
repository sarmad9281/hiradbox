//! اعتبارسنجی مجوز آفلاین با امضای Ed25519.
//!
//! تصمیم نهایی درباره مجوز در Rust گرفته می‌شود، نه فقط در JavaScript؛
//! بنابراین دست‌کاری DOM یا حذف دکمه در UI مجوز نمی‌سازد.
//!
//! قالب payload متعارف باید دقیقاً با ابزار صدور مجوز و ماژول TS یکسان باشد:
//! `hiradbox-license-v1|<licenseId>|<deviceId>|<customerName>|<issuedAt>|<expiresAt>|<edition>`

use base64::Engine as _;
use ed25519_dalek::{Signature, Verifier, VerifyingKey};
use serde::{Deserialize, Serialize};

pub const LICENSE_VERSION: u32 = 1;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct License {
    #[serde(rename = "licenseVersion")]
    pub license_version: u32,
    #[serde(rename = "licenseId")]
    pub license_id: String,
    #[serde(rename = "customerName")]
    pub customer_name: String,
    #[serde(rename = "deviceId")]
    pub device_id: String,
    #[serde(rename = "issuedAt")]
    pub issued_at: String,
    #[serde(rename = "expiresAt")]
    pub expires_at: String,
    pub edition: String,
    pub signature: String,
}

/// قالب قطعی برای امضا/بررسی.
pub fn canonical_payload(license: &License) -> String {
    [
        "hiradbox-license-v1",
        &license.license_id,
        &license.device_id,
        &license.customer_name,
        &license.issued_at,
        &license.expires_at,
        &license.edition,
    ]
    .join("|")
}

/// نویسه‌های ممنوع در فیلدهای متنی payload (سند بازبینی §۶).
///
/// payload با `|` به هم متصل می‌شود؛ اگر یک فیلد `|` یا newline یا نویسه کنترلی
/// داشته باشد مرز فیلدها مبهم می‌شود. ابزار صدور هم همین قاعده را دارد.
pub fn has_safe_fields(license: &License) -> bool {
    let fields = [
        &license.license_id,
        &license.device_id,
        &license.customer_name,
        &license.issued_at,
        &license.expires_at,
        &license.edition,
    ];
    fields.iter().all(|value| {
        !value
            .chars()
            .any(|c| c == '|' || c == '\r' || c == '\n' || (c as u32) < 0x20 || c as u32 == 0x7f)
    })
}

#[derive(Debug, Clone, Serialize)]
pub struct LicenseCheck {
    pub ok: bool,
    /// valid | device-mismatch | expired | not-yet-valid | bad-signature | invalid-license
    pub reason: String,
}

impl LicenseCheck {
    fn fail(reason: &str) -> Self {
        Self { ok: false, reason: reason.to_string() }
    }
    fn ok() -> Self {
        Self { ok: true, reason: "valid".to_string() }
    }
}

/// تاریخ ISO-8601 (مثل `2027-01-01T00:00:00Z`) را به ثانیه‌های یونیکس تبدیل می‌کند.
///
/// برای پرهیز از وابستگی سنگین، فقط قالب‌های ISO استاندارد پذیرفته می‌شوند.
pub fn iso_to_unix_seconds(text: &str) -> Option<i64> {
    let bytes = text.as_bytes();
    if bytes.len() < 19 {
        return None;
    }
    let num = |range: std::ops::Range<usize>| -> Option<i64> { text.get(range)?.parse::<i64>().ok() };
    let year = num(0..4)?;
    let month = num(5..7)?;
    let day = num(8..10)?;
    if bytes.get(10)? != &b'T' && bytes.get(10)? != &b' ' {
        return None;
    }
    let hour = num(11..13)?;
    let minute = num(14..16)?;
    let second = num(17..19)?;
    if !(1..=12).contains(&month) || !(1..=31).contains(&day) || hour > 23 || minute > 59 || second > 60 {
        return None;
    }

    // الگوریتم days_from_civil (هاوارد هینانت)
    let y = if month <= 2 { year - 1 } else { year };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = y - era * 400;
    let mp = (month + 9) % 12;
    let doy = (153 * mp + 2) / 5 + day - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    let days = era * 146_097 + doe - 719_468;

    Some(days * 86_400 + hour * 3_600 + minute * 60 + second)
}

fn decode_signature(signature: &str) -> Option<Signature> {
    let raw = base64::engine::general_purpose::STANDARD
        .decode(signature.trim())
        .or_else(|_| base64::engine::general_purpose::URL_SAFE_NO_PAD.decode(signature.trim()))
        .ok()?;
    let bytes: [u8; 64] = raw.as_slice().try_into().ok()?;
    Some(Signature::from_bytes(&bytes))
}

fn decode_public_key(public_key_base64: &str) -> Option<VerifyingKey> {
    let raw = base64::engine::general_purpose::STANDARD
        .decode(public_key_base64.trim())
        .ok()?;
    let bytes: [u8; 32] = raw.as_slice().try_into().ok()?;
    VerifyingKey::from_bytes(&bytes).ok()
}

/// بررسی کامل مجوز: ساختار، دستگاه، زمان و امضا.
pub fn verify_license(
    license: &License,
    device_id: &str,
    public_key_base64: &str,
    now_unix: i64,
) -> LicenseCheck {
    if license.license_version != LICENSE_VERSION
        || license.license_id.is_empty()
        || license.device_id.is_empty()
        || license.signature.is_empty()
        || license.signature.contains(['\r', '\n'])
    {
        return LicenseCheck::fail("invalid-license");
    }

    // مرز فیلدها در payload متعارف نباید ابهام داشته باشد
    if !has_safe_fields(license) {
        return LicenseCheck::fail("invalid-license");
    }

    let issued = match iso_to_unix_seconds(&license.issued_at) {
        Some(value) => value,
        None => return LicenseCheck::fail("invalid-license"),
    };
    let expires = match iso_to_unix_seconds(&license.expires_at) {
        Some(value) => value,
        None => return LicenseCheck::fail("invalid-license"),
    };

    if license.device_id != device_id {
        return LicenseCheck::fail("device-mismatch");
    }
    if expires <= now_unix {
        return LicenseCheck::fail("expired");
    }
    // تحمل ۵ دقیقه برای اختلاف ساعت‌های کوچک
    if issued > now_unix + 300 {
        return LicenseCheck::fail("not-yet-valid");
    }

    let key = match decode_public_key(public_key_base64) {
        Some(key) => key,
        None => return LicenseCheck::fail("bad-signature"),
    };
    let signature = match decode_signature(&license.signature) {
        Some(signature) => signature,
        None => return LicenseCheck::fail("bad-signature"),
    };

    if key.verify(canonical_payload(license).as_bytes(), &signature).is_ok() {
        LicenseCheck::ok()
    } else {
        LicenseCheck::fail("bad-signature")
    }
}

/// کلید عمومی برنامه. با `scripts/license-tool.mjs keygen` تولید و در build
/// به‌صورت `HIRADBOX_LICENSE_PUBLIC_KEY` تزریق می‌شود (کلید خصوصی هرگز در Git).
pub const LICENSE_PUBLIC_KEY_ENV: &str = "HIRADBOX_LICENSE_PUBLIC_KEY";

/// مقدار پیش‌فرض **فقط برای dev/test**. در build release اگر این مقدار دیده شود،
/// `build.rs` قبل از ساخت بسته‌بندی خطا می‌دهد (سند بازبینی §۴).
pub const TEST_PUBLIC_KEY_BASE64: &str = "PLACEHOLDER_TEST_PUBLIC_KEY_REPLACE_ME=";

/// آیا این رشته کلید عمومی Ed25519 معتبر (base64 دقیقاً ۳۲ بایت) است؟
///
/// placeholder، رشته خالی و طول نادرست همه رد می‌شوند.
pub fn is_valid_public_key(public_key_base64: &str) -> bool {
    let trimmed = public_key_base64.trim();
    if trimmed.is_empty() || trimmed == TEST_PUBLIC_KEY_BASE64 {
        return false;
    }
    let Ok(bytes) = base64::engine::general_purpose::STANDARD.decode(trimmed) else {
        return false;
    };
    if bytes.len() != 32 {
        return false;
    }
    let mut array = [0u8; 32];
    array.copy_from_slice(&bytes);
    VerifyingKey::from_bytes(&array).is_ok()
}

/// کلید عمومی که برنامه در زمان اجرا استفاده می‌کند (زمان build تزریق می‌شود).
pub fn license_public_key() -> String {
    option_env!("HIRADBOX_LICENSE_PUBLIC_KEY")
        .unwrap_or(TEST_PUBLIC_KEY_BASE64)
        .to_string()
}

/// آیا این build با کلید production ساخته شده است؟
pub fn is_production_key_configured() -> bool {
    is_valid_public_key(&license_public_key())
}

#[cfg(test)]
mod tests {
    use super::*;
    use ed25519_dalek::{Signer, SigningKey};
    use rand::rngs::OsRng;

    fn signed_license(device_id: &str, expires: &str) -> (License, String) {
        let signing_key = SigningKey::generate(&mut OsRng);
        let public_key = base64::engine::general_purpose::STANDARD
            .encode(signing_key.verifying_key().to_bytes());

        let mut license = License {
            license_version: LICENSE_VERSION,
            license_id: "lic-test-1".to_string(),
            customer_name: "کارگاه نمونه".to_string(),
            device_id: device_id.to_string(),
            issued_at: "2026-01-01T00:00:00Z".to_string(),
            expires_at: expires.to_string(),
            edition: "standard".to_string(),
            signature: String::new(),
        };
        let payload = canonical_payload(&license);
        let signature = signing_key.sign(payload.as_bytes());
        license.signature = base64::engine::general_purpose::STANDARD.encode(signature.to_bytes());
        (license, public_key)
    }

    // ---------------------------- کلید عمومی ----------------------------

    #[test]
    fn placeholder_and_empty_keys_are_rejected() {
        assert!(!is_valid_public_key(""));
        assert!(!is_valid_public_key("   "));
        assert!(!is_valid_public_key(TEST_PUBLIC_KEY_BASE64));
    }

    #[test]
    fn wrong_length_keys_are_rejected() {
        use base64::engine::general_purpose::STANDARD;
        assert!(!is_valid_public_key(&STANDARD.encode([7u8; 31])));
        assert!(!is_valid_public_key(&STANDARD.encode([7u8; 33])));
        assert!(!is_valid_public_key("not-base64!!"));
    }

    #[test]
    fn real_32_byte_key_is_accepted() {
        use base64::engine::general_purpose::STANDARD;
        let key = STANDARD.encode([7u8; 32]);
        assert!(is_valid_public_key(&key));
    }

    // ---------------------------- delimiter ----------------------------

    #[test]
    fn fields_with_delimiters_are_rejected() {
        let (mut license, _) = signed_license("DEV-1", "2027-01-01T00:00:00Z");
        assert!(has_safe_fields(&license));
        license.customer_name = "کارگاه | نمونه".to_string();
        assert!(!has_safe_fields(&license));
        license.customer_name = "کارگاه\nنمونه".to_string();
        assert!(!has_safe_fields(&license));
        license.customer_name = "کارگاه".to_string();
        license.license_id = "lic|2".to_string();
        assert!(!has_safe_fields(&license));
    }

    #[test]
    fn license_with_delimiter_is_invalid_even_with_good_signature() {
        let (mut license, public_key) = signed_license("DEV-1", "2027-01-01T00:00:00Z");
        license.customer_name = "کارگاه|نمونه".to_string();
        // امضا دوباره ساخته نمی‌شود؛ ولی اگر هم می‌شد، ساختار مرزدار باید رد شود
        let now = iso_to_unix_seconds("2026-06-01T00:00:00Z").unwrap();
        let check = verify_license(&license, "DEV-1", &public_key, now);
        assert!(!check.ok);
        assert_eq!(check.reason, "invalid-license");
    }

    #[test]
    fn valid_license_is_accepted() {
        let (license, public_key) = signed_license("DEV-1", "2027-01-01T00:00:00Z");
        let now = iso_to_unix_seconds("2026-06-01T00:00:00Z").unwrap();
        let check = verify_license(&license, "DEV-1", &public_key, now);
        assert!(check.ok, "reason: {}", check.reason);
    }

    #[test]
    fn license_for_other_device_is_rejected() {
        let (license, public_key) = signed_license("DEV-1", "2027-01-01T00:00:00Z");
        let now = iso_to_unix_seconds("2026-06-01T00:00:00Z").unwrap();
        let check = verify_license(&license, "DEV-2", &public_key, now);
        assert!(!check.ok);
        assert_eq!(check.reason, "device-mismatch");
    }

    #[test]
    fn expired_license_is_rejected() {
        let (license, public_key) = signed_license("DEV-1", "2026-01-02T00:00:00Z");
        let now = iso_to_unix_seconds("2026-06-01T00:00:00Z").unwrap();
        let check = verify_license(&license, "DEV-1", &public_key, now);
        assert!(!check.ok);
        assert_eq!(check.reason, "expired");
    }

    #[test]
    fn tampered_license_is_rejected() {
        let (mut license, public_key) = signed_license("DEV-1", "2027-01-01T00:00:00Z");
        license.customer_name = "کارگاه دیگر".to_string();
        let now = iso_to_unix_seconds("2026-06-01T00:00:00Z").unwrap();
        let check = verify_license(&license, "DEV-1", &public_key, now);
        assert!(!check.ok);
        assert_eq!(check.reason, "bad-signature");
    }

    #[test]
    fn canonical_payload_is_deterministic() {
        let (license, _) = signed_license("DEV-1", "2027-01-01T00:00:00Z");
        assert_eq!(
            canonical_payload(&license),
            "hiradbox-license-v1|lic-test-1|DEV-1|کارگاه نمونه|2026-01-01T00:00:00Z|2027-01-01T00:00:00Z|standard"
        );
    }

    #[test]
    fn iso_parser_handles_known_dates() {
        assert_eq!(iso_to_unix_seconds("1970-01-01T00:00:00Z"), Some(0));
        assert_eq!(iso_to_unix_seconds("2026-01-01T00:00:00Z"), Some(1_767_225_600));
        assert_eq!(iso_to_unix_seconds("not-a-date"), None);
    }
}
