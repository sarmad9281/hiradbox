import { describe, expect, it } from 'vitest';
import {
  formatJalaliDate,
  formatJalaliDateTime,
  formatNumber,
  formatToman,
  isoToJalaliInput,
  jalaliStringToIso,
  toEnglishDigits,
  toJalaliParts,
  toPersianDigits,
} from '../src/shared/jalali';

describe('قالب‌بندی اعداد', () => {
  it('جداکننده هزارگان و ارقام فارسی', () => {
    expect(formatNumber(1000)).toBe('۱٬۰۰۰');
    expect(formatNumber(1234567)).toBe('۱٬۲۳۴٬۵۶۷');
    expect(formatNumber(0)).toBe('۰');
    expect(formatNumber(-2500)).toBe('−۲٬۵۰۰');
  });

  it('اعشار با ممیز فارسی', () => {
    expect(formatNumber(1.5, 1)).toBe('۱٫۵');
    expect(formatNumber(12.345, 2)).toBe('۱۲٫۳۵');
    expect(formatNumber(12.344, 2)).toBe('۱۲٫۳۴');
  });

  it('مبلغ تومان', () => {
    expect(formatToman(52000000)).toBe('۵۲٬۰۰۰٬۰۰۰ تومان');
    expect(formatToman(null)).toBe('—');
  });

  it('تبدیل ارقام فارسی و عربی به لاتین', () => {
    expect(toEnglishDigits('۱۲۳۴۵')).toBe('12345');
    expect(toEnglishDigits('٤٥٦')).toBe('456');
    expect(toPersianDigits('123')).toBe('۱۲۳');
  });
});

describe('تاریخ شمسی', () => {
  it('نمایش تاریخ شمسی از ISO', () => {
    expect(formatJalaliDate('2026-03-21T10:00:00.000Z')).toMatch(/^۱۴۰۵\/۰۱\/۰۱$/);
  });

  it('تبدیل شمسی به ISO (UTC) و برگشت', () => {
    // ۱ فروردین ۱۴۰۵ = ۲۱ مارس ۲۰۲۶
    const iso = jalaliStringToIso('۱۴۰۵/۰۱/۰۱');
    expect(iso).toBe('2026-03-21T00:00:00.000Z');
    // مقدار input تاریخ همیشه با ارقام لاتین است
    expect(isoToJalaliInput(iso)).toBe('1405/01/01');
  });

  it('ورودی تاریخ داخل رابط کاربری به UTC نیمه‌شب تبدیل می‌شود', () => {
    expect(jalaliStringToIso('1404/12/29')).toBe('2026-03-20T00:00:00.000Z');
  });

  it('تاریخ نامعتبر null برمی‌گرداند', () => {
    expect(jalaliStringToIso('۱۴۰۵/۱۳/۰۱')).toBeNull();
    expect(jalaliStringToIso('abc')).toBeNull();
  });

  it('تاریخ و ساعت بر اساس منطقه زمانی نمایش (ایران) محاسبه می‌شود', () => {
    // ۲۰:۳۰ UTC معادل ۰۰:۰۰ روز بعد در تهران است
    const parts = toJalaliParts('2026-03-20T20:30:00.000Z');
    expect(parts.hour).toBe(0);
    expect(parts.minute).toBe(0);
    expect(formatJalaliDateTime('2026-03-20T20:30:00.000Z')).toBe('۱۴۰۵/۰۱/۰۱ - ۰۰:۰۰');
  });
});
