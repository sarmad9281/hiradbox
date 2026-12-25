import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createClient, referenceQuoteBody, seedRates, type TestClient } from './helpers/harness';

let client: TestClient;

beforeEach(() => {
  client = createClient();
});

afterEach(() => {
  client.close();
});

describe('سلامت و راه‌اندازی اولیه', () => {
  it('health بدون ورود در دسترس است و آمادگی پایگاه داده و secret را بررسی می‌کند', async () => {
    const response = await client.request('/api/health');
    expect(response.status).toBe(200);
    expect(response.data.data.database).toBe('ok');
    expect(response.data.data.authentication).toBe('configured');
    expect(response.data.data.status).toBe('ok');
    expect(response.raw.headers.get('cache-control')).toContain('no-store');
  });

  it('آستانهٔ سازگار secret شانزده کاراکتر است', async () => {
    const minimumSecretClient = createClient('x'.repeat(16));
    const tooShortSecretClient = createClient('x'.repeat(15));
    try {
      const minimumSecret = await minimumSecretClient.request('/api/health');
      expect(minimumSecret.status).toBe(200);
      expect(minimumSecret.data.data.authentication).toBe('configured');

      const tooShortSecret = await tooShortSecretClient.request('/api/health');
      expect(tooShortSecret.status).toBe(503);
      expect(tooShortSecret.data.data.authentication).toBe('misconfigured');
    } finally {
      minimumSecretClient.close();
      tooShortSecretClient.close();
    }
  });

  it('liveness حتی هنگام پیکربندی ناقص پاسخ می‌دهد و readiness را 503 می‌کند', async () => {
    const unconfiguredClient = createClient(null);
    try {
      const live = await unconfiguredClient.request('/api/health/live');
      expect(live.status).toBe(200);
      expect(live.data.data.status).toBe('alive');

      const readiness = await unconfiguredClient.request('/api/health/ready');
      expect(readiness.status).toBe(503);
      expect(readiness.data.data.database).toBe('ok');
      expect(readiness.data.data.authentication).toBe('misconfigured');
      expect(readiness.data.data.status).toBe('degraded');
    } finally {
      unconfiguredClient.close();
    }
  });

  it('readiness خرابی اتصال D1 را از سالم بودن Worker جدا می‌کند', async () => {
    const unavailableClient = createClient();
    unavailableClient.close();

    const live = await unavailableClient.request('/api/health/live');
    expect(live.status).toBe(200);

    const readiness = await unavailableClient.request('/api/health');
    expect(readiness.status).toBe(503);
    expect(readiness.data.data.database).toBe('error');
    expect(readiness.data.data.authentication).toBe('configured');
  });

  it('در ابتدا راه‌اندازی لازم است', async () => {
    const response = await client.request('/api/auth/setup/status');
    expect(response.data.data.setupRequired).toBe(true);
  });

  it('اولین مدیر ساخته می‌شود و صفحه راه‌اندازی غیرفعال می‌گردد', async () => {
    const admin = await client.setupAdmin();
    expect(admin.cookie).toContain('hb_session');

    const status = await client.request('/api/auth/setup/status');
    expect(status.data.data.setupRequired).toBe(false);

    const again = await client.request('/api/auth/setup', {
      method: 'POST',
      body: { fullName: 'مدیر دوم', username: 'admin2', password: 'Another1234' },
    });
    expect(again.status).toBe(409);
  });

  it('رمز کوتاه یا بدون عدد رد می‌شود', async () => {
    const weak = await client.request('/api/auth/setup', {
      method: 'POST',
      body: { fullName: 'مدیر', username: 'admin', password: 'abc' },
    });
    expect(weak.status).toBe(422);
    expect(weak.data.error.fields.password).toBeTruthy();
  });
});

describe('احراز هویت و دسترسی', () => {
  it('مسیرهای محافظت‌شده بدون ورود 401 می‌دهند', async () => {
    for (const path of ['/api/quotes', '/api/customers', '/api/rates/board', '/api/settings', '/api/dashboard']) {
      const response = await client.request(path);
      expect(response.status).toBe(401);
    }
  });

  it('ورود با رمز درست انجام می‌شود و رمز اشتباه رد می‌شود', async () => {
    await client.setupAdmin();
    const ok = await client.login('admin', 'Admin1234');
    expect(ok.status).toBe(200);
    expect(ok.csrfToken).toBeTruthy();

    const bad = await client.login('admin', 'WrongPassword1');
    expect(bad.status).toBe(401);
  });

  it('تلاش‌های ناموفق زیاد باعث محدودیت (429) می‌شود', async () => {
    await client.setupAdmin();
    let lastStatus = 0;
    for (let i = 0; i < 7; i += 1) {
      const attempt = await client.login('admin', `Wrong${i}Password`);
      lastStatus = attempt.status;
    }
    expect([401, 429]).toContain(lastStatus);
    expect(lastStatus).toBe(429);
  });

  it('درخواست تغییردهنده بدون توکن CSRF رد می‌شود', async () => {
    const admin = await client.setupAdmin();
    const response = await client.request('/api/customers', {
      method: 'POST',
      cookie: admin.cookie,
      body: { name: 'مشتری بدون CSRF' },
    });
    expect(response.status).toBe(403);
  });

  it('درخواست با Origin نامعتبر رد می‌شود', async () => {
    const admin = await client.setupAdmin();
    const response = await client.request('/api/customers', {
      method: 'POST',
      cookie: admin.cookie,
      csrf: admin.csrfToken,
      origin: 'https://evil.example',
      body: { name: 'منبع نامعتبر' },
    });
    expect(response.status).toBe(403);
  });

  it('کارمند به بخش مدیریتی دسترسی ندارد', async () => {
    const admin = await client.setupAdmin();
    const created = await client.request('/api/users', {
      method: 'POST',
      cookie: admin.cookie,
      csrf: admin.csrfToken,
      body: { fullName: 'کارمند یک', username: 'staff1', password: 'Staff1234', role: 'staff' },
    });
    expect(created.status).toBe(201);

    const staffLogin = await client.login('staff1', 'Staff1234');
    expect(staffLogin.status).toBe(200);

    const users = await client.request('/api/users', { cookie: staffLogin.cookie! });
    expect(users.status).toBe(403);

    const publicSettings = await client.request('/api/settings', { cookie: staffLogin.cookie! });
    expect(publicSettings.data.data.coverPaperPricePerGramToman).toBe(0);
    expect(publicSettings.data.data.fourColorZincPricePerPlateToman).toBe(0);

    const settings = await client.request('/api/settings', {
      method: 'PUT',
      cookie: staffLogin.cookie!,
      csrf: staffLogin.csrfToken!,
      body: { boardTrimMm: 1 },
    });
    expect(settings.status).toBe(403);
  });

  it('غیرفعال‌کردن آخرین مدیر فعال ممنوع است', async () => {
    const admin = await client.setupAdmin();
    const response = await client.request(`/api/users/${admin.userId}`, {
      method: 'PATCH',
      cookie: admin.cookie,
      csrf: admin.csrfToken,
      body: { active: false },
    });
    expect(response.status).toBe(409);
    // حساب اصلی هرگز غیرفعال نمی‌شود (همیشه حداقل یک مدیر فعال می‌ماند)
    expect(response.data.error.message).toContain('حساب اصلی');
  });

  it('کاربر غیرفعال نمی‌تواند وارد شود', async () => {
    const admin = await client.setupAdmin();
    const created = await client.request('/api/users', {
      method: 'POST',
      cookie: admin.cookie,
      csrf: admin.csrfToken,
      body: { fullName: 'کارمند دو', username: 'staff2', password: 'Staff1234', role: 'staff' },
    });
    const userId = created.data.data.id as string;
    await client.request(`/api/users/${userId}`, {
      method: 'PATCH',
      cookie: admin.cookie,
      csrf: admin.csrfToken,
      body: { active: false },
    });
    const attempt = await client.login('staff2', 'Staff1234');
    expect(attempt.status).toBe(401);
  });

  it('خروج نشست را باطل می‌کند', async () => {
    const admin = await client.setupAdmin();
    const logout = await client.request('/api/auth/logout', {
      method: 'POST',
      cookie: admin.cookie,
      csrf: admin.csrfToken,
    });
    expect(logout.status).toBe(200);
    const me = await client.request('/api/auth/me', { cookie: admin.cookie });
    expect(me.status).toBe(401);
  });

  it('رمز عبور هرگز به صورت plaintext در دیتابیس ذخیره نمی‌شود', async () => {
    await client.setupAdmin();
    const row = await client.db
      .prepare('SELECT password_hash, password_salt, password_iterations FROM users LIMIT 1')
      .first<{ password_hash: string; password_salt: string; password_iterations: number }>();
    expect(row).toBeTruthy();
    expect(row!.password_hash).not.toContain('Admin1234');
    expect(row!.password_hash.length).toBe(64);
    expect(row!.password_salt.length).toBe(32);
    // Production Workers reject PBKDF2 above 100,000 iterations.
    expect(row!.password_iterations).toBe(100_000);
  });
});

