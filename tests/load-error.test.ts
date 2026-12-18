import { describe, expect, it } from 'vitest';
import { ApiError } from '../src/client/lib/api';
import { classifyLoadError, LOAD_ERRORS } from '../src/client/lib/load-error';

describe('طبقه‌بندی خطای بررسی نشست (بنر ارتباط)', () => {
  it('مهلت ۱۲ ثانیهٔ خودمان را به‌عنوان قطع ارتباط گزارش نمی‌کند', () => {
    const info = classifyLoadError(new ApiError('NETWORK', 'ارتباط با سرور برقرار نشد.', 0), true);
    expect(info.title).toBe(LOAD_ERRORS.deadline.title);
    expect(info.title).not.toBe(LOAD_ERRORS.network.title);
    expect(info.detail).toContain('۱۲ ثانیه');
    expect(info.detail).toContain('تلاش دوباره');
  });

  it('خطای شبکه واقعی عنوان ارتباط و راهنمای نشست می‌گیرد', () => {
    const info = classifyLoadError(new ApiError('NETWORK', 'ارتباط با سرور برقرار نشد.', 0), false);
    expect(info.title).toBe(LOAD_ERRORS.network.title);
    expect(info.detail).toContain('تلاش دوباره');
    expect(info.detail).toContain('نشست شما از بین نرفته');
  });

  it('خطای ۵xx سرور را «خطای سامانه» می‌نامد نه قطع ارتباط', () => {
    const info = classifyLoadError(new ApiError('INTERNAL', 'خطا در ارتباط با سرور رخ داد.', 500), false);
    expect(info.title).toBe(LOAD_ERRORS.server.title);
    expect(info.title).not.toBe(LOAD_ERRORS.network.title);
  });

  it('پاسخ ۲xx بدون JSON (مثلاً HTML) را «پاسخ نامعتبر» می‌نامد', () => {
    const info = classifyLoadError(new ApiError('INVALID_RESPONSE', 'پاسخ نامعتبر از سرور دریافت شد.', 200), false);
    expect(info.title).toBe(LOAD_ERRORS.protocol.title);
    expect(info.title).not.toBe(LOAD_ERRORS.network.title);
  });

  it('هنگام مهلت، شبکهٔ واقعی/۵xx/پاسخ نامعتبر فرعی‌اند — مهلت اولویت دارد', () => {
    expect(classifyLoadError(new ApiError('INTERNAL', 'x', 500), true).title).toBe(LOAD_ERRORS.deadline.title);
    expect(classifyLoadError(new ApiError('INVALID_RESPONSE', 'x', 200), true).title).toBe(LOAD_ERRORS.deadline.title);
  });

  it('خطای setup/status پس از پاسخ سالم auth/me هرگز عنوان قطع ارتباط نمی‌گیرد (باگ مهلت مشترک)', () => {
    // این همان وضعیتی است که قبلاً روی سرور سالم بنر «ارتباط با سامانه برقرار نشد» نشان می‌داد.
    expect(LOAD_ERRORS.setupStatus.title).not.toBe(LOAD_ERRORS.network.title);
    expect(LOAD_ERRORS.setupStatus.detail).toContain('تلاش دوباره');
    expect(LOAD_ERRORS.setupStatus.detail).not.toContain('اینترنت');
  });

  it('همه پیام‌ها فارسی‌اند و دکمهٔ تلاش مجدد را یادآوری می‌کنند', () => {
    for (const info of Object.values(LOAD_ERRORS)) {
      expect(info.title.trim().length).toBeGreaterThan(0);
      expect(/[؀-ۿ]/.test(info.title)).toBe(true);
      expect(/[؀-ۿ]/.test(info.detail)).toBe(true);
      expect(info.detail).toContain('تلاش دوباره');
    }
  });
});
