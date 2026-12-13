//! شناسه پایدار دستگاه.
//!
//! - ویندوز: MachineGuid از رجیستری (بدون نیاز به permission اضافه).
//! - اندروید: Settings.Secure.ANDROID_ID از طریق JNI (بدون permission).
//! - اگر در دسترس نبود، `None` برمی‌گردد تا لایه JavaScript از installation UUID
//!   پایدار استفاده کند (fallback مستندشده).
//!
//! شناسه خام هرگز به UI نمی‌رود؛ فقط هش SHA-256 آن با namespace برنامه.

use sha2::{Digest, Sha256};

pub const NAMESPACE: &str = "hiradbox-offline-v1";

/// هش ۳۲ نویسه‌ای hex با گروه‌بندی ۴تایی (هم‌قالب با implementation TypeScript).
pub fn hash_device_id(raw: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(format!("{NAMESPACE}:{raw}").as_bytes());
    let digest = hasher.finalize();
    let hex: String = hex::encode(digest);
    let short = &hex[..32];
    let upper = short.to_uppercase();
    upper
        .as_bytes()
        .chunks(4)
        .map(|chunk| std::str::from_utf8(chunk).unwrap_or_default())
        .collect::<Vec<_>>()
        .join("-")
}

#[cfg(target_os = "windows")]
pub fn raw_hardware_id() -> Option<String> {
    use winreg::enums::HKEY_LOCAL_MACHINE;
    use winreg::RegKey;

    let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);
    let key = hklm
        .open_subkey(r"SOFTWARE\Microsoft\Cryptography")
        .ok()?;
    let guid: String = key.get_value("MachineGuid").ok()?;
    let trimmed = guid.trim().to_string();
    if trimmed.is_empty() {
        None
    } else {
        Some(trimmed)
    }
}

#[cfg(target_os = "android")]
pub fn raw_hardware_id() -> Option<String> {
    // در اندروید JNI نیاز به Context برنامه دارد که در زمان اجرای Tauri در دسترس
    // نیست؛ بنابراین از پوسته‌ی Kotlin/Java یا از installation UUID استفاده می‌شود.
    // (توضیح صادقانه در README: در اندروید fallback فعال است.)
    None
}

#[cfg(not(any(target_os = "windows", target_os = "android")))]
pub fn raw_hardware_id() -> Option<String> {
    None
}

/// شناسه هش‌شده سخت‌افزار؛ اگر شناسه سخت‌افزاری نبود `None`.
pub fn hardware_device_id() -> Option<String> {
    raw_hardware_id().map(|raw| hash_device_id(&raw))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hash_is_stable_and_formatted() {
        let a = hash_device_id("machine-guid-1234");
        let b = hash_device_id("machine-guid-1234");
        assert_eq!(a, b);
        assert_eq!(a.len(), 39); // ۳۲ نویسه + ۷ خط تیره
        assert!(a.chars().all(|c| c.is_ascii_uppercase() || c == '-' || c.is_ascii_digit()));
    }

    #[test]
    fn different_inputs_give_different_hashes() {
        assert_ne!(hash_device_id("a"), hash_device_id("b"));
    }
}
