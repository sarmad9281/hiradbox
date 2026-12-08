//! منطق دوره آزمایشی در لایه بومی.
//!
//! این ماژول همان قاعده‌های `src/app/lib/license.ts` را در Rust پیاده می‌کند تا
//! عقب‌بردن ساعت دستگاه حتی با دست‌کاری داده محلی هم تشخیص داده شود. وضعیت در
//! فایل داده برنامه نگه داشته می‌شود (نه در localStorage که کاربر می‌تواند پاک کند).

use serde::{Deserialize, Serialize};

pub const TRIAL_SECONDS: i64 = 72 * 60 * 60;
pub const CLOCK_SKEW_TOLERANCE_SECONDS: i64 = 5 * 60;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct TrialRecord {
    pub started_at: i64,
    pub last_seen_at: i64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum TrialVerdict {
    Active { remaining_seconds: i64 },
    Expired,
    ClockRollback,
}

/// محاسبه وضعیت trial با زمان فعلی (تزریق‌شده) — تست‌پذیر و قطعی.
pub fn evaluate(record: &TrialRecord, now: i64) -> TrialVerdict {
    if now + CLOCK_SKEW_TOLERANCE_SECONDS < record.last_seen_at {
        return TrialVerdict::ClockRollback;
    }
    let remaining = record.started_at + TRIAL_SECONDS - now;
    if remaining <= 0 {
        TrialVerdict::Expired
    } else {
        TrialVerdict::Active { remaining_seconds: remaining }
    }
}

/// به‌روزرسانی رکورد با «الان»؛ last_seen_at فقط جلو می‌رود.
pub fn touch(record: &TrialRecord, now: i64) -> TrialRecord {
    TrialRecord {
        started_at: record.started_at,
        last_seen_at: record.last_seen_at.max(now),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn record(start: i64) -> TrialRecord {
        TrialRecord { started_at: start, last_seen_at: start }
    }

    #[test]
    fn trial_is_active_before_72_hours() {
        let start = 1_000_000;
        assert_eq!(
            evaluate(&record(start), start + TRIAL_SECONDS - 60),
            TrialVerdict::Active { remaining_seconds: 60 }
        );
    }

    #[test]
    fn trial_expires_after_72_hours() {
        let start = 1_000_000;
        assert_eq!(evaluate(&record(start), start + TRIAL_SECONDS + 1), TrialVerdict::Expired);
    }

    #[test]
    fn clock_rollback_is_detected() {
        let start = 1_000_000;
        let seen = TrialRecord { started_at: start, last_seen_at: start + 10 * 3600 };
        assert_eq!(evaluate(&seen, start + 3600), TrialVerdict::ClockRollback);
    }

    #[test]
    fn touch_never_moves_last_seen_backwards() {
        let start = 1_000_000;
        let seen = TrialRecord { started_at: start, last_seen_at: start + 5000 };
        assert_eq!(touch(&seen, start + 100).last_seen_at, start + 5000);
        assert_eq!(touch(&seen, start + 9000).last_seen_at, start + 9000);
    }
}
