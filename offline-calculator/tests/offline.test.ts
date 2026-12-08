/**
 * تست‌های قواعد اختصاصی نسخه آفلاین:
 * - فقط تنظیمات ماندگار است و محاسبه/مشتری/نتیجه ذخیره نمی‌شود
 * - خطاهای اعتبارسنجی فارسی‌اند
 * - داده ذخیره‌شده خراب یا ناشناخته، برنامه را نمی‌شکند
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_FORM, type CalculatorForm, type OfflineSettings } from '../src/app/lib/types';
import { DEFAULT_SETTINGS, STORAGE_KEY, loadSettings, parseSettings, saveSettings } from '../src/app/lib/storage';
import { calculate, validateForm } from '../src/app/lib/calculate';
import { sanitizeNumericText, toNumberValue } from '../src/app/lib/numbers';

const settings: OfflineSettings = {
  ...DEFAULT_SETTINGS,
  boardRates: DEFAULT_SETTINGS.boardRates.map((rate) =>
    rate.id === 'board-2mm-default' ? { ...rate, pricePerKgToman: 50000, sheetWeightKg: 3.2 } : rate,
  ),
  coverRates: DEFAULT_SETTINGS.coverRates.map((rate) =>
    rate.id === 'cover-glossy-default' ? { ...rate, pricePerSheetToman: 12000 } : rate,
  ),
};

const filled: CalculatorForm = {
  ...DEFAULT_FORM(settings),
  widthMm: 200,
  lengthMm: 300,
  baseHeightMm: 50,
  lidHeightMm: 30,
  quantity: 1000,
};

/** همان ورودی مرجع پروژه آنلاین: بدون سود و بدون مالیات (مبلغ ۵۲٬۰۰۰٬۰۰۰) */
const reference: CalculatorForm = { ...filled, profitPercent: 0, taxEnabled: false, taxPercent: 0 };

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  };
}

describe('ماندگاری تنظیمات', () => {
  it('فقط کلید تنظیمات در حافظه محلی نوشته می‌شود', () => {
    const storage = memoryStorage();
    saveSettings(settings, storage as unknown as Storage);
    expect([...storage.data.keys()]).toEqual([STORAGE_KEY]);
  });

  it('محاسبه، مشتری و نتیجه در حافظه ذخیره نمی‌شوند', () => {
    const storage = memoryStorage();
    calculate(filled, settings);
    saveSettings(settings, storage as unknown as Storage);
    const stored = storage.data.get(STORAGE_KEY)!;
    for (const forbidden of ['customer', 'quote', 'result', 'finalTotal', 'boardSheets', 'history']) {
      expect(stored.toLowerCase()).not.toContain(forbidden.toLowerCase());
    }
  });

  it('تنظیمات ذخیره‌شده و بازخوانی‌شده یکسان است', () => {
    const storage = memoryStorage();
    saveSettings({ ...settings, boardTrimMm: 18, defaultProfitPercent: 25 }, storage as unknown as Storage);
    const loaded = loadSettings(storage as unknown as Storage);
    expect(loaded.boardTrimMm).toBe(18);
    expect(loaded.defaultProfitPercent).toBe(25);
    expect(loaded.boardRates).toHaveLength(settings.boardRates.length);
    expect(loaded.coverRates).toHaveLength(settings.coverRates.length);
  });

  it('JSON خراب یا مقدار ناشناخته باعث خطا نمی‌شود و پیش‌فرض جایگزین می‌شود', () => {
    expect(parseSettings('{not json').boardTrimMm).toBe(DEFAULT_SETTINGS.boardTrimMm);
    expect(parseSettings('null').boardTrimMm).toBe(DEFAULT_SETTINGS.boardTrimMm);
    const messy = parseSettings(
      JSON.stringify({ boardTrimMm: 'x', coverRates: [{ id: 'c', kind: 'weird', pricePerSheetToman: '۲' }] }),
    );
    expect(messy.boardTrimMm).toBe(DEFAULT_SETTINGS.boardTrimMm);
    expect(messy.coverRates[0].kind).toBe('custom');
    expect(messy.coverRates[0].pricePerSheetToman).toBe(0);
  });

  it('نرخ پیش‌فرضِ حذف‌شده در فرم، خطای فارسی می‌دهد نه محاسبه با نرخ ناموجود', () => {
    const broken = { ...filled, boardRateId: 'deleted-rate' };
    const errors = validateForm(broken, settings);
    expect(errors.boardRateId).toBe('نرخ مقوای انتخابی یافت نشد.');
    expect(calculate(broken, settings).result).toBeNull();
  });
});

