//! اسکریپت ساخت پوسته بومی.
//!
//! علاوه بر کار عادی `tauri-build`، این اسکریپت **کلید عمومی مجوز** را کنترل
//! می‌کند (سند بازبینی §۴):
//!
//!  - `HIRADBOX_LICENSE_PUBLIC_KEY` باید base64 معتبر و دقیقاً ۳۲ بایت باشد.
//!  - در profile `release` نبود یا نامعتبر بودن کلید ساخت را **متوقف** می‌کند؛
//!    وگرنه بسته‌ای ساخته می‌شد که هیچ مجوز واقعی را نمی‌پذیرد.
//!  - placeholder تست در release هرگز پذیرفته نمی‌شود.
//!  - در dev/test فقط هشدار داده می‌شود تا توسعه ممکن بماند.
//!
//! کلید خصوصی هیچ‌گاه خوانده یا چاپ نمی‌شود؛ فقط کلید عمومی.

use std::env;

const ENV_KEY: &str = "HIRADBOX_LICENSE_PUBLIC_KEY";
const PLACEHOLDER: &str = "PLACEHOLDER_TEST_PUBLIC_KEY_REPLACE_ME=";

/// base64 استاندارد با padding ← ۳۲ بایت خام
fn decode_public_key(value: &str) -> Option<[u8; 32]> {
    let mut buffer: Vec<u8> = Vec::with_capacity(64);
    let mut bits: u32 = 0;
    let mut bit_count: u8 = 0;
    let mut chars = 0usize;
    let mut padding = 0usize;

    for byte in value.trim().bytes() {
        let sextet = match byte {
            b'A'..=b'Z' => byte - b'A',
            b'a'..=b'z' => byte - b'a' + 26,
            b'0'..=b'9' => byte - b'0' + 52,
            b'+' => 62,
            b'/' => 63,
            b'=' => {
                padding += 1;
                continue;
            }
            _ => return None,
        };
        if padding > 0 {
            // داده بعد از padding ممنوع
            return None;
        }
        chars += 1;
        bits = (bits << 6) | sextet as u32;
        bit_count += 6;
        if bit_count >= 8 {
            bit_count -= 8;
            buffer.push(((bits >> bit_count) & 0xff) as u8);
        }
    }

    // طول کل base64 باید مضرب ۴ باشد و padding با باقی‌مانده جور دربیاید:
    // (۰ نویسه داده٪۴، ۰ padding) | (۳،۱) | (۲،۲)
    let total = chars + padding;
    let padding_ok = match chars % 4 {
        0 => padding == 0,
        3 => padding <= 1,
        2 => padding == 2,
        _ => false,
    };
    if total % 4 != 0 || !padding_ok {
        return None;
    }
    if buffer.len() != 32 {
        return None;
    }
    let mut key = [0u8; 32];
    key.copy_from_slice(&buffer);
    Some(key)
}

fn describe_problem(value: Option<&str>) -> Option<String> {
    match value {
        None => Some("متغیر تنظیم نشده است".to_string()),
        Some(raw) if raw.trim().is_empty() => Some("مقدار خالی است".to_string()),
        Some(raw) if raw.trim() == PLACEHOLDER => Some("مقدار placeholder تست است".to_string()),
        Some(raw) => match decode_public_key(raw) {
            None => Some("کلید base64 معتبر نیست یا دقیقاً ۳۲ بایت نیست".to_string()),
            Some(_) => None,
        },
    }
}

fn main() {
    println!("cargo:rerun-if-env-changed={ENV_KEY}");
    println!("cargo:rerun-if-changed=build.rs");

    let profile = env::var("PROFILE").unwrap_or_default();
    let value = env::var(ENV_KEY).ok();
    let problem = describe_problem(value.as_deref());

    if profile == "release" {
        if let Some(problem) = problem {
            // رخداد عامدانه: build شکست می‌خورد تا بسته نیمه‌کاره تحویل نشود
            panic!(
                "\n\n✖ ساخت release بدون کلید عمومی معتبر مجوز ممکن نیست.\n  متغیر: {ENV_KEY}\n  مشکل: {problem}\n\n  کلید عمومی را با «npm run license:keygen» بسازید و تنظیم کنید:\n    PowerShell : $env:{ENV_KEY} = \"<public-key>\"\n    CMD        : set {ENV_KEY}=<public-key>\n    bash/zsh   : export {ENV_KEY}=<public-key>\n\n  کلید خصوصی هرگز نباید در مخزن یا فرمان build قرار بگیرد.\n"
            );
        }
        println!("cargo:warning=کلید عمومی مجوز معتبر است؛ build با کلید production ساخته می‌شود.");
    } else if let Some(problem) = problem {
        println!(
            "cargo:warning=کلید عمومی مجوز تنظیم نشده/نامعتبر است ({problem}). این build فقط برای dev/test است و هیچ مجوز واقعی را نمی‌پذیرد."
        );
    }

    tauri_build::build()
}
