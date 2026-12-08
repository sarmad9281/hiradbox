//! پوسته Tauri برنامه آفلاین.
//!
//! فرمان‌های بومی (همه محلی و بدون شبکه):
//!   - device_id    : شناسه هش‌شده دستگاه
//!   - verify_license: بررسی امضای Ed25519 مجوز
//!   - trial_status : وضعیت دوره آزمایشی از فایل داده برنامه
//!   - trial_touch  : به‌روزرسانی آخرین زمان دیده‌شده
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
    device_id: Option<String>,
    source: &'static str,
}

#[tauri::command]
fn device_id() -> DeviceIdResponse {
    match device_id::device_id() {
        Some(hashed) => DeviceIdResponse { device_id: Some(hashed), source: "hardware" },
        None => DeviceIdResponse { device_id: None, source: "installation" },
    }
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
    /// active | expired | clock-rollback
    state: String,
    remaining_seconds: i64,
    started_at: i64,
    last_seen_at: i64,
}

fn trial_response(record: &trial::TrialRecord, now: i64) -> TrialResponse {
    let verdict = trial::evaluate(record, now);
    let (state, remaining) = match verdict {
        trial::TrialVerdict::Active { remaining_seconds } => ("active", remaining_seconds),
        trial::TrialVerdict::Expired => ("expired", 0),
        trial::TrialVerdict::ClockRollback => ("clock-rollback", 0),
    };
    TrialResponse { state: state.to_string(), remaining_seconds: remaining, started_at: record.started_at, last_seen_at: record.last_seen_at }
}

fn read_record(app: &tauri::AppHandle) -> Result<trial::TrialRecord, String> {
    let path = state_path(app)?;
    if let Ok(text) = fs::read_to_string(&path) {
        if let Ok(record) = serde_json::from_str::<trial::TrialRecord>(&text) {
            return Ok(record);
        }
    }
    let now = now_unix();
    Ok(trial::TrialRecord { started_at: now, last_seen_at: now })
}

fn write_record(app: &tauri::AppHandle, record: &trial::TrialRecord) -> Result<(), String> {
    let path = state_path(app)?;
    let text = serde_json::to_string(record).map_err(|error| error.to_string())?;
    fs::write(path, text).map_err(|error| error.to_string())
}

#[tauri::command]
fn trial_status(app: tauri::AppHandle) -> Result<TrialResponse, String> {
    let record = read_record(&app)?;
    let now = now_unix();
    let updated = trial::touch(&record, now);
    write_record(&app, &updated)?;
    Ok(trial_response(&updated, now))
}

#[tauri::command]
fn trial_touch(app: tauri::AppHandle) -> Result<TrialResponse, String> {
    trial_status(app)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![device_id, verify_license, trial_status, trial_touch])
        .run(tauri::generate_context!())
        .expect("خطا در اجرای برنامه");
}
