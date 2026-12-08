//! پوسته Tauri برنامه آفلاین.
//!
//! هیچ فرمان (command)، هیچ مجوز شبکه‌ای و هیچ افزونه‌ای جز وب‌ویو وجود ندارد.
//! همه محاسبات در سمت JavaScript انجام می‌شود و تنظیمات در فضای ذخیره‌سازی
//! محلی همان وب‌ویو می‌ماند؛ بنابراین برنامه هیچ دسترسی شبکه‌ای نمی‌خواهد.

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("خطا در اجرای برنامه");
}
