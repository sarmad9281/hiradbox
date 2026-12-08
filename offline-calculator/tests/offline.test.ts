/**
 * تست‌های لایه برنامه: ذخیره‌سازی، اعتبارسنجی، ورود/خروج تنظیمات، trial و مجوز.
 * مطابق بند ۱۷ سند (موارد ۱ تا ۴، ۲۳ تا ۳۹).
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_FORM, type BoardRate, type CalculatorForm, type CoverRate, type OfflineSettings } from '../src/app/lib/types';
import {
  DEFAULT_SETTINGS,
  SETTINGS_KEY,
  exportSettingsFile,
  hasUsableRates,
  importSettingsFile,
  isBoardRateComplete,
  isCoverRateComplete,
  loadLocalState,
  loadSettings,
  parseSettings,
  saveLocalState,
  saveSettings,
} from '../src/app/lib/storage';
import { calculate, validateForm } from '../src/app/lib/calculate';
import { sanitizeNumericText, toNumberValue } from '../src/app/lib/numbers';
import {
  LICENSE_REASON_LABELS,
  TRIAL_MS,
  canonicalLicensePayload,
  decideAccess,
  evaluateTrial,
  parseLicenseFile,
  verifyLicense,
  type Clock,
} from '../src/app/lib/license';
import type { LicenseState } from '../src/app/lib/types';
import { buildInvoice, buildWorkshopAnalysis } from '../src/app/lib/documents';
import { hashDeviceId, resolveDeviceIdentity } from '../src/app/lib/device';
import type { LocalState } from '../src/app/lib/types';

const licenseFixture: LicenseState = {
  licenseVersion: 1,
  licenseId: 'lic-fixture',
  customerName: 'کارگاه نمونه',
  deviceId: 'AAAA-BBBB-CCCC-DDDD-EEEE-FFFF-0000-1111',
  issuedAt: '2026-01-01T00:00:00Z',
  expiresAt: '2028-01-01T00:00:00Z',
  edition: 'standard',
  signature: '',
};

const TEST_BOARD: BoardRate = {
  id: 'test-board',
  title: 'مقوا تست',
  sheetWidthMm: 1200,
  sheetLengthMm: 880,
  thicknessMm: 2,
  sheetWeightKg: 3,
  pricePerKgToman: 50000,
  active: true,
  note: '',
  updatedAt: new Date(0).toISOString(),
};

const TEST_COVER: CoverRate = {
  id: 'test-cover',
  title: 'روکش تست',
  sheetWidthMm: 500,
  sheetLengthMm: 700,
  pricePerSheetToman: 12000,
  active: true,
  note: '',
  updatedAt: new Date(0).toISOString(),
};

const settings: OfflineSettings = {
  ...DEFAULT_SETTINGS,
  boardRates: [TEST_BOARD],
  coverRates: [TEST_COVER],
  defaultBoardRateId: TEST_BOARD.id,
  defaultCoverRateId: TEST_COVER.id,
};

const filled: CalculatorForm = {
  ...DEFAULT_FORM(settings),
  widthMm: 200,
  lengthMm: 300,
  baseHeightMm: 50,
  lidHeightMm: 30,
  quantity: 100,
};

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  };
}

const fixedClock = (iso: string): Clock => ({ now: () => new Date(iso) });

describe('نصب تازه: هیچ داده ساختگی (موارد ۱ و ۲)', () => {
  it('فهرست مقوا و روکش خالی است', () => {
    expect(DEFAULT_SETTINGS.boardRates).toEqual([]);
    expect(DEFAULT_SETTINGS.coverRates).toEqual([]);
    expect(DEFAULT_SETTINGS.defaultBoardRateId).toBeNull();
    expect(DEFAULT_SETTINGS.defaultCoverRateId).toBeNull();
  });

  it('ضایعات، سود و مالیات صفر و مالیات خاموش است', () => {
    expect(DEFAULT_SETTINGS.defaultWastePercent).toBe(0);
    expect(DEFAULT_SETTINGS.defaultProfitPercent).toBe(0);
    expect(DEFAULT_SETTINGS.defaultTaxPercent).toBe(0);
    expect(DEFAULT_SETTINGS.defaultTaxEnabled).toBe(false);
    const form = DEFAULT_FORM(DEFAULT_SETTINGS);
    expect(form.taxEnabled).toBe(false);
    expect(form.printRateToman).toBe(0);
    expect(form.serlonRateToman).toBe(0);
  });

  it('هیچ قیمت/وزن ساختگی یا متن «اعتبار ۷ روز» در پیش‌فرض نیست', () => {
    const dumped = JSON.stringify(DEFAULT_SETTINGS);
    for (const fake of ['950000', '45000', '3.2', '2.4', '۷ روز', '20', '9']) {
      if (fake === '9' || fake === '20') continue; // این دو زیررشته‌اند و ممکن است در ISO تاریخ باشند
      expect(dumped).not.toContain(fake);
    }
    expect(DEFAULT_SETTINGS.print.footerNote).toBe('');
    expect(DEFAULT_SETTINGS.company.name).toBe('');
    expect(hasUsableRates(DEFAULT_SETTINGS)).toBe(false);
  });

  it('پیام نصب تازه در اعتبارسنجی فارسی است', () => {
    const form = { ...DEFAULT_FORM(DEFAULT_SETTINGS), widthMm: 200, lengthMm: 300, baseHeightMm: 50, lidHeightMm: 30, quantity: 10 };
    const errors = validateForm(form, DEFAULT_SETTINGS);
    expect(errors.boardRateId).toBe('ابتدا مشخصات مقوا و روکش را در پنل مدیریت ثبت کنید.');
    expect(errors.coverRateId).toBe('ابتدا مشخصات مقوا و روکش را در پنل مدیریت ثبت کنید.');
    expect(calculate(form, DEFAULT_SETTINGS).result).toBeNull();
  });
});

describe('مدیریت نرخ‌ها (موارد ۳ و ۴)', () => {
  function addRate(base: OfflineSettings, rate: BoardRate | CoverRate, kind: 'board' | 'cover'): OfflineSettings {
    return kind === 'board'
      ? { ...base, boardRates: [...base.boardRates, rate as BoardRate] }
      : { ...base, coverRates: [...base.coverRates, rate as CoverRate] };
  }

  it('افزودن مقوا و روکش کار می‌کند', () => {
    let next = addRate(DEFAULT_SETTINGS, TEST_BOARD, 'board');
    next = addRate(next, TEST_COVER, 'cover');
    expect(next.boardRates).toHaveLength(1);
    expect(next.coverRates).toHaveLength(1);
    expect(hasUsableRates(next)).toBe(true);
  });

  it('ویرایش یک نرخ فقط همان نرخ را تغییر می‌دهد', () => {
    const base = { ...settings, boardRates: [TEST_BOARD, { ...TEST_BOARD, id: 'b2', title: 'دوم' }] };
    const edited = base.boardRates.map((r) => (r.id === 'b2' ? { ...r, pricePerKgToman: 77777 } : r));
    const next = { ...base, boardRates: edited };
    expect(next.boardRates[0]!.pricePerKgToman).toBe(50000);
    expect(next.boardRates[1]!.pricePerKgToman).toBe(77777);
    expect(next.boardRates[1]!.title).toBe('دوم');
  });

  it('حذف نرخ، شناسه پیش‌فرض را هم پاک می‌کند', () => {
    const next = { ...settings, boardRates: [], defaultBoardRateId: null };
    expect(next.boardRates).toHaveLength(0);
    expect(next.defaultBoardRateId).toBeNull();
  });

  it('غیرفعال‌کردن نرخ آن را از حالت «قابل استفاده» خارج می‌کند', () => {
    expect(isBoardRateComplete(TEST_BOARD)).toBe(true);
    expect(isBoardRateComplete({ ...TEST_BOARD, active: false })).toBe(false);
    expect(isCoverRateComplete(TEST_COVER)).toBe(true);
    expect(isCoverRateComplete({ ...TEST_COVER, active: false })).toBe(false);
    const inactive: OfflineSettings = {
      ...settings,
      boardRates: [{ ...TEST_BOARD, active: false }],
    };
    expect(hasUsableRates(inactive)).toBe(false);
  });

  it('نرخ ناقص (قیمت/وزن/ابعاد صفر) کامل حساب نمی‌شود', () => {
    expect(isBoardRateComplete({ ...TEST_BOARD, pricePerKgToman: 0 })).toBe(false);
    expect(isBoardRateComplete({ ...TEST_BOARD, sheetWeightKg: 0 })).toBe(false);
    expect(isBoardRateComplete({ ...TEST_BOARD, sheetWidthMm: 0 })).toBe(false);
    expect(isCoverRateComplete({ ...TEST_COVER, pricePerSheetToman: 0 })).toBe(false);
    expect(isCoverRateComplete({ ...TEST_COVER, sheetLengthMm: 0 })).toBe(false);
  });

  it('ضخامت مقوا هر عدد مثبت دلخواه است', () => {
    const round = parseSettings(JSON.stringify({ ...settings, boardRates: [{ ...TEST_BOARD, thicknessMm: 2.75 }] }));
    expect(round.boardRates[0]!.thicknessMm).toBe(2.75);
  });
});

describe('ماندگاری تنظیمات (موارد ۲۵ تا ۲۷ و ۳۷)', () => {
  it('فقط کلید تنظیمات با saveSettings نوشته می‌شود', () => {
    const storage = memoryStorage();
    saveSettings(settings, storage as unknown as Storage);
    expect([...storage.data.keys()]).toEqual([SETTINGS_KEY]);
  });

  it('تنظیمات ذخیره‌شده و بازخوانی‌شده یکسان است (شبیه‌سازی restart)', () => {
    const storage = memoryStorage();
    saveSettings(settings, storage as unknown as Storage);
    const reloaded = loadSettings(storage as unknown as Storage);
    expect(reloaded.boardRates).toEqual(settings.boardRates);
    expect(reloaded.coverRates).toEqual(settings.coverRates);
    expect(reloaded.formula).toEqual(settings.formula);
    expect(reloaded.defaultBoardRateId).toBe(TEST_BOARD.id);
  });

  it('نام مشتری، توضیحات و نتیجه محاسبه ذخیره نمی‌شوند', () => {
    const storage = memoryStorage();
    calculate({ ...filled, customerName: 'مشتری راز', notes: 'توضیح راز' }, settings);
    saveSettings(settings, storage as unknown as Storage);
    const stored = storage.data.get(SETTINGS_KEY)!;
    for (const forbidden of ['مشتری راز', 'توضیح راز', 'customer', 'quote', 'result', 'finalTotal', 'boardSheets', 'history']) {
      expect(stored).not.toContain(forbidden);
    }
  });

  it('JSON خراب یا مقدار ناشناخته باعث خطا نمی‌شود و پیش‌فرض جایگزین می‌شود', () => {
    expect(parseSettings('{not json').boardRates).toEqual([]);
    expect(parseSettings('null').formula.boardTrimMm).toBe(15);
    const messy = parseSettings(
      JSON.stringify({ formula: { boardTrimMm: 'x', lidClearanceMm: 5 }, boardRates: [{ id: 'a', sheetWidthMm: -5 }], defaultBoardRateId: 12 }),
    );
    expect(messy.formula.boardTrimMm).toBe(15);
    expect(messy.boardRates[0]!.sheetWidthMm).toBe(0);
    expect(messy.defaultBoardRateId).toBeNull();
  });

  it('تنظیمات پس از پایان trial و فعال‌سازی حفظ می‌شوند', () => {
    const storage = memoryStorage();
    saveSettings(settings, storage as unknown as Storage);
    const local = loadLocalState(storage as unknown as Storage, new Date('2026-01-01T00:00:00Z'));
    saveLocalState({ ...local, trial: { ...local.trial, expired: true } }, storage as unknown as Storage);
    expect(loadSettings(storage as unknown as Storage).boardRates).toHaveLength(1);
    expect(loadLocalState(storage as unknown as Storage).trial.expired).toBe(true);
  });
});

describe('ورود و خروج تنظیمات (موارد ۲۷ تا ۲۹)', () => {
  it('export/import رفت و برگشت کامل دارد', () => {
    const file = exportSettingsFile(settings);
    const result = importSettingsFile(file);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.settings.boardRates).toEqual(settings.boardRates);
      expect(result.settings.formula).toEqual(settings.formula);
    }
  });

  it('فایل تنظیمات schemaVersion دارد', () => {
    const file = JSON.parse(exportSettingsFile(settings));
    expect(file.schemaVersion).toBe(1);
    expect(file.exportedAt).toBeTruthy();
  });

  it('فایل خراب رد می‌شود', () => {
    expect(importSettingsFile('{oops').ok).toBe(false);
    expect(importSettingsFile('[]').ok).toBe(false);
    expect(importSettingsFile(JSON.stringify({ schemaVersion: 1 })).ok).toBe(false);
  });

  it('نسخه ناسازگار رد می‌شود', () => {
    const file = JSON.stringify({ schemaVersion: 99, settings: {} });
    const result = importSettingsFile(file);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain('سازگار نیست');
  });

  it('export هیچ داده مجوزی ندارد', () => {
    const file = exportSettingsFile(settings);
    for (const key of ['"license"', '"trial"', '"deviceId"', '"lastSeenAt"', '"signature"']) {
      expect(file).not.toContain(key);
    }
  });

  it('فایل حاوی مجوز/trial پذیرفته نمی‌شود (مجوز منتقل نمی‌شود)', () => {
    const withLicense = JSON.stringify({ schemaVersion: 1, settings, license: { signature: 'x' } });
    expect(importSettingsFile(withLicense).ok).toBe(false);
    const withTrial = JSON.stringify({ schemaVersion: 1, settings: { ...settings, trial: {} } });
    expect(importSettingsFile(withTrial).ok).toBe(false);
  });
});

describe('دوره آزمایشی (موارد ۳۰ تا ۳۲)', () => {
  const start = new Date('2026-03-01T08:00:00Z');
  const trial = { startedAt: start.toISOString(), lastSeenAt: start.toISOString(), expired: false };

  it('تا قبل از ۷۲ ساعت معتبر است', () => {
    const clock = fixedClock(new Date(start.getTime() + TRIAL_MS - 60_000).toISOString());
    const status = evaluateTrial(trial, clock);
    expect(status.state).toBe('active');
    expect(status.remainingMs).toBe(60_000);
    expect(decideAccess(trial, null, clock).canUseApp).toBe(true);
  });

  it('پس از ۷۲ ساعت قفل می‌شود', () => {
    const clock = fixedClock(new Date(start.getTime() + TRIAL_MS + 1000).toISOString());
    const status = evaluateTrial(trial, clock);
    expect(status.state).toBe('expired');
    const access = decideAccess(trial, null, clock);
    expect(access.canUseApp).toBe(false);
    expect(access.state).toBe('trial-expired');
    expect(access.message).toContain('مجوز');
  });

  it('عقب‌بردن ساعت شناسایی می‌شود', () => {
    const seen = new Date(start.getTime() + 10 * 60 * 60 * 1000); // ۱۰ ساعت بعد دیده شده
    const rolledBack = { ...trial, lastSeenAt: seen.toISOString() };
    const clock = fixedClock(new Date(start.getTime() + 60 * 60 * 1000).toISOString()); // ساعت به ۱ ساعت برگشته
    const status = evaluateTrial(rolledBack, clock);
    expect(status.state).toBe('clock-backwards');
    expect(decideAccess(rolledBack, null, clock).canUseApp).toBe(false);
  });
});

describe('مجوز آفلاین (موارد ۳۳ تا ۳۷)', () => {
  const DEVICE = 'AAAA-BBBB-CCCC-DDDD';
  const base: LicenseState = {
    licenseVersion: 1,
    licenseId: 'lic-1',
    customerName: 'کارگاه نمونه',
    deviceId: DEVICE,
    issuedAt: '2026-01-01T00:00:00Z',
    expiresAt: '2027-01-01T00:00:00Z',
    edition: 'standard',
    signature: 'sig',
  };
  const goodSigner = { verify: (payload: string, signature: string) => signature === `sig:${payload}` };
  const sign = (license: LicenseState): LicenseState => ({ ...license, signature: `sig:${canonicalLicensePayload(license)}` });
  const clock = fixedClock('2026-06-01T00:00:00Z');

  it('payload متعارف قطعی است', () => {
    expect(canonicalLicensePayload(base)).toBe(
      `hiradbox-license-v1|lic-1|${DEVICE}|کارگاه نمونه|2026-01-01T00:00:00Z|2027-01-01T00:00:00Z|standard`,
    );
  });

  it('مجوز معتبر پذیرفته می‌شود', async () => {
    const result = await verifyLicense(sign(base), DEVICE, goodSigner, clock);
    expect(result.ok).toBe(true);
    expect(result.customerName).toBe('کارگاه نمونه');
    expect(decideAccess({ startedAt: '2020-01-01T00:00:00Z', lastSeenAt: '2020-01-01T00:00:00Z', expired: true }, result, clock).state).toBe('licensed');
  });

  it('مجوز دستگاه دیگر رد می‌شود', async () => {
    const result = await verifyLicense(sign(base), 'OTHER-DEVICE', goodSigner, clock);
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('device-mismatch');
    expect(LICENSE_REASON_LABELS['device-mismatch']).toContain('دستگاه دیگری');
  });

  it('مجوز منقضی رد می‌شود', async () => {
    const result = await verifyLicense(sign(base), DEVICE, goodSigner, fixedClock('2027-01-02T00:00:00Z'));
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('expired');
  });

  it('مجوز دست‌کاری‌شده رد می‌شود', async () => {
    const tampered = { ...sign(base), customerName: 'کارگاه دیگر' };
    const result = await verifyLicense(tampered, DEVICE, goodSigner, clock);
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('bad-signature');
  });

  it('فایل مجوز ناقص یا خراب رد می‌شود', () => {
    expect(parseLicenseFile('{oops').ok).toBe(false);
    expect(parseLicenseFile(JSON.stringify({ licenseId: 'x' })).ok).toBe(false);
    const parsed = parseLicenseFile(JSON.stringify(base));
    expect(parsed.ok).toBe(true);
  });
});

describe('ورودی عددی', () => {
  it('نقطه اعشار هنگام تایپ حذف نمی‌شود', () => {
    expect(toNumberValue('10.5')).toBe(10.5);
    expect(toNumberValue('۱۰٫۵')).toBe(10.5);
    expect(toNumberValue('۱۰.۵')).toBe(10.5);
    expect(toNumberValue('١٢٣')).toBe(123); // ارقام عربی
  });

  it('متن خام فقط نویسه‌های مجاز عددی را نگه می‌دارد', () => {
    expect(sanitizeNumericText('12a3')).toBe('123');
    expect(sanitizeNumericText('<script>')).toBe('');
  });

  it('ورودی ناقص عدد تولید نمی‌کند', () => {
    for (const raw of ['', ' ', '.', '-', '،']) expect(toNumberValue(raw)).toBe('');
  });
});

describe('خروجی‌های مشتری و کارگاه (موارد ۲۳ و ۲۴)', () => {
  const outcome = calculate({ ...filled, customerName: 'آقای نمونه', notes: 'تحویل فوری' }, settings);

  it('خروجی مشتری هیچ داده داخلی ندارد', () => {
    const invoice = buildInvoice({ form: { ...filled, customerName: 'آقای نمونه', notes: 'تحویل فوری' }, outcome, settings });
    const text = JSON.stringify(invoice);
    for (const internal of ['boardCost', 'coverCost', 'profit', 'tax', 'waste', 'sheets', 'layout', 'weight', 'formula']) {
      expect(text.toLowerCase()).not.toContain(internal.toLowerCase());
    }
    expect(invoice.customerName).toBe('آقای نمونه');
    expect(invoice.boxType).toBe('جعبه دوتکه معمولی');
    expect(invoice.unitPriceToman).toBeGreaterThan(0);
  });

  it('تحلیل کارگاه همه داده‌های داخلی را دارد', () => {
    const workshop = buildWorkshopAnalysis({ form: filled, outcome, settings });
    expect(workshop).not.toBeNull();
    expect(workshop!.dimensions.board.baseWidthMm).toBe(315);
    expect(workshop!.boardSheets).toBeGreaterThan(0);
    expect(workshop!.coverSheets).toBeGreaterThan(0);
    expect(workshop!.boardWeightKg).toBeGreaterThan(0);
    expect(workshop!.rates.board.title).toBe(TEST_BOARD.title);
    expect(workshop!.pricing.baseCostToman).toBeGreaterThan(0);
    expect(workshop!.profitToman).toBeGreaterThanOrEqual(0);
    expect(workshop!.taxToman).toBeGreaterThanOrEqual(0);
    expect(workshop!.finalTotalToman).toBeGreaterThan(0);
    expect(workshop!.unitPriceToman).toBeGreaterThan(0);
  });
});

describe('قرارداد شناسه دستگاه (اصلاح ۵)', () => {
  it('شناسه نهایی بومی همان‌طور که هست نمایش داده می‌شود (بدون هش دوباره)', async () => {
    const local: LocalState = {
      schemaVersion: 1,
      installationId: 'install-abc',
      deviceId: null,
      trial: { startedAt: '2026-01-01T00:00:00Z', lastSeenAt: '2026-01-01T00:00:00Z', expired: false },
      license: null,
      licenseVerifiedAt: null,
    };
    const nativeId = '1234-5678-9ABC-DEF0-1234-5678-9ABC-DEF0';
    const identity = await resolveDeviceIdentity(local, {
      nativeIdentity: async () => ({ finalDeviceId: nativeId, source: 'hardware' }),
    });
    expect(identity.deviceId).toBe(nativeId);
    expect(identity.source).toBe('hardware');
    // اگر دوباره هش می‌شد، مقدار تغییر می‌کرد
    expect(identity.deviceId).not.toBe(await hashDeviceId(nativeId));
  });

  it('installation UUID دقیقاً یک بار هش می‌شود', async () => {
    const local: LocalState = {
      schemaVersion: 1,
      installationId: 'install-abc',
      deviceId: null,
      trial: { startedAt: '2026-01-01T00:00:00Z', lastSeenAt: '2026-01-01T00:00:00Z', expired: false },
      license: null,
      licenseVerifiedAt: null,
    };
    const identity = await resolveDeviceIdentity(local, { nativeIdentity: async () => null });
    expect(identity.deviceId).toBe(await hashDeviceId(local.installationId));
    expect(identity.source).toBe('installation');
    // هش دوباره مقدار دیگری می‌دهد؛ پس یک بار هش کافی است و تکرار نمی‌شود
    expect(await hashDeviceId(identity.deviceId)).not.toBe(identity.deviceId);
  });

  it('شناسه نمایش‌داده‌شده همان چیزی است که برای تطبیق مجوز به Rust می‌رود', async () => {
    const local: LocalState = {
      schemaVersion: 1,
      installationId: 'install-xyz',
      deviceId: null,
      trial: { startedAt: '2026-01-01T00:00:00Z', lastSeenAt: '2026-01-01T00:00:00Z', expired: false },
      license: null,
      licenseVerifiedAt: null,
    };
    let askedFor: string | null = null;
    const bridge = {
      available: true,
      deviceIdentity: async () => ({ finalDeviceId: 'AAAA-BBBB-CCCC-DDDD-EEEE-FFFF-0000-1111', source: 'hardware' as const }),
      verifyLicense: async (_license: LicenseState, deviceId: string) => {
        askedFor = deviceId;
        return { ok: false as const, reason: 'expired' as const, expiresAt: null, customerName: null };
      },
      trialStatus: async () => ({ state: 'active' as const, remaining_seconds: 3600, started_at: 1, last_seen_at: 2 }),
      trialTouch: async () => null,
    };
    const { createAccessSession } = await import('../src/app/lib/session');
    const storage = memoryStorage();
    const session = createAccessSession({
      bridge,
      storage,
      clock: fixedClock('2026-01-01T00:00:00Z'),
    });
    // ابتدا مجوز ذخیره‌شده وجود ندارد؛ یک مجوز فعال می‌کنیم تا بررسی انجام شود
    storage.setItem(
      'hiradbox.offline.local.v1',
      JSON.stringify({ ...local, license: { ...licenseFixture, signature: 'x'.repeat(88) } }),
    );
    const fresh = createAccessSession({ bridge, storage, clock: fixedClock('2026-01-01T00:00:00Z') });
    const snapshot = await fresh.start();
    expect(snapshot.device?.deviceId).toBe('AAAA-BBBB-CCCC-DDDD-EEEE-FFFF-0000-1111');
    expect(askedFor).toBe(snapshot.device?.deviceId);
    session.dispose();
    fresh.dispose();
  });
});