describe('مشتریان و نرخ‌ها', () => {
  it('مشتری ساخته و جست‌وجو می‌شود', async () => {
    const admin = await client.setupAdmin();
    await client.request('/api/customers', {
      method: 'POST',
      cookie: admin.cookie,
      csrf: admin.csrfToken,
      body: { name: 'بازرگانی نمونه', phone: '09121112233' },
    });
    const byName = await client.request('/api/customers?q=بازرگانی', { cookie: admin.cookie });
    expect(byName.data.data.items).toHaveLength(1);
    const byPhone = await client.request('/api/customers?q=0912', { cookie: admin.cookie });
    expect(byPhone.data.data.items).toHaveLength(1);
    const none = await client.request('/api/customers?q=ناموجود', { cookie: admin.cookie });
    expect(none.data.data.items).toHaveLength(0);
  });

  it('نرخ مقوا با اعتبارسنجی ذخیره می‌شود و ضخامت غیرمجاز رد می‌شود', async () => {
    const admin = await client.setupAdmin();
    const invalid = await client.request('/api/rates/board', {
      method: 'POST',
      cookie: admin.cookie,
      csrf: admin.csrfToken,
      body: {
        title: 'مقوا',
        thicknessMm: 3,
        sheetWidthMm: 1200,
        sheetLengthMm: 880,
        pricePerKgToman: 50000,
        sheetWeightKg: 3.2,
        effectiveFrom: new Date().toISOString(),
      },
    });
    expect(invalid.status).toBe(422);
    expect(invalid.data.error.fields.thicknessMm).toBeTruthy();

    const valid = await client.request('/api/rates/board', {
      method: 'POST',
      cookie: admin.cookie,
      csrf: admin.csrfToken,
      body: {
        title: 'مقوا ۲ میلی‌متر',
        thicknessMm: 2,
        sheetWidthMm: 1200,
        sheetLengthMm: 880,
        pricePerKgToman: 50000,
        sheetWeightKg: 3.2,
        effectiveFrom: new Date().toISOString(),
      },
    });
    expect(valid.status).toBe(201);
  });

  it('نسخه جدید نرخ، نرخ قبلی را غیرفعال می‌کند', async () => {
    const admin = await client.setupAdmin();
    const rates = await seedRates(client, admin.cookie, admin.csrfToken);
    const version = await client.request(`/api/rates/board/${rates.boardRateId}/version`, {
      method: 'POST',
      cookie: admin.cookie,
      csrf: admin.csrfToken,
      body: { pricePerKgToman: 61000, effectiveFrom: new Date().toISOString() },
    });
    expect(version.status).toBe(201);

    const active = await client.request('/api/rates/board', { cookie: admin.cookie });
    expect(active.data.data).toHaveLength(1);
    expect(active.data.data[0].pricePerKgToman).toBe(61000);

    const all = await client.request('/api/rates/board?includeInactive=1', { cookie: admin.cookie });
    expect(all.data.data).toHaveLength(2);
    expect(all.data.data.filter((rate: { active: boolean }) => !rate.active)).toHaveLength(1);
  });

  it('نرخ استفاده‌شده در استعلام به‌صورت درجا تغییر نمی‌کند', async () => {
    const admin = await client.setupAdmin();
    const rates = await seedRates(client, admin.cookie, admin.csrfToken);
    await client.request('/api/quotes', {
      method: 'POST',
      cookie: admin.cookie,
      csrf: admin.csrfToken,
      body: referenceQuoteBody(rates.customerId, rates.boardRateId, rates.coverRateId),
    });

    const response = await client.request(`/api/rates/board/${rates.boardRateId}`, {
      method: 'PUT',
      cookie: admin.cookie,
      csrf: admin.csrfToken,
      body: {
        title: 'مقوا ۲ میل',
        thicknessMm: 2,
        sheetWidthMm: 1200,
        sheetLengthMm: 880,
        pricePerKgToman: 99000,
        sheetWeightKg: 3.2,
        effectiveFrom: new Date().toISOString(),
        active: true,
      },
    });
    expect(response.status).toBe(409);
    expect(response.data.error.message).toContain('نسخه جدید');
  });

  it('پلکان پرت مقوا و روکش مستقل ذخیره می‌شوند', async () => {
    const admin = await client.setupAdmin();
    const current = await client.request('/api/settings', { cookie: admin.cookie });
    const boardWasteTiers = [{ minQuantity: 1, percent: 3 }, { minQuantity: 500, percent: 1 }];
    const coverWasteTiers = [{ minQuantity: 1, percent: 12 }, { minQuantity: 2000, percent: 4 }];
    const updated = await client.request('/api/settings', {
      method: 'PUT', cookie: admin.cookie, csrf: admin.csrfToken,
      body: { ...current.data.data, boardWasteTiers, coverWasteTiers },
    });
    expect(updated.status).toBe(200);
    expect(updated.data.data.boardWasteTiers).toEqual(boardWasteTiers);
    expect(updated.data.data.coverWasteTiers).toEqual(coverWasteTiers);

    const legacyPayload = { ...updated.data.data, boardTrimMm: 16 };
    delete (legacyPayload as Partial<typeof updated.data.data>).boardWasteTiers;
    const legacyUpdate = await client.request('/api/settings', {
      method: 'PUT', cookie: admin.cookie, csrf: admin.csrfToken, body: legacyPayload,
    });
    expect(legacyUpdate.status).toBe(200);
    expect(legacyUpdate.data.data.boardWasteTiers).toEqual(boardWasteTiers);
  });

  it('پکیج‌ها به‌ترتیب فعال می‌شوند و فقط حساب اصلی می‌تواند تغییرشان دهد', async () => {
    const admin = await client.setupAdmin();
    const current = await client.request('/api/settings', { cookie: admin.cookie });
    // پیش‌فرض: هر ۵ پکیج فعال
    expect(current.data.data.packageBaseEnabled).toBe(true);
    expect(current.data.data.packageCustomerEnabled).toBe(true);
    expect(current.data.data.packageInvoiceEnabled).toBe(true);
    expect(current.data.data.packageBusinessEnabled).toBe(true);
    expect(current.data.data.packageProfessionalEnabled).toBe(true);

    const put = (body: Record<string, unknown>) =>
      client.request('/api/settings', { method: 'PUT', cookie: admin.cookie, csrf: admin.csrfToken, body });

    // خاموش‌کردن مشتری، ترکیبی و حرفه‌ای را هم خاموش می‌کند؛ فاکتور مستقل می‌ماند.
    const withoutCustomer = await put({ ...current.data.data, packageCustomerEnabled: false });
    expect(withoutCustomer.status).toBe(200);
    expect(withoutCustomer.data.data.packageCustomerEnabled).toBe(false);
    expect(withoutCustomer.data.data.packageInvoiceEnabled).toBe(true);
    expect(withoutCustomer.data.data.packageBusinessEnabled).toBe(false);
    expect(withoutCustomer.data.data.packageProfessionalEnabled).toBe(false);

    // حرفه‌ای بدون ترکیبی فعال نمی‌شود.
    const professionalAlone = await put({
      ...withoutCustomer.data.data,
      packageBusinessEnabled: false,
      packageProfessionalEnabled: true,
    });
    expect(professionalAlone.data.data.packageProfessionalEnabled).toBe(false);

    // با فعال بودن ۱ تا ۳، ترکیبی و سپس حرفه‌ای فعال می‌شوند.
    const combined = await put({
      ...professionalAlone.data.data,
      packageCustomerEnabled: true,
      packageBusinessEnabled: true,
      packageProfessionalEnabled: true,
    });
    expect(combined.data.data.packageBusinessEnabled).toBe(true);
    expect(combined.data.data.packageProfessionalEnabled).toBe(true);

    // مدیر غیراصلی هرچقدر هم در فرم بفرستد، پکیج‌ها تغییر نمی‌کنند.
    const other = await client.createAdminWith(admin, 'secondadmin', ['manage_settings']);
    const otherView = await client.request('/api/settings', { cookie: other.cookie });
    const hijack = await client.request('/api/settings', {
      method: 'PUT',
      cookie: other.cookie,
      csrf: other.csrfToken,
      body: { ...otherView.data.data, packageCustomerEnabled: false, packageProfessionalEnabled: false },
    });
    expect(hijack.status).toBe(200);
    expect(hijack.data.data.packageCustomerEnabled).toBe(true);
    expect(hijack.data.data.packageProfessionalEnabled).toBe(true);
  });

  it('اطلاعات تماس صفحه اول عمومی است و فقط حساب اصلی تغییرش می‌دهد', async () => {
    const admin = await client.setupAdmin();

    // بدون ورود هم خوانده می‌شود و فقط همان پنج فیلد عمومی را برمی‌گرداند.
    const guest = await client.request('/api/public/site-info');
    expect(guest.status).toBe(200);
    expect(guest.data.data.footerText).toContain('۱۴۰۵ هیراد باکس');
    expect(guest.data.data.introText).toContain('۱۳۹۳');
    expect(guest.data.data.makerCreditText).toBe('ساخته شده توسط SARMAD');
    expect(guest.data.data.makerTelegramUrl).toContain('sarmad_fallahzadeh');
    expect(guest.data.data.makerWhatsappUrl).toContain('9167347075');
    expect(guest.data.data.address).toContain('ورامین');
    expect(guest.data.data.phone1).toBe('09337777987');
    expect(guest.data.data.whatsappUrl).toBe('');

    const current = await client.request('/api/settings', { cookie: admin.cookie });
    const updated = await client.request('/api/settings', {
      method: 'PUT',
      cookie: admin.cookie,
      csrf: admin.csrfToken,
      body: {
        ...current.data.data,
        contactFooterText: '© ۱۴۰۵ هیراد باکس — تمامی حقوق محفوظ است.',
        landingIntroText: 'متن معرفی تازه هیراد.',
        makerCreditText: 'ساخته شده توسط SARMAD — نسخه تازه',
        makerTelegramUrl: 'https://t.me/newmaker',
        contactAddress: 'آدرس تازه مجموعه',
        contactPhone1: '09000000000',
        contactWhatsappUrl: 'https://wa.me/989121234567',
        contactInstagramUrl: 'https://instagram.com/hiradbox',
        contactTelegramUrl: 'https://t.me/hiradbox',
        contactWebsiteUrl: 'https://hiradbox2.ir',
      },
    });
    expect(updated.status).toBe(200);
    expect(updated.data.data.contactWhatsappUrl).toBe('https://wa.me/989121234567');

    const afterUpdate = await client.request('/api/public/site-info');
    expect(afterUpdate.data.data.footerText).toContain('تمامی حقوق محفوظ است');
    expect(afterUpdate.data.data.introText).toBe('متن معرفی تازه هیراد.');
    expect(afterUpdate.data.data.makerCreditText).toBe('ساخته شده توسط SARMAD — نسخه تازه');
    expect(afterUpdate.data.data.makerTelegramUrl).toBe('https://t.me/newmaker');
    expect(afterUpdate.data.data.address).toBe('آدرس تازه مجموعه');
    expect(afterUpdate.data.data.phone1).toBe('09000000000');
    expect(afterUpdate.data.data.telegramUrl).toBe('https://t.me/hiradbox');

    // مدیر غیراصلی نمی‌تواند راه‌های ارتباطی را عوض کند.
    const other = await client.createAdminWith(admin, 'contactadmin', ['manage_settings']);
    const otherView = await client.request('/api/settings', { cookie: other.cookie });
    const hijack = await client.request('/api/settings', {
      method: 'PUT',
      cookie: other.cookie,
      csrf: other.csrfToken,
      body: {
        ...otherView.data.data,
        contactWhatsappUrl: 'https://wa.me/10000000000',
        contactFooterText: 'دستکاری',
        contactAddress: 'آدرس دستکاری',
        contactPhone1: '09999999999',
        landingIntroText: 'متن دستکاری',
        makerCreditText: 'دستکاری',
        makerTelegramUrl: 'https://t.me/hijack',
      },
    });
    expect(hijack.status).toBe(200);
    expect(hijack.data.data.contactWhatsappUrl).toBe('https://wa.me/989121234567');
    expect(hijack.data.data.contactFooterText).toContain('تمامی حقوق محفوظ است');
    expect(hijack.data.data.contactAddress).toBe('آدرس تازه مجموعه');
    expect(hijack.data.data.contactPhone1).toBe('09000000000');
    expect(hijack.data.data.landingIntroText).toBe('متن معرفی تازه هیراد.');
    expect(hijack.data.data.makerCreditText).toBe('ساخته شده توسط SARMAD — نسخه تازه');
    expect(hijack.data.data.makerTelegramUrl).toBe('https://t.me/newmaker');

    // مالک می‌تواند یک لینک را خالی کند تا دیگر نمایش داده نشود.
    const cleared = await client.request('/api/settings', {
      method: 'PUT',
      cookie: admin.cookie,
      csrf: admin.csrfToken,
      body: { ...updated.data.data, contactWhatsappUrl: '', makerTelegramUrl: '' },
    });
    expect(cleared.data.data.contactWhatsappUrl).toBe('');
    const afterClear = await client.request('/api/public/site-info');
    expect(afterClear.data.data.whatsappUrl).toBe('');
    expect(afterClear.data.data.makerTelegramUrl).toBe('');
  });

  it('مقادیر تماس تستی شخصی در دیتابیس با مشخصات کارفرما جایگزین می‌شوند', async () => {
    await client.setupAdmin();
    // داده‌هایی که هنگام تست با اطلاعات شخصی وارد شده بودند (بدون نیاز به SQL پاک می‌شوند).
    const personal = [
      ['contact_footer_text', 'ساخته شده توسط SARMAD'],
      ['contact_whatsapp_url', 'https://wa.me/+989167347075'],
      ['contact_instagram_url', 'https://instagram.com/sarmad.fallahzadeh?knvt=MWhtN2poMWNvbml6Zw=='],
      ['contact_telegram_url', 'https://t.me/sarmad_fallahzadeh'],
      ['contact_website_url', 'https://sarmadfallahzadeh.ir/'],
    ] as const;
    for (const [key, value] of personal) {
      await client.db
        .prepare('INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
        .bind(key, value, new Date().toISOString())
        .run();
    }
    const guest = await client.request('/api/public/site-info');
    expect(guest.status).toBe(200);
    expect(guest.data.data.footerText).toContain('۱۴۰۵ هیراد باکس');
    expect(guest.data.data.footerText).not.toContain('SARMAD');
    expect(guest.data.data.whatsappUrl).toBe('');
    expect(guest.data.data.instagramUrl).toBe('hiradbox');
    expect(guest.data.data.telegramUrl).toBe('t.me/hiradbox');
    expect(guest.data.data.websiteUrl).toBe('');
  });

  it('تنظیمات فقط با مدیر تغییر می‌کند و audit می‌شود', async () => {
    const admin = await client.setupAdmin();
    const current = await client.request('/api/settings', { cookie: admin.cookie });
    const updated = await client.request('/api/settings', {
      method: 'PUT',
      cookie: admin.cookie,
      csrf: admin.csrfToken,
      body: { ...current.data.data, boardTrimMm: 18 },
    });
    expect(updated.status).toBe(200);
    expect(updated.data.data.boardTrimMm).toBe(18);

    const audit = await client.request('/api/audit', { cookie: admin.cookie });
    const actions = audit.data.data.items.map((item: { action: string }) => item.action);
    expect(actions).toContain('settings.update');
    const entry = audit.data.data.items.find((item: { action: string }) => item.action === 'settings.update');
    expect(JSON.stringify(entry.details)).toContain('18');
  });

  it('پلکان خرابی و چاپ باید از تیراژ یک شروع شوند و آستانه تکراری نداشته باشند', async () => {
    const admin = await client.setupAdmin();
    const current = await client.request('/api/settings', { cookie: admin.cookie });
    expect(current.data.data.coverPaperGsm).toBe(130);
    expect(current.data.data.coverWasteTiers[0]).toEqual({ minQuantity: 1, percent: 15 });

    const invalid = await client.request('/api/settings', {
      method: 'PUT',
      cookie: admin.cookie,
      csrf: admin.csrfToken,
      body: {
        ...current.data.data,
        coverWasteTiers: [
          { minQuantity: 1, percent: 15 },
          { minQuantity: 2000, percent: 8 },
          { minQuantity: 2000, percent: 7 },
        ],
      },
    });
    expect(invalid.status).toBe(422);
    expect(invalid.data.error.fields.coverWasteTiers).toContain('تکراری');
  });

  it('سایزهای شیت روکش از مایگریشن می‌آیند و CRUD کامل دارند (قیمت اختیاری هر سایز)', async () => {
    const admin = await client.setupAdmin();
    const list = await client.request('/api/rates/cover-sizes', { cookie: admin.cookie });
    expect(list.status).toBe(200);
    const seeded = list.data.data as Array<{ widthMm: number; heightMm: number; pricePerSheetToman: number | null }>;
    expect(seeded.length).toBeGreaterThanOrEqual(6);
    expect(seeded.some((s) => s.widthMm === 350 && s.heightMm === 500)).toBe(true);
    expect(seeded.every((s) => s.pricePerSheetToman === null)).toBe(true);

    const created = await client.request('/api/rates/cover-sizes', {
      method: 'POST',
      cookie: admin.cookie,
      csrf: admin.csrfToken,
      body: { widthMm: 400, heightMm: 550, pricePerSheetToman: 25000 },
    });
    expect(created.status).toBe(201);
    expect(created.data.data.pricePerSheetToman).toBe(25000);
    const id = created.data.data.id as string;

    const updated = await client.request(`/api/rates/cover-sizes/${id}`, {
      method: 'PUT',
      cookie: admin.cookie,
      csrf: admin.csrfToken,
      body: { widthMm: 400, heightMm: 550, pricePerSheetToman: null, active: false },
    });
    expect(updated.status).toBe(200);
    expect(updated.data.data.pricePerSheetToman).toBeNull();
    expect(updated.data.data.active).toBe(false);

    const removed = await client.request(`/api/rates/cover-sizes/${id}`, {
      method: 'DELETE',
      cookie: admin.cookie,
      csrf: admin.csrfToken,
    });
    expect(removed.status).toBe(200);
    const after = await client.request('/api/rates/cover-sizes?includeInactive=1', { cookie: admin.cookie });
    expect((after.data.data as Array<{ id: string }>).some((s) => s.id === id)).toBe(false);
  });
});

describe('چرخه استعلام', () => {
  it('نرخ مستقل مقوای در را در پیش‌نویس ذخیره و در تحلیل استفاده می‌کند', async () => {
    const admin = await client.setupAdmin();
    const rates = await seedRates(client, admin.cookie, admin.csrfToken);
    const lidRate = await client.request('/api/rates/board', {
      method: 'POST', cookie: admin.cookie, csrf: admin.csrfToken,
      body: {
        title: 'مقوای در متفاوت', thicknessMm: 1.5, sheetWidthMm: 1200, sheetLengthMm: 1000,
        pricePerKgToman: 70000, sheetWeightKg: 4, effectiveFrom: new Date().toISOString(),
      },
    });
    expect(lidRate.status).toBe(201);
    const created = await client.request('/api/quotes', {
      method: 'POST', cookie: admin.cookie, csrf: admin.csrfToken,
      body: { ...referenceQuoteBody(rates.customerId, rates.boardRateId, rates.coverRateId), lidBoardRateId: lidRate.data.data.id },
    });
    expect(created.status).toBe(201);
    const detail = await client.request(`/api/quotes/${created.data.data.quote.id}/workshop-analysis`, { cookie: admin.cookie });
    expect(detail.data.data.quote.input.lidBoardRateId).toBe(lidRate.data.data.id);
    expect(detail.data.data.lidBoardRate.id).toBe(lidRate.data.data.id);
    expect(detail.data.data.result.pricing.boardCostToman).toBeGreaterThan(0);
  });
  it('ذخیره استعلام بدون سایز صریح شیت روکش رد می‌شود؛ پیش‌نمایش بدون آن کار می‌کند', async () => {
    const admin = await client.setupAdmin();
    const rates = await seedRates(client, admin.cookie, admin.csrfToken);
    const body = referenceQuoteBody(rates.customerId, rates.boardRateId, rates.coverRateId);
    const noSize = { ...body, pricingOverrides: {} };

    const preview = await client.request('/api/quotes/preview', {
      method: 'POST',
      cookie: admin.cookie,
      csrf: admin.csrfToken,
      body: noSize,
    });
    expect(preview.status).toBe(200);

    const created = await client.request('/api/quotes', {
      method: 'POST',
      cookie: admin.cookie,
      csrf: admin.csrfToken,
      body: noSize,
    });
    expect(created.status).toBe(422);
    expect(created.data.error.fields['pricingOverrides.cover.sheetWidthMm']).toBeTruthy();

    const ok = await client.request('/api/quotes', {
      method: 'POST',
      cookie: admin.cookie,
      csrf: admin.csrfToken,
      body,
    });
    expect(ok.status).toBe(201);
  });

  it('پیش‌نمایش، ایجاد، نهایی‌سازی و snapshot', async () => {
    const admin = await client.setupAdmin();
    const rates = await seedRates(client, admin.cookie, admin.csrfToken);
    const body = referenceQuoteBody(rates.customerId, rates.boardRateId, rates.coverRateId);

    const preview = await client.request('/api/quotes/preview', {
      method: 'POST',
      cookie: admin.cookie,
      csrf: admin.csrfToken,
      body,
    });
    expect(preview.status).toBe(200);
    expect(preview.data.data.totals.finalTotalToman).toBe(90958750);
    // حساب اصلی مجوز تحلیل کارگاه دارد، پس جزئیات هم می‌آید
    expect(preview.data.data.analysis.result.dimensions.board.baseWidthMm).toBe(315);
    expect(preview.data.data.analysis.result.dimensions.board.lidLengthMm).toBe(380);
    expect(preview.data.data.analysis.result.quantities.boardSheets).toBe(288);

    const created = await client.request('/api/quotes', {
      method: 'POST',
      cookie: admin.cookie,
      csrf: admin.csrfToken,
      body,
    });
    expect(created.status).toBe(201);
    const quoteId = created.data.data.quote.id as string;
    expect(created.data.data.quote.number).toMatch(/^HB-\d{4}-\d{4}$/);
    expect(created.data.data.quote.status).toBe('draft');

    const finalized = await client.request(`/api/quotes/${quoteId}/finalize`, {
      method: 'POST',
      cookie: admin.cookie,
      csrf: admin.csrfToken,
    });
    expect(finalized.status).toBe(200);
    expect(finalized.data.data.quote.status).toBe('final');
    // پاسخ نهایی‌سازی حداقلی است و داده داخلی ندارد
    expect(finalized.data.data.result).toBeUndefined();
    expect(finalized.data.data.boardRate).toBeUndefined();
    expect(JSON.stringify(finalized.data.data)).not.toContain('wastePercent');
    const snapshot = await client.request(`/api/quotes/${quoteId}/workshop-analysis`, {
      cookie: admin.cookie,
    });
    expect(snapshot.data.data.isSnapshot).toBe(true);

    // تغییر نرخ باعث تغییر سفارش نهایی نمی‌شود
    await client.request(`/api/rates/board/${rates.boardRateId}`, {
      method: 'PUT',
      cookie: admin.cookie,
      csrf: admin.csrfToken,
      body: {
        title: 'مقوا تست ۲ میلی‌متر',
        thicknessMm: 2,
        sheetWidthMm: 1200,
        sheetLengthMm: 880,
        pricePerKgToman: 90000,
        sheetWeightKg: 3.2,
        effectiveFrom: new Date().toISOString(),
        active: true,
      },
    });

    const afterRateChange = await client.request(`/api/quotes/${quoteId}/workshop-analysis`, {
      cookie: admin.cookie,
    });
    expect(afterRateChange.data.data.result.totals.finalTotalToman).toBe(90958750);
    expect(afterRateChange.data.data.boardRate.pricePerKgToman).toBe(50000);

    // تغییر تنظیمات فرمول هم اثری روی snapshot ندارد
    const settings = await client.request('/api/settings', { cookie: admin.cookie });
    await client.request('/api/settings', {
      method: 'PUT',
      cookie: admin.cookie,
      csrf: admin.csrfToken,
      body: { ...settings.data.data, boardTrimMm: 40, lidClearanceMm: 20 },
    });
    const afterSettings = await client.request(`/api/quotes/${quoteId}/workshop-analysis`, {
      cookie: admin.cookie,
    });
    expect(afterSettings.data.data.constants.boardTrimMm).toBe(15);
    expect(afterSettings.data.data.result.dimensions.board.baseWidthMm).toBe(315);
    expect(afterSettings.data.data.result.totals.finalTotalToman).toBe(90958750);
  });

  it('نرخ‌های کاغذ، خرابی، چاپ و UV را در snapshot نهایی ثابت نگه می‌دارد', async () => {
    const admin = await client.setupAdmin();
    const rates = await seedRates(client, admin.cookie, admin.csrfToken);
    const currentSettings = await client.request('/api/settings', { cookie: admin.cookie });
    const configuredSettings = await client.request('/api/settings', {
      method: 'PUT',
      cookie: admin.cookie,
      csrf: admin.csrfToken,
      body: {
        ...currentSettings.data.data,
        coverPaperGsm: 130,
        coverPaperPricePerGramToman: 550,
        cellophanePricePerCm2Toman: 4,
        coverWasteTiers: [
          { minQuantity: 1, percent: 15 },
          { minQuantity: 2000, percent: 8 },
          { minQuantity: 3000, percent: 7 },
          { minQuantity: 4000, percent: 6 },
        ],
        fourColorZincPricePerPlateToman: 1_700_000,
        fourColorPrintTiers: [
          { minQuantity: 1, ratePerBoxToman: 100 },
          { minQuantity: 1000, ratePerBoxToman: 50 },
        ],
        uvPricePerBoxToman: 4_500,
        uvMinimumQuantity: 1_000,
        uvStencilCostToman: 1_000_000,
      },
    });
    expect(configuredSettings.status).toBe(200);

    const body = {
      ...referenceQuoteBody(rates.customerId, rates.boardRateId, rates.coverRateId),
      fourColorPrintEnabled: true,
      uvEnabled: true,
      uvAreaWidthCm: 10,
      uvAreaHeightCm: 20,
      uvFilmCostToman: 350_000,
    };
    const preview = await client.request('/api/quotes/preview', {
      method: 'POST',
      cookie: admin.cookie,
      csrf: admin.csrfToken,
      body,
    });
    expect(preview.status).toBe(200);
    const previewResult = preview.data.data.analysis.result;
    expect(previewResult.quantities.wastePercent).toBe(15);
    expect(previewResult.pricing.coverPaperCostToman).toBe(25_025_000);
    expect(previewResult.pricing.cellophaneCostToman).toBe(14_000_000);
    expect(previewResult.pricing.coverWasteCostToman).toBe(5_853_750);
    expect(previewResult.pricing.fourColorPrintCostToman).toBe(50_000);
    expect(previewResult.pricing.fourColorZincCostToman).toBe(6_800_000);
    expect(previewResult.pricing.uvProductionCostToman).toBe(4_500_000);
    expect(previewResult.pricing.uvStencilCostToman).toBe(1_000_000);
    expect(previewResult.pricing.uvFilmCostToman).toBe(350_000);
    expect(previewResult.totals.finalTotalToman).toBe(103_658_750);

    const created = await client.request('/api/quotes', {
      method: 'POST',
      cookie: admin.cookie,
      csrf: admin.csrfToken,
      body,
    });
    expect(created.status).toBe(201);
    const quoteId = created.data.data.quote.id as string;
    const finalized = await client.request(`/api/quotes/${quoteId}/finalize`, {
      method: 'POST',
      cookie: admin.cookie,
      csrf: admin.csrfToken,
    });
    expect(finalized.status).toBe(200);

    const liveSettings = configuredSettings.data.data;
    const changedSettings = await client.request('/api/settings', {
      method: 'PUT',
      cookie: admin.cookie,
      csrf: admin.csrfToken,
      body: {
        ...liveSettings,
        coverPaperGsm: 200,
        coverPaperPricePerGramToman: 900,
        cellophanePricePerCm2Toman: 9,
        coverWasteTiers: [{ minQuantity: 1, percent: 2 }],
        fourColorZincPricePerPlateToman: 99_000,
        fourColorPrintTiers: [{ minQuantity: 1, ratePerBoxToman: 999 }],
        uvPricePerBoxToman: 7_000,
        uvStencilCostToman: 500_000,
      },
    });
    expect(changedSettings.status).toBe(200);

    const snapshot = await client.request(`/api/quotes/${quoteId}/workshop-analysis`, {
      cookie: admin.cookie,
    });
    expect(snapshot.data.data.isSnapshot).toBe(true);
    expect(snapshot.data.data.settings.coverPaperPricePerGramToman).toBe(550);
    expect(snapshot.data.data.settings.fourColorPrintTiers[1].ratePerBoxToman).toBe(50);
    expect(snapshot.data.data.quote.input.fourColorPrintEnabled).toBe(true);
    expect(snapshot.data.data.quote.input.uvEnabled).toBe(true);
    expect(snapshot.data.data.quote.input.uvFilmCostToman).toBe(350_000);
    expect(snapshot.data.data.result.totals.finalTotalToman).toBe(103_658_750);
  });

  it('مقادیر قیمت‌گذاریِ همین استعلام (pricingOverrides) در preview، ذخیره و snapshot اعمال می‌شوند', async () => {
    const admin = await client.setupAdmin();
    const rates = await seedRates(client, admin.cookie, admin.csrfToken);
    const body = {
      ...referenceQuoteBody(rates.customerId, rates.boardRateId, rates.coverRateId),
      fourColorPrintEnabled: true,
      pricingOverrides: {
        boardTrimMm: 115,
        coverWastePercent: 10,
        boardWastePercent: 5,
        fourColorPrintRatePerBoxToman: 4500,
        fourColorZincPricePerPlateToman: 1_000_000,
        baseBoard: { sheetLengthMm: 1760 },
        cover: { sheetWidthMm: 500, sheetLengthMm: 700 },
      },
    };
    const preview = await client.request('/api/quotes/preview', {
      method: 'POST',
      cookie: admin.cookie,
      csrf: admin.csrfToken,
      body,
    });
    expect(preview.status).toBe(200);
    const previewResult = preview.data.data.analysis.result;
    // BOARD_TRIM=115: عرض مقوای کفی 200+2*50+115
    expect(previewResult.dimensions.board.baseWidthMm).toBe(415);
    expect(previewResult.quantities.wastePercent).toBe(10);
    expect(previewResult.quantities.boardWastePercent).toBe(5);
    expect(previewResult.pricing.fourColorPrintCostToman).toBe(4_500_000);
    expect(previewResult.pricing.fourColorZincCostToman).toBe(4_000_000);
    expect(preview.data.data.analysis.constants.boardTrimMm).toBe(115);

    const invalid = await client.request('/api/quotes/preview', {
      method: 'POST',
      cookie: admin.cookie,
      csrf: admin.csrfToken,
      body: { ...body, pricingOverrides: { boardTrimMm: 999 } },
    });
    expect(invalid.status).toBe(422);
    expect(invalid.data.error.fields['pricingOverrides.boardTrimMm']).toBeTruthy();

    const created = await client.request('/api/quotes', {
      method: 'POST',
      cookie: admin.cookie,
      csrf: admin.csrfToken,
      body,
    });
    expect(created.status).toBe(201);
    const quoteId = created.data.data.quote.id as string;
    const finalized = await client.request(`/api/quotes/${quoteId}/finalize`, {
      method: 'POST',
      cookie: admin.cookie,
      csrf: admin.csrfToken,
    });
    expect(finalized.status).toBe(200);

    const snapshot = await client.request(`/api/quotes/${quoteId}/workshop-analysis`, {
      cookie: admin.cookie,
    });
    expect(snapshot.data.data.isSnapshot).toBe(true);
    expect(snapshot.data.data.constants.boardTrimMm).toBe(115);
    expect(snapshot.data.data.quote.input.pricingOverrides.boardTrimMm).toBe(115);
    expect(snapshot.data.data.quote.input.pricingOverrides.baseBoard.sheetLengthMm).toBe(1760);
    expect(snapshot.data.data.settings.fourColorPrintTiers[0].ratePerBoxToman).toBe(4500);
    expect(snapshot.data.data.result.totals.finalTotalToman).toBe(previewResult.totals.finalTotalToman);
  });

  it('UV بدون مبلغ فیلم (فیلم صفر) هم معتبر است — هزینه فقط نرخ هر جعبه + شابلون', async () => {
    const admin = await client.setupAdmin();
    const rates = await seedRates(client, admin.cookie, admin.csrfToken);
    const body = {
      ...referenceQuoteBody(rates.customerId, rates.boardRateId, rates.coverRateId),
      uvEnabled: true,
      uvAreaWidthCm: 10,
      uvAreaHeightCm: 10,
      uvFilmCostToman: 0,
      pricingOverrides: { uvPricePerBoxToman: 4000, uvStencilCostToman: 1_000_000 },
    };
    const preview = await client.request('/api/quotes/preview', {
      method: 'POST',
      cookie: admin.cookie,
      csrf: admin.csrfToken,
      body,
    });
    expect(preview.status).toBe(200);
    const result = preview.data.data.analysis.result;
    expect(result.pricing.uvProductionCostToman).toBe(4_000_000);
    expect(result.pricing.uvStencilCostToman).toBe(1_000_000);
    expect(result.pricing.uvFilmCostToman).toBe(0);
  });

  it('هزینه قالبِ ثبت‌شده روی نرخ مقوای کفی در پیش‌نمایش خودکار می‌آید و override بر آن غلبه می‌کند', async () => {
    const admin = await client.setupAdmin();
    const rates = await seedRates(client, admin.cookie, admin.csrfToken);
    const created = await client.request('/api/rates/board', {
      method: 'POST',
      cookie: admin.cookie,
      csrf: admin.csrfToken,
      body: {
        title: 'مقوا با قالب نمونه',
        thicknessMm: 2,
        sheetWidthMm: 1200,
        sheetLengthMm: 880,
        pricePerKgToman: 140000,
        sheetWeightKg: 1.4,
        moldCostToman: 10_771_200,
        effectiveFrom: new Date().toISOString(),
      },
    });
    expect(created.status).toBe(201);
    expect(created.data.data.moldCostToman).toBe(10_771_200);
    const boardRateId = created.data.data.id as string;
    const baseBody = referenceQuoteBody(rates.customerId, boardRateId, rates.coverRateId);
    const preview = await client.request('/api/quotes/preview', {
      method: 'POST',
      cookie: admin.cookie,
      csrf: admin.csrfToken,
      body: baseBody,
    });
    expect(preview.status).toBe(200);
    expect(preview.data.data.analysis.result.pricing.moldCostToman).toBe(10_771_200);
    const overridden = await client.request('/api/quotes/preview', {
      method: 'POST',
      cookie: admin.cookie,
      csrf: admin.csrfToken,
      body: { ...baseBody, pricingOverrides: { moldCostToman: 5_000_000 } },
    });
    expect(overridden.status).toBe(200);
    expect(overridden.data.data.analysis.result.pricing.moldCostToman).toBe(5_000_000);
  });

  it('سفارش نهایی قابل ویرایش مستقیم نیست', async () => {
    const admin = await client.setupAdmin();
    const rates = await seedRates(client, admin.cookie, admin.csrfToken);
    const body = referenceQuoteBody(rates.customerId, rates.boardRateId, rates.coverRateId);
    const created = await client.request('/api/quotes', {
      method: 'POST',
      cookie: admin.cookie,
      csrf: admin.csrfToken,
      body,
    });
    const quoteId = created.data.data.quote.id as string;
    await client.request(`/api/quotes/${quoteId}/finalize`, {
      method: 'POST',
      cookie: admin.cookie,
      csrf: admin.csrfToken,
    });
    const edit = await client.request(`/api/quotes/${quoteId}`, {
      method: 'PUT',
      cookie: admin.cookie,
      csrf: admin.csrfToken,
      body: { ...body, quantity: 2000 },
    });
    expect(edit.status).toBe(409);
  });

  it('بدون تأیید هزینه‌های دستی نهایی‌سازی ممنوع است', async () => {
    const admin = await client.setupAdmin();
    const rates = await seedRates(client, admin.cookie, admin.csrfToken);
    const body = { ...referenceQuoteBody(rates.customerId, rates.boardRateId, rates.coverRateId), manualCostsConfirmed: false };
    const created = await client.request('/api/quotes', {
      method: 'POST',
      cookie: admin.cookie,
      csrf: admin.csrfToken,
      body,
    });
    expect(created.status).toBe(201);
    const quoteId = created.data.data.quote.id as string;
    const finalize = await client.request(`/api/quotes/${quoteId}/finalize`, {
      method: 'POST',
      cookie: admin.cookie,
      csrf: admin.csrfToken,
    });
    expect(finalize.status).toBe(422);
    expect(finalize.data.error.fields.manualCostsConfirmed).toBeTruthy();
  });

  it('کپی سفارش با نرخ‌های روز پیش‌نویس جدید می‌سازد', async () => {
    const admin = await client.setupAdmin();
    const rates = await seedRates(client, admin.cookie, admin.csrfToken);
    const body = referenceQuoteBody(rates.customerId, rates.boardRateId, rates.coverRateId);
    const created = await client.request('/api/quotes', {
      method: 'POST',
      cookie: admin.cookie,
      csrf: admin.csrfToken,
      body,
    });
    const quoteId = created.data.data.quote.id as string;
    await client.request(`/api/quotes/${quoteId}/finalize`, {
      method: 'POST',
      cookie: admin.cookie,
      csrf: admin.csrfToken,
    });

    // نرخ جدید روز
    const version = await client.request(`/api/rates/board/${rates.boardRateId}/version`, {
      method: 'POST',
      cookie: admin.cookie,
      csrf: admin.csrfToken,
      body: { pricePerKgToman: 58000, effectiveFrom: new Date().toISOString() },
    });
    const newRateId = version.data.data.id as string;

    const duplicate = await client.request(`/api/quotes/${quoteId}/duplicate`, {
      method: 'POST',
      cookie: admin.cookie,
      csrf: admin.csrfToken,
    });
    expect(duplicate.status).toBe(201);
    expect(duplicate.data.data.quote.status).toBe('draft');
    // پاسخ کپی حداقلی است و داده داخلی ندارد
    expect(duplicate.data.data.quote.input).toBeUndefined();
    expect(duplicate.data.data.boardRate).toBeUndefined();

    const newId = duplicate.data.data.quote.id as string;
    const detail = await client.request(`/api/quotes/${newId}/workshop-analysis`, { cookie: admin.cookie });
    expect(detail.data.data.quote.revisionOfNumber).toBe(created.data.data.quote.number);
    expect(detail.data.data.quote.input.manualCostsConfirmed).toBe(false);
    expect(detail.data.data.boardRate.id).toBe(newRateId);
    expect(detail.data.data.result.totals.finalTotalToman).toBeGreaterThan(52000000);
  });

  it('جست‌وجو با شماره استعلام و نام مشتری کار می‌کند', async () => {
    const admin = await client.setupAdmin();
    const rates = await seedRates(client, admin.cookie, admin.csrfToken);
    const created = await client.request('/api/quotes', {
      method: 'POST',
      cookie: admin.cookie,
      csrf: admin.csrfToken,
      body: referenceQuoteBody(rates.customerId, rates.boardRateId, rates.coverRateId),
    });
    const number = created.data.data.quote.number as string;

    const byNumber = await client.request(`/api/quotes?q=${encodeURIComponent(number)}`, { cookie: admin.cookie });
    expect(byNumber.data.data.items).toHaveLength(1);
    const byCustomer = await client.request('/api/quotes?q=آزمون', { cookie: admin.cookie });
    expect(byCustomer.data.data.items).toHaveLength(1);
    const byPhone = await client.request('/api/quotes?q=0912000', { cookie: admin.cookie });
    expect(byPhone.data.data.items).toHaveLength(1);
  });

  it('لغو استعلام ثبت و audit می‌شود', async () => {
    const admin = await client.setupAdmin();
    const rates = await seedRates(client, admin.cookie, admin.csrfToken);
    const created = await client.request('/api/quotes', {
      method: 'POST',
      cookie: admin.cookie,
      csrf: admin.csrfToken,
      body: referenceQuoteBody(rates.customerId, rates.boardRateId, rates.coverRateId),
    });
    const quoteId = created.data.data.quote.id as string;
    const canceled = await client.request(`/api/quotes/${quoteId}/cancel`, {
      method: 'POST',
      cookie: admin.cookie,
      csrf: admin.csrfToken,
    });
    expect(canceled.data.data.quote.status).toBe('cancelled');
    const audit = await client.request('/api/audit', { cookie: admin.cookie });
    const actions = audit.data.data.items.map((item: { action: string }) => item.action);
    expect(actions).toContain('quote.cancel');
    expect(actions).toContain('quote.create_draft');
  });

  it('ورودی نامعتبر (تیراژ غیرصحیح یا ابعاد صفر) رد می‌شود', async () => {
    const admin = await client.setupAdmin();
    const rates = await seedRates(client, admin.cookie, admin.csrfToken);
    const body = referenceQuoteBody(rates.customerId, rates.boardRateId, rates.coverRateId);

    const zeroWidth = await client.request('/api/quotes/preview', {
      method: 'POST',
      cookie: admin.cookie,
      csrf: admin.csrfToken,
      body: { ...body, widthMm: 0 },
    });
    expect(zeroWidth.status).toBe(422);

    const badQuantity = await client.request('/api/quotes/preview', {
      method: 'POST',
      cookie: admin.cookie,
      csrf: admin.csrfToken,
      body: { ...body, quantity: 10.5 },
    });
    expect(badQuantity.status).toBe(422);
  });

  it('نرخ غیرفعال قابل استفاده نیست', async () => {
    const admin = await client.setupAdmin();
    const rates = await seedRates(client, admin.cookie, admin.csrfToken);
    await client.request(`/api/rates/board/${rates.boardRateId}`, {
      method: 'PUT',
      cookie: admin.cookie,
      csrf: admin.csrfToken,
      body: {
        title: 'مقوا غیرفعال',
        thicknessMm: 2,
        sheetWidthMm: 1200,
        sheetLengthMm: 880,
        pricePerKgToman: 50000,
        sheetWeightKg: 3.2,
        effectiveFrom: new Date().toISOString(),
        active: false,
      },
    });
    const preview = await client.request('/api/quotes/preview', {
      method: 'POST',
      cookie: admin.cookie,
      csrf: admin.csrfToken,
      body: referenceQuoteBody(rates.customerId, rates.boardRateId, rates.coverRateId),
    });
    expect(preview.status).toBe(422);
    expect(preview.data.error.fields.boardRateId).toBeTruthy();
  });

  it('داشبورد شمارش‌ها و هشدار نرخ‌ها را برمی‌گرداند', async () => {
    const admin = await client.setupAdmin();
    const empty = await client.request('/api/dashboard', { cookie: admin.cookie });
    expect(empty.data.data.warnings.length).toBe(2);
    expect(empty.data.data.todayQuotes).toBe(0);

    const rates = await seedRates(client, admin.cookie, admin.csrfToken);
    await client.request('/api/quotes', {
      method: 'POST',
      cookie: admin.cookie,
      csrf: admin.csrfToken,
      body: referenceQuoteBody(rates.customerId, rates.boardRateId, rates.coverRateId),
    });
    const filled = await client.request('/api/dashboard', { cookie: admin.cookie });
    expect(filled.data.data.warnings).toHaveLength(0);
    expect(filled.data.data.todayQuotes).toBe(1);
    expect(filled.data.data.monthQuotes).toBe(1);
    expect(filled.data.data.recentQuotes).toHaveLength(1);
  });
});
