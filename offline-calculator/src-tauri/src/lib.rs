//! پوسته Tauri برنامه آفلاین.
//!
//! فرمان‌های بومی (همه محلی و بدون شبکه):
//!   - device_id      : شناسه نهایی (یک بار هش‌شده) دستگاه
//!   - verify_license : بررسی امضای Ed25519 مجوز
//!   - trial_status   : وضعیت دوره آزمایشی از فایل داده برنامه
//!   - trial_touch    : به‌روزرسانی آخرین زمان دیده‌شده
//!   - license_key_status: آیا build با کلید production ساخته شده است؟
//!
//! هیچ افزونه شبکه‌ای، هیچ HTTP client و هیچ دسترسی سیستم اضافه‌ای وجود ندارد.

mod device_id;
mod license;
mod trial;

use std::fs;
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::Serialize;
use tauri::Manager;

fn now_unix() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

fn state_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|error| error.to_string())?;
    fs::create_dir_all(&dir).map_err(|error| error.to_string())?;
    Ok(dir.join("trial-state.json"))
}

#[derive(Serialize)]
struct DeviceIdResponse {
    /// شناسه **نهایی**: Rust آن را یک بار هش کرده است. لایه JavaScript نباید
    /// دوباره هش کند (سند بازبینی §۵). شناسه خام هرگز به UI نمی‌رسد.
    final_device_id: Option<String>,
    source: &'static str,
}

#[tauri::command]
fn device_id() -> DeviceIdResponse {
    match device_id::device_id() {
        Some(hashed) => DeviceIdResponse { final_device_id: Some(hashed), source: "hardware" },
        None => DeviceIdResponse { final_device_id: None, source: "installation" },
    }
}

#[derive(Serialize)]
struct LicenseKeyStatus {
    /// آیا کلید عمومی معتبر (نه placeholder، دقیقاً ۳۲ بایت) در build هست؟
    production_key: bool,
}

/// وضعیت کلید عمومی؛ در UI می‌تواند هشدار نمایش دهد تا build تستی به‌اشتباه
/// به مشتری داده نشود.
#[tauri::command]
fn license_key_status() -> LicenseKeyStatus {
    LicenseKeyStatus { production_key: license::is_production_key_configured() }
}

#[tauri::command]
fn verify_license(license_json: String, device_id: String) -> Result<license::LicenseCheck, String> {
    let parsed: license::License = serde_json::from_str(&license_json).map_err(|error| error.to_string())?;
    Ok(license::verify_license(
        &parsed,
        &device_id,
        &license::license_public_key(),
        now_unix(),
    ))
}

#[derive(Serialize)]
struct TrialResponse {
    /// active | expired | clock-rollback | corrupt
    state: String,
    remaining_seconds: i64,
    started_at: i64,
    last_seen_at: i64,
    /// فایل وضعیت trial هست ولی خوانا نیست (fail closed)
    error: bool,
}

fn trial_response(record: &trial::TrialRecord, now: i64) -> TrialResponse {
    let verdict = trial::evaluate(record, now);
    let (state, remaining) = match verdict {
        trial::TrialVerdict::Active { remaining_seconds } => ("active", remaining_seconds),
        trial::TrialVerdict::Expired => ("expired", 0),
        trial::TrialVerdict::ClockRollback => ("clock-rollback", 0),
    };
    TrialResponse {
        state: state.to_string(),
        remaining_seconds: remaining,
        started_at: record.started_at,
        last_seen_at: record.last_seen_at,
        error: false,
    }
}

/// فایل خراب → پاسخ امن (بدون صدور trial تازه)، نه خطای مبهم و نه بازنشانی دوره.
fn corrupt_trial_response(now: i64) -> TrialResponse {
    TrialResponse {
        state: "corrupt".to_string(),
        remaining_seconds: 0,
        started_at: 0,
        last_seen_at: now,
        error: true,
    }
}

/// خواندن وضعیت trial از فایل داده برنامه.
///
/// - `Missing` → فقط اینجا (اولین اجرا) رکورد تازه ساخته و نوشته می‌شود.
/// - `Corrupt` → `Err(())`؛ فراخواننده باید fail closed کند.
/// - `Loaded` → همان رکورد.
fn read_record(app: &tauri::AppHandle, now: i64) -> Result<trial::TrialRecord, ()> {
    let path = state_path(app).map_err(|_| ())?;
    let text = match fs::read_to_string(&path) {
        Ok(text) => Some(text),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => None,
        // خطای دسترسی/خواندن با فایل موجود → محافظه‌کارانه خراب تلقی می‌شود
        Err(_) => return Err(()),
    };
    match trial::parse_state(text.as_deref()) {
        trial::TrialFileState::Missing => {
            let record = trial::TrialRecord { started_at: now, last_seen_at: now };
            write_record(app, &record).map_err(|_| ())?;
            Ok(record)
        }
        trial::TrialFileState::Corrupt => Err(()),
        trial::TrialFileState::Loaded(record) => Ok(record),
    }
}

fn write_record(app: &tauri::AppHandle, record: &trial::TrialRecord) -> Result<(), String> {
    let path = state_path(app)?;
    let text = serde_json::to_string(record).map_err(|error| error.to_string())?;
    fs::write(path, text).map_err(|error| error.to_string())
}

#[tauri::command]
fn trial_status(app: tauri::AppHandle) -> Result<TrialResponse, String> {
    let now = now_unix();
    let record = match read_record(&app, now) {
        Ok(record) => record,
        Err(()) => return Ok(corrupt_trial_response(now)),
    };
    let updated = trial::touch(&record, now);
    // اگر نتوانستیم بنویسیم، وضعیت همین نشست معتبر است ولی خطا را برمی‌گردانیم
    if write_record(&app, &updated).is_err() {
        return Err("trial-state-write-failed".to_string());
    }
    Ok(trial_response(&updated, now))
}

#[tauri::command]
fn trial_touch(app: tauri::AppHandle) -> Result<TrialResponse, String> {
    trial_status(app)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            device_id,
            verify_license,
            trial_status,
            trial_touch,
            license_key_status
        ])
        .run(tauri::generate_context!())
        .expect("خطا در اجرای برنامه");
}