describe('اعتبارسنجی فارسی', () => {
  it('همه پیام‌های خطا فارسی هستند', () => {
    const errors = validateForm(DEFAULT_FORM(settings), settings);
    const messages = Object.values(errors);
    expect(messages.length).toBeGreaterThan(2);
    for (const message of messages) {
      expect(message).toMatch(/[\u0600-\u06FF]/);
      expect(message).not.toMatch(/[a-z]{4,}/i);
    }
  });

  it('تیراژ اعشاری و منفی رد می‌شود', () => {
    expect(validateForm({ ...filled, quantity: 10.5 }, settings).quantity).toBeTruthy();
    expect(validateForm({ ...filled, quantity: -1 }, settings).quantity).toBeTruthy();
    expect(validateForm({ ...filled, quantity: 0 }, settings).quantity).toBeTruthy();
  });

  it('درصد ضایعات خارج از ۰ تا ۱۰۰ و مبلغ منفی رد می‌شود', () => {
    expect(validateForm({ ...filled, wastePercent: 120 }, settings).wastePercent).toBeTruthy();
    expect(validateForm({ ...filled, servicesCostToman: -5 }, settings).servicesCostToman).toBeTruthy();
  });

  it('نرخ غیرفعال در محاسبه پذیرفته نمی‌شود', () => {
    const deactivated: OfflineSettings = {
      ...settings,
      boardRates: settings.boardRates.map((rate) => ({ ...rate, active: false })),
    };
    expect(validateForm(filled, deactivated).boardRateId).toBe('نرخ مقوای انتخابی غیرفعال است.');
  });
});

describe('محاسبه آفلاین', () => {
  it('محاسبه معتبر، نتیجه کامل با همان اعداد موتور می‌دهد', () => {
    const outcome = calculate(reference, settings);
    expect(outcome.ok).toBe(true);
    expect(outcome.result?.ok).toBe(true);
    expect(outcome.result?.quantities.boardSheets).toBe(250);
    expect(outcome.result?.totals.finalTotalToman).toBe(52000000);
  });

  it('تغییر ثابت فرمول در تنظیمات، ابعاد گسترده را تغییر می‌دهد', () => {
    const wider = { ...settings, boardTrimMm: 30 };
    const a = calculate(reference, settings).result!;
    const b = calculate(reference, wider).result!;
    expect(b.dimensions.board.baseWidthMm).toBe(a.dimensions.board.baseWidthMm + 15);
  });

  it('هزینه‌های جانبی و سود/مالیات روی مبلغ نهایی اثر می‌گذارند', () => {
    const simple = calculate(reference, settings).result!;
    const loaded = calculate(
      { ...reference, servicesCostToman: 1000000, profitPercent: 10, taxEnabled: true, taxPercent: 9 },
      settings,
    ).result!;
    expect(loaded.totals.finalTotalToman).toBeGreaterThan(simple.totals.finalTotalToman);
    expect(loaded.pricing.servicesCostToman).toBe(1000000);
  });

  it('۲۵۰ محاسبه پشت‌سرهم بدون وابستگی به شبکه/تاریخ انجام می‌شود', () => {
    for (let i = 0; i < 250; i += 1) {
      const outcome = calculate({ ...reference, quantity: 100 + i }, settings);
      expect(outcome.ok).toBe(true);
    }
  });
});

describe('ورودی عددی در فیلدها', () => {
  it('نقطه اعشار هنگام تایپ حذف نمی‌شود', () => {
    // «۱۰٫۵» و «10.5» هر دو باید ۱۰٫۵ خوانده شوند، نه ۱۰۵
    expect(toNumberValue('10.5')).toBe(10.5);
    expect(toNumberValue('۱۰٫۵')).toBe(10.5);
    expect(toNumberValue('۱۰.۵')).toBe(10.5);
  });

  it('متن خام فقط نویسه‌های مجاز عددی را نگه می‌دارد', () => {
    expect(sanitizeNumericText('12a3')).toBe('123');
    expect(sanitizeNumericText('1.5')).toBe('1.5');
    expect(sanitizeNumericText('۲۰۰')).toBe('۲۰۰');
    expect(sanitizeNumericText('1,200')).toBe('1,200');
    expect(sanitizeNumericText('<script>')).toBe('');
  });

  it('ورودی ناقص (خالی، نقطه تنها، منفی تنها) عدد تولید نمی‌کند', () => {
    for (const raw of ['', ' ', '.', '-', '،']) {
      expect(toNumberValue(raw)).toBe('');
    }
  });
});
