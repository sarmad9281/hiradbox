import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createClient, referenceQuoteBody, seedRates, type TestClient } from './helpers/harness';
import {
  ALL_PERMISSIONS,
  DEFAULT_ADMIN_EXCLUDED,
  DEFAULT_ADMIN_PERMISSIONS,
  PERMISSIONS,
  STAFF_PERMISSIONS,
  effectivePermissions,
  hasPermission,
  normalizePermissions,
} from '../src/shared/permissions';

let client: TestClient;

beforeEach(() => {
  client = createClient();
});

afterEach(() => {
  client.close();
});

/** داده‌های پایه: حساب اصلی + نرخ + مشتری + یک استعلام پیش‌نویس */
async function seedQuote() {
  const primary = await client.setupAdmin();
  const rates = await seedRates(client, primary.cookie, primary.csrfToken);
  const created = await client.request('/api/quotes', {
    method: 'POST',
    cookie: primary.cookie,
    csrf: primary.csrfToken,
    body: referenceQuoteBody(rates.customerId, rates.boardRateId, rates.coverRateId),
  });
  expect(created.status).toBe(201);
  return { primary, rates, quoteId: created.data.data.quote.id as string };
}

describe('فهرست ۱۵ مجوز', () => {
  it('دقیقاً همان ۱۵ کلید خواسته‌شده را دارد', () => {
    expect(ALL_PERMISSIONS).toEqual([
      'manage_users',
      'view_customers',
      'manage_customers',
      'view_rates',
      'manage_rates',
      'view_quotes',
      'create_quotes',
      'edit_drafts',
      'finalize_quotes',
      'cancel_quotes',
      'delete_quotes',
      'print_customer_quote',
      'view_workshop_analysis',
      'view_audit',
      'manage_settings',
    ]);
    expect(PERMISSIONS).toHaveLength(15);
  });

  it('«کنترل دسترسی» مجوز قابل واگذاری نیست', () => {
    expect(ALL_PERMISSIONS as string[]).not.toContain('access.manage');
    expect(ALL_PERMISSIONS as string[]).not.toContain('manage_access');
  });

  it('مشاهده و مدیریت در هر حوزه جدا هستند', () => {
    const pairs: [string, string][] = [
      ['view_customers', 'manage_customers'],
      ['view_rates', 'manage_rates'],
      ['view_quotes', 'manage_users'],
    ];
    for (const [view, manage] of pairs) {
      expect(ALL_PERMISSIONS as string[]).toContain(view);
      expect(ALL_PERMISSIONS as string[]).toContain(manage);
    }
  });

  it('مقادیر ناشناخته حذف می‌شوند و ترتیب رسمی حفظ می‌شود', () => {
    expect(normalizePermissions(['destroy.all', 'manage_rates', 'view_rates', 'x'])).toEqual([
      'view_rates',
      'manage_rates',
    ]);
  });

  it('حساب اصلی همه مجوزها را دارد و کارمند فقط هفت مجوز ثابت', () => {
    expect(effectivePermissions({ role: 'staff' })).toEqual(STAFF_PERMISSIONS);
    expect(effectivePermissions({ role: 'admin', isPrimary: true, permissions: [] })).toEqual(ALL_PERMISSIONS);

    // کارمند دقیقاً هفت مجوز دارد
    expect(STAFF_PERMISSIONS).toEqual([
      'view_customers',
      'manage_customers',
      'view_rates',
      'view_quotes',
      'create_quotes',
      'edit_drafts',
      'print_customer_quote',
    ]);
    expect(hasPermission({ role: 'staff' }, 'manage_settings')).toBe(false);
    expect(hasPermission({ role: 'staff' }, 'view_workshop_analysis')).toBe(false);
    expect(hasPermission({ role: 'staff' }, 'finalize_quotes')).toBe(false);
    expect(hasPermission({ role: 'staff' }, 'cancel_quotes')).toBe(false);
    expect(hasPermission({ role: 'staff' }, 'manage_users')).toBe(false);
  });
});

describe('۱ و ۲ — مدیر دارای manage_users چه کسانی را می‌بیند', () => {
  it('حساب اصلی در فهرست کاربران مدیر دیده نمی‌شود', async () => {
    const { primary } = await seedQuote();
    const manager = await client.createAdminWith(primary, 'onlystaff', ['manage_users']);

    const list = await client.request('/api/users', { cookie: manager.cookie });
    expect(list.status).toBe(200);
    const ids = list.data.data.map((item: { id: string }) => item.id);
    expect(ids).not.toContain(primary.userId);
    expect((list.data.meta as { scope: string }).scope).toBe('staff-only');
  });

  it('مدیر سایر مدیرها را نمی‌بیند (فقط staff)', async () => {
    const { primary } = await seedQuote();
    const manager = await client.createAdminWith(primary, 'onlystaff2', ['manage_users']);
    await client.createAdminWith(primary, 'othermanager', ALL_PERMISSIONS);

    const list = await client.request('/api/users', { cookie: manager.cookie });
    const roles = list.data.data.map((item: { role: string }) => item.role);
    expect(roles.every((role: string) => role === 'staff')).toBe(true);
  });

  it('مدیر اطلاعات حساب اصلی و مجوزها را در پاسخ نمی‌بیند', async () => {
    const { primary } = await seedQuote();
    await client.request('/api/users', {
      method: 'POST',
      cookie: primary.cookie,
      csrf: primary.csrfToken,
      body: { fullName: 'کارمند الف', username: 'staffzz', password: 'Staff1234', role: 'staff' },
    });
    const manager = await client.createAdminWith(primary, 'onlystaff3', ['manage_users']);

    const list = await client.request('/api/users', { cookie: manager.cookie });
    const text = JSON.stringify(list.data);
    expect(text).not.toContain('"isPrimary":true');
    expect(text).not.toContain('"permissions"');
    expect(list.data.data).toHaveLength(1);
  });

  it('کاربر فاقد manage_users خطای 403 می‌گیرد', async () => {
    const { primary } = await seedQuote();
    const manager = await client.createAdminWith(primary, 'nousers', ['view_quotes']);
    const list = await client.request('/api/users', { cookie: manager.cookie });
    expect(list.status).toBe(403);
  });
});

describe('۳ تا ۶ — محدودیت ساخت و ویرایش کاربران', () => {
  it('۳) مدیر نمی‌تواند کاربر با role=admin بسازد', async () => {
    const { primary } = await seedQuote();
    const manager = await client.createAdminWith(primary, 'm3user', ['manage_users']);

    const created = await client.request('/api/users', {
      method: 'POST',
      cookie: manager.cookie,
      csrf: manager.csrfToken,
      body: { fullName: 'مدیر جعلی', username: 'fakeadmin', password: 'Admin1234', role: 'admin' },
    });
    expect(created.status).toBe(403);
    const row = await client.db.prepare("SELECT id FROM users WHERE username = 'fakeadmin'").first();
    expect(row).toBeNull();
  });

  it('۳) مدیر می‌تواند staff بسازد', async () => {
    const { primary } = await seedQuote();
    const manager = await client.createAdminWith(primary, 'm3buser', ['manage_users']);

    const created = await client.request('/api/users', {
      method: 'POST',
      cookie: manager.cookie,
      csrf: manager.csrfToken,
      body: { fullName: 'کارمند جدید', username: 'newstaff', password: 'Staff1234', role: 'staff' },
    });
    expect(created.status).toBe(201);
    expect(created.data.data.role).toBe('staff');
  });

  it('۴) مدیر نمی‌تواند staff را به admin تبدیل کند', async () => {
    const { primary } = await seedQuote();
    const staff = await client.request('/api/users', {
      method: 'POST',
      cookie: primary.cookie,
      csrf: primary.csrfToken,
      body: { fullName: 'کارمند ب', username: 'staffup', password: 'Staff1234', role: 'staff' },
    });
    const manager = await client.createAdminWith(primary, 'm4user', ['manage_users']);

    const promoted = await client.request(`/api/users/${staff.data.data.id}`, {
      method: 'PATCH',
      cookie: manager.cookie,
      csrf: manager.csrfToken,
      body: { role: 'admin' },
    });
    expect(promoted.status).toBe(403);
    const row = await client.db
      .prepare('SELECT role FROM users WHERE id = ?')
      .bind(staff.data.data.id)
      .first<{ role: string }>();
    expect(row?.role).toBe('staff');
  });

  it('۴) حساب اصلی می‌تواند نقش را عوض کند', async () => {
    const { primary } = await seedQuote();
    const staff = await client.request('/api/users', {
      method: 'POST',
      cookie: primary.cookie,
      csrf: primary.csrfToken,
      body: { fullName: 'کارمند ج', username: 'staffpromo', password: 'Staff1234', role: 'staff' },
    });
    const promoted = await client.request(`/api/users/${staff.data.data.id}`, {
      method: 'PATCH',
      cookie: primary.cookie,
      csrf: primary.csrfToken,
      body: { role: 'admin' },
    });
    expect(promoted.status).toBe(200);
    expect(promoted.data.data.role).toBe('admin');
  });

  it('۵) مدیر با ID مستقیم به حساب اصلی دسترسی ندارد', async () => {
    const { primary } = await seedQuote();
    const manager = await client.createAdminWith(primary, 'm5user', ['manage_users']);

    const get = await client.request(`/api/users/${primary.userId}`, { cookie: manager.cookie });
    expect(get.status).toBe(404);

    const patch = await client.request(`/api/users/${primary.userId}`, {
      method: 'PATCH',
      cookie: manager.cookie,
      csrf: manager.csrfToken,
      body: { fullName: 'تغییر غیرمجاز' },
    });
    expect(patch.status).toBe(404);

    const reset = await client.request(`/api/users/${primary.userId}`, {
      method: 'PATCH',
      cookie: manager.cookie,
      csrf: manager.csrfToken,
      body: { password: 'Hacked1234' },
    });
    expect(reset.status).toBe(404);

    // رمز حساب اصلی تغییر نکرده است
    const stillWorks = await client.login('admin', 'Admin1234');
    expect(stillWorks.status).toBe(200);
  });

  it('۵) مدیر نمی‌تواند مدیر دیگر را ببیند یا ویرایش کند', async () => {
    const { primary } = await seedQuote();
    const manager = await client.createAdminWith(primary, 'm5buser', ['manage_users']);
    const other = await client.createAdminWith(primary, 'othermgr2', ALL_PERMISSIONS);

    const get = await client.request(`/api/users/${other.id}`, { cookie: manager.cookie });
    expect(get.status).toBe(404);
    const patch = await client.request(`/api/users/${other.id}`, {
      method: 'PATCH',
      cookie: manager.cookie,
      csrf: manager.csrfToken,
      body: { active: false },
    });
    expect(patch.status).toBe(404);
  });

  it('۶) مدیر نمی‌تواند رمز کارمند دیگر را تغییر دهد', async () => {
    const { primary } = await seedQuote();
    const staff = await client.request('/api/users', {
      method: 'POST',
      cookie: primary.cookie,
      csrf: primary.csrfToken,
      body: { fullName: 'کارمند د', username: 'staffpw', password: 'Staff1234', role: 'staff' },
    });
    const manager = await client.createAdminWith(primary, 'm6user', ['manage_users']);

    const reset = await client.request(`/api/users/${staff.data.data.id}`, {
      method: 'PATCH',
      cookie: manager.cookie,
      csrf: manager.csrfToken,
      body: { password: 'NewPass1234' },
    });
    expect(reset.status).toBe(403);
  });

  it('مدیر نمی‌تواند مجوزهای خودش را تغییر دهد', async () => {
    const { primary } = await seedQuote();
    const manager = await client.createAdminWith(primary, 'm7user', ['manage_users']);

    const self = await client.request(`/api/access/managers/${manager.id}/permissions`, {
      method: 'PUT',
      cookie: manager.cookie,
      csrf: manager.csrfToken,
      body: { permissions: ALL_PERMISSIONS },
    });
    expect(self.status).toBe(403);

    const viaUsers = await client.request(`/api/users/${manager.id}`, {
      method: 'PATCH',
      cookie: manager.cookie,
      csrf: manager.csrfToken,
      body: { role: 'admin' },
    });
    expect(viaUsers.status).toBe(404);
  });

  it('مدیر نمی‌تواند مدیر را غیرفعال کند', async () => {
    const { primary } = await seedQuote();
    const manager = await client.createAdminWith(primary, 'm8user', ['manage_users']);
    const other = await client.createAdminWith(primary, 'othermgr3', ALL_PERMISSIONS);

    const deactivate = await client.request(`/api/users/${other.id}`, {
      method: 'PATCH',
      cookie: manager.cookie,
      csrf: manager.csrfToken,
      body: { active: false },
    });
    expect(deactivate.status).toBe(404);
  });

  it('مدیر نمی‌تواند نشست مدیران را باطل کند', async () => {
    const { primary } = await seedQuote();
    const manager = await client.createAdminWith(primary, 'm9user', ['manage_users']);
    const other = await client.createAdminWith(primary, 'othermgr4', ALL_PERMISSIONS);

    const revoke = await client.request(`/api/users/${other.id}/revoke-sessions`, {
      method: 'POST',
      cookie: manager.cookie,
      csrf: manager.csrfToken,
    });
    expect(revoke.status).toBe(403);
    const revokePrimary = await client.request(`/api/users/${primary.userId}/revoke-sessions`, {
      method: 'POST',
      cookie: manager.cookie,
      csrf: manager.csrfToken,
    });
    expect(revokePrimary.status).toBe(403);
  });

  it('حساب اصلی می‌تواند نشست یک کاربر را باطل کند', async () => {
    const { primary } = await seedQuote();
    const manager = await client.createAdminWith(primary, 'm10user', ALL_PERMISSIONS);

    const revoke = await client.request(`/api/users/${manager.userId}/revoke-sessions`, {
      method: 'POST',
      cookie: primary.cookie,
      csrf: primary.csrfToken,
    });
    expect(revoke.status).toBe(200);
    const after = await client.request('/api/auth/me', { cookie: manager.cookie });
    expect(after.status).toBe(401);
  });
});

describe('۷ تا ۸ — مشتریان', () => {
  it('۷) فاقد view_customers به هیچ مسیر مشتریان دسترسی ندارد', async () => {
    const { primary, rates } = await seedQuote();
    const manager = await client.createAdminWith(primary, 'c1user', ['view_quotes']);

    for (const path of ['/api/customers', `/api/customers/${rates.customerId}`]) {
      const response = await client.request(path, { cookie: manager.cookie });
      expect(response.status).toBe(403);
    }
  });

  it('۷) دارای view_customers ولی فاقد manage_customers نمی‌تواند بسازد/ویرایش کند', async () => {
    const { primary, rates } = await seedQuote();
    const manager = await client.createAdminWith(primary, 'c2user', ['view_customers']);

    const read = await client.request('/api/customers', { cookie: manager.cookie });
    expect(read.status).toBe(200);

    const create = await client.request('/api/customers', {
      method: 'POST',
      cookie: manager.cookie,
      csrf: manager.csrfToken,
      body: { name: 'مشتری غیرمجاز' },
    });
    expect(create.status).toBe(403);

    const update = await client.request(`/api/customers/${rates.customerId}`, {
      method: 'PUT',
      cookie: manager.cookie,
      csrf: manager.csrfToken,
      body: { name: 'نام عوض شد' },
    });
    expect(update.status).toBe(403);
  });

  it('۷) دارای manage_customers می‌تواند بسازد', async () => {
    const { primary } = await seedQuote();
    const manager = await client.createAdminWith(primary, 'c3user', ['view_customers', 'manage_customers']);
    const create = await client.request('/api/customers', {
      method: 'POST',
      cookie: manager.cookie,
      csrf: manager.csrfToken,
      body: { name: 'مشتری مجاز' },
    });
    expect(create.status).toBe(201);
  });
});

describe('۸ تا ۹ — نرخ‌ها', () => {
  it('۸) فاقد view_rates نرخ‌ها را نمی‌بیند', async () => {
    const { primary } = await seedQuote();
    const manager = await client.createAdminWith(primary, 'r1user', ['view_quotes']);

    for (const path of ['/api/rates/board', '/api/rates/cover']) {
      const response = await client.request(path, { cookie: manager.cookie });
      expect(response.status).toBe(403);
    }
  });

  it('۹) دارای view_rates ولی فاقد manage_rates نمی‌تواند نرخ بسازد یا تغییر دهد', async () => {
    const { primary, rates } = await seedQuote();
    const manager = await client.createAdminWith(primary, 'r2user', ['view_rates']);

    const read = await client.request('/api/rates/board', { cookie: manager.cookie });
    expect(read.status).toBe(200);

    const createBody = {
      title: 'نرخ غیرمجاز',
      thicknessMm: 2,
      sheetWidthMm: 1200,
      sheetLengthMm: 880,
      pricePerKgToman: 90000,
      sheetWeightKg: 3.2,
      effectiveFrom: new Date().toISOString(),
    };
    const create = await client.request('/api/rates/board', {
      method: 'POST',
      cookie: manager.cookie,
      csrf: manager.csrfToken,
      body: createBody,
    });
    expect(create.status).toBe(403);

    const update = await client.request(`/api/rates/board/${rates.boardRateId}`, {
      method: 'PUT',
      cookie: manager.cookie,
      csrf: manager.csrfToken,
      body: { ...createBody, active: true },
    });
    expect(update.status).toBe(403);
  });

  it('۹) دارای manage_rates می‌تواند نرخ بسازد', async () => {
    const { primary } = await seedQuote();
    const manager = await client.createAdminWith(primary, 'r3user', ['view_rates', 'manage_rates']);
    const create = await client.request('/api/rates/cover', {
      method: 'POST',
      cookie: manager.cookie,
      csrf: manager.csrfToken,
      body: {
        title: 'گلاسه جدید',
        kind: 'glossy',
        sheetWidthMm: 500,
        sheetLengthMm: 700,
        pricePerSheetToman: 13000,
        effectiveFrom: new Date().toISOString(),
      },
    });
    expect(create.status).toBe(201);
  });

  it('سایزهای شیت روکش: مشاهده با view_rates و مدیریت فقط با manage_rates', async () => {
    const { primary } = await seedQuote();
    const viewer = await client.createAdminWith(primary, 'svuser', ['view_rates']);
    const list = await client.request('/api/rates/cover-sizes', { cookie: viewer.cookie });
    expect(list.status).toBe(200);

    const blocked = await client.request('/api/rates/cover-sizes', {
      method: 'POST',
      cookie: viewer.cookie,
      csrf: viewer.csrfToken,
      body: { widthMm: 350, heightMm: 500 },
    });
    expect(blocked.status).toBe(403);
  });
});

describe('۱۰ تا ۱۶ — استعلام‌ها و تفکیک اطلاعات', () => {
  it('۱۰) فاقد view_quotes فهرست و جزئیات را نمی‌بیند', async () => {
    const { primary, quoteId } = await seedQuote();
    const manager = await client.createAdminWith(primary, 'q1user', ['view_customers']);

    const list = await client.request('/api/quotes', { cookie: manager.cookie });
    expect(list.status).toBe(403);
    const detail = await client.request(`/api/quotes/${quoteId}`, { cookie: manager.cookie });
    expect(detail.status).toBe(403);
  });

  it('۱۱) فاقد create_quotes نمی‌تواند پیش‌نمایش بگیرد یا استعلام بسازد', async () => {
    const { primary, rates } = await seedQuote();
    const manager = await client.createAdminWith(primary, 'q2user', ['view_quotes', 'view_rates', 'view_customers']);
    const body = referenceQuoteBody(rates.customerId, rates.boardRateId, rates.coverRateId);

    const preview = await client.request('/api/quotes/preview', {
      method: 'POST',
      cookie: manager.cookie,
      csrf: manager.csrfToken,
      body,
    });
    expect(preview.status).toBe(403);

    const create = await client.request('/api/quotes', {
      method: 'POST',
      cookie: manager.cookie,
      csrf: manager.csrfToken,
      body,
    });
    expect(create.status).toBe(403);
  });

  it('۱۲) فاقد edit_drafts نمی‌تواند پیش‌نویس را ویرایش کند', async () => {
    const { primary, rates, quoteId } = await seedQuote();
    const manager = await client.createAdminWith(primary, 'q3user', ['view_quotes', 'create_quotes']);

    const update = await client.request(`/api/quotes/${quoteId}`, {
      method: 'PUT',
      cookie: manager.cookie,
      csrf: manager.csrfToken,
      body: referenceQuoteBody(rates.customerId, rates.boardRateId, rates.coverRateId),
    });
    expect(update.status).toBe(403);
  });

  it('۱۳) فاقد finalize_quotes نمی‌تواند نهایی کند', async () => {
    const { primary, quoteId } = await seedQuote();
    const manager = await client.createAdminWith(primary, 'q4user', ['view_quotes', 'edit_drafts']);

    const finalize = await client.request(`/api/quotes/${quoteId}/finalize`, {
      method: 'POST',
      cookie: manager.cookie,
      csrf: manager.csrfToken,
    });
    expect(finalize.status).toBe(403);
    const detail = await client.request(`/api/quotes/${quoteId}`, { cookie: primary.cookie });
    expect(detail.data.data.quote.status).toBe('draft');
  });

  it('۱۴) فاقد cancel_quotes نمی‌تواند لغو کند', async () => {
    const { primary, quoteId } = await seedQuote();
    const manager = await client.createAdminWith(primary, 'q5user', ['view_quotes']);

    const cancel = await client.request(`/api/quotes/${quoteId}/cancel`, {
      method: 'POST',
      cookie: manager.cookie,
      csrf: manager.csrfToken,
    });
    expect(cancel.status).toBe(403);
  });

  it('حذف کامل استعلام: بدون مجوز ۴۰۳، با مجوز حذف می‌شود و دیگر یافت نمی‌شود', async () => {
    const { primary, quoteId } = await seedQuote();
    const manager = await client.createAdminWith(primary, 'qdeluser', ['view_quotes', 'cancel_quotes']);

    const blocked = await client.request(`/api/quotes/${quoteId}`, {
      method: 'DELETE',
      cookie: manager.cookie,
      csrf: manager.csrfToken,
    });
    expect(blocked.status).toBe(403);

    const removed = await client.request(`/api/quotes/${quoteId}`, {
      method: 'DELETE',
      cookie: primary.cookie,
      csrf: primary.csrfToken,
    });
    expect(removed.status).toBe(200);
    expect(removed.data.data.deleted).toBe(true);

    const gone = await client.request(`/api/quotes/${quoteId}`, { cookie: primary.cookie });
    expect(gone.status).toBe(404);
  });

  it('۱۵) فاقد print_customer_quote به چاپ مشتری دسترسی ندارد', async () => {
    const { primary, quoteId } = await seedQuote();
    const manager = await client.createAdminWith(primary, 'q6user', ['view_quotes']);

    const print = await client.request(`/api/quotes/${quoteId}/customer-print`, { cookie: manager.cookie });
    expect(print.status).toBe(403);
  });

  it('۱۶) فاقد view_workshop_analysis اطلاعات داخلی را نمی‌گیرد', async () => {
    const { primary, quoteId } = await seedQuote();
    const manager = await client.createAdminWith(primary, 'q7user', ['view_quotes', 'print_customer_quote']);

    const analysis = await client.request(`/api/quotes/${quoteId}/workshop-analysis`, {
      cookie: manager.cookie,
    });
    expect(analysis.status).toBe(403);

    const print = await client.request(`/api/quotes/${quoteId}/customer-print`, { cookie: manager.cookie });
    expect(print.status).toBe(200);
  });

  it('۱۷) پاسخ عمومی استعلام هیچ نرخ، فرمول، ریز هزینه یا نقشه‌ای ندارد', async () => {
    const { primary, quoteId } = await seedQuote();
    const manager = await client.createAdminWith(primary, 'q8user', ['view_quotes']);

    const detail = await client.request(`/api/quotes/${quoteId}`, { cookie: manager.cookie });
    expect(detail.status).toBe(200);

    const body = JSON.stringify(detail.data);
    const forbiddenKeys = [
      'boardRate',
      'coverRate',
      'result',
      'constants',
      'settings',
      'pricing',
      'chosenBoardPlan',
      'layout',
      'boardSheets',
      'coverSheets',
      'internalNote',
      'servicesCostToman',
      'profitPercent',
      'taxPercent',
      'boardTrimMm',
      'turnInMm',
    ];
    for (const key of forbiddenKeys) {
      expect(body).not.toContain(key);
    }
    // فقط اطلاعات مجاز
    expect(detail.data.data.quote.number).toMatch(/^HB-/);
    expect(detail.data.data.quote.box.widthMm).toBe(200);
    expect(detail.data.data.customer.name).toBeTruthy();
    expect(detail.data.data).not.toHaveProperty('result');
  });

  it('۱۷) پیش‌فاکتور مشتری هم فقط سربرگ و مبلغ نهایی دارد', async () => {
    const { primary, quoteId } = await seedQuote();
    await client.request(`/api/quotes/${quoteId}/finalize`, {
      method: 'POST',
      cookie: primary.cookie,
      csrf: primary.csrfToken,
    });

    const print = await client.request(`/api/quotes/${quoteId}/customer-print`, { cookie: primary.cookie });
    expect(print.status).toBe(200);
    const body = JSON.stringify(print.data);
    for (const key of ['boardRate', 'coverRate', 'result', 'constants', 'chosenBoardPlan', 'internalNote']) {
      expect(body).not.toContain(key);
    }
    expect(print.data.data.totals.finalTotalToman).toBeGreaterThan(0);
    expect(print.data.data.company.name).toBeTruthy();
  });

  it('۱۸) جزئیات پیش‌فاکتور مشتری طبق تنظیمات مدیر کنترل می‌شود و مبلغ نهایی ثابت می‌ماند', async () => {
    const { primary, quoteId } = await seedQuote();
    await client.request(`/api/quotes/${quoteId}/finalize`, {
      method: 'POST',
      cookie: primary.cookie,
      csrf: primary.csrfToken,
    });

    const before = await client.request(`/api/quotes/${quoteId}/customer-print`, { cookie: primary.cookie });
    expect(before.status).toBe(200);
    expect(before.data.data.invoice.detailEnabled).toBe(false);
    expect(before.data.data.invoice.lines).toEqual([]);
    const finalTotal = before.data.data.totals.finalTotalToman as number;
    expect(finalTotal).toBeGreaterThan(0);

    const currentRes = await client.request('/api/settings', { cookie: primary.cookie });
    expect(currentRes.status).toBe(200);
    const current = currentRes.data.data as Record<string, unknown>;

    const enabled = await client.request('/api/settings', {
      method: 'PUT',
      cookie: primary.cookie,
      csrf: primary.csrfToken,
      body: { ...current, invoiceDetailEnabled: true, invoiceShowBoard: false },
    });
    expect(enabled.status).toBe(200);

    const detailed = await client.request(`/api/quotes/${quoteId}/customer-print`, { cookie: primary.cookie });
    expect(detailed.status).toBe(200);
    expect(detailed.data.data.invoice.detailEnabled).toBe(true);
    const keys = (detailed.data.data.invoice.lines as Array<{ key: string }>).map((l) => l.key);
    expect(keys.length).toBeGreaterThan(0);
    expect(keys).not.toContain('board');
    expect(detailed.data.data.totals.finalTotalToman).toBe(finalTotal);

    const disabled = await client.request('/api/settings', {
      method: 'PUT',
      cookie: primary.cookie,
      csrf: primary.csrfToken,
      body: { ...current, invoiceDetailEnabled: false },
    });
    expect(disabled.status).toBe(200);
    const summary = await client.request(`/api/quotes/${quoteId}/customer-print`, { cookie: primary.cookie });
    expect(summary.data.data.invoice.lines).toEqual([]);
    expect(summary.data.data.totals.finalTotalToman).toBe(finalTotal);
  });

  it('تحلیل کارگاه فقط با مجوز اختصاصی داده کامل می‌دهد', async () => {
    const { primary, quoteId } = await seedQuote();
    const analyst = await client.createAdminWith(primary, 'q9user', ['view_quotes', 'view_workshop_analysis']);
    const analysis = await client.request(`/api/quotes/${quoteId}/workshop-analysis`, { cookie: analyst.cookie });
    expect(analysis.status).toBe(200);
    expect(analysis.data.data.result.chosenBoardPlan.setsPerSheet).toBe(4);
    expect(analysis.data.data.boardRate.pricePerKgToman).toBe(50000);
  });
});

describe('۲۰ — پاسخ عملیات استعلام داده داخلی نشت نمی‌دهد', () => {
  /** کلیدهایی که در پاسخ هر عملیات استعلام ممنوع‌اند */
  const FORBIDDEN = [
    'boardRate',
    'coverRate',
    'pricePerKgToman',
    'pricePerSheetToman',
    'sheetWeightKg',
    'constants',
    'boardTrimMm',
    'lidClearanceMm',
    'coverTurnInMm',
    'dimensions',
    'quantities',
    'boardSheets',
    'coverSheets',
    'coverPlan',
    'chosenBoardPlan',
    'layouts',
    'layout',
    'wastePercent',
    'pricing',
    'baseCostToman',
    'profitToman',
    'taxToman',
    'internalNote',
    'snapshot',
    'isSnapshot',
    'analysis',
    'result',
    'input',
    'settings',
  ];

  function expectNoInternalData(payload: unknown) {
    const text = JSON.stringify(payload);
    for (const key of FORBIDDEN) expect(text).not.toContain(`"${key}"`);
    const data = (payload as { data: Record<string, unknown> }).data;
    expect(data).toBeTruthy();
    // فقط همین پنج/شش کلید مجاز است
    const allowed = new Set(['id', 'number', 'status', 'finalTotalToman', 'updatedAt', 'revisionOf']);
    for (const key of Object.keys((data as { quote: Record<string, unknown> }).quote)) {
      expect(allowed.has(key)).toBe(true);
    }
  }

  it('اپراتور بدون view_workshop_analysis از هیچ مسیر mutation داده داخلی نمی‌گیرد', async () => {
    const { primary, rates, quoteId } = await seedQuote();
    // مجوزهای عملیاتی کامل، بدون تحلیل کارگاه و بدون نرخ‌ها
    const operator = await client.createAdminWith(primary, 'opflow1', [
      'view_quotes',
      'create_quotes',
      'edit_drafts',
      'finalize_quotes',
      'cancel_quotes',
    ]);
    const body = referenceQuoteBody(rates.customerId, rates.boardRateId, rates.coverRateId);
    const auth = { cookie: operator.cookie, csrf: operator.csrfToken };

    // پیش‌نمایش: فقط totals، بدون analysis
    const preview = await client.request('/api/quotes/preview', {
      method: 'POST',
      ...auth,
      body: { ...body, manualCostsConfirmed: true },
    });
    expect(preview.status).toBe(200);
    expect(preview.data.data.analysis).toBeUndefined();
    expect(preview.data.data.totals.finalTotalToman).toBeGreaterThan(0);
    const previewText = JSON.stringify(preview.data);
    for (const key of FORBIDDEN) expect(previewText).not.toContain(`"${key}"`);

    // ایجاد
    const created = await client.request('/api/quotes', {
      method: 'POST',
      ...auth,
      body: { ...body, manualCostsConfirmed: true },
    });
    expect(created.status).toBe(201);
    expectNoInternalData(created.data);
    const newId = created.data.data.quote.id as string;

    // ویرایش
    const updated = await client.request(`/api/quotes/${newId}`, {
      method: 'PUT',
      ...auth,
      body: { ...body, manualCostsConfirmed: true, quantity: 1100 },
    });
    expect(updated.status).toBe(200);
    expectNoInternalData(updated.data);

    // نهایی‌سازی
    const finalized = await client.request(`/api/quotes/${newId}/finalize`, { method: 'POST', ...auth });
    expect(finalized.status).toBe(200);
    expect(finalized.data.data.quote.status).toBe('final');
    expectNoInternalData(finalized.data);

    // کپی
    const duplicated = await client.request(`/api/quotes/${newId}/duplicate`, { method: 'POST', ...auth });
    expect(duplicated.status).toBe(201);
    expectNoInternalData(duplicated.data);

    // لغو
    const cancelled = await client.request(`/api/quotes/${quoteId}/cancel`, { method: 'POST', ...auth });
    expect(cancelled.status).toBe(200);
    expectNoInternalData(cancelled.data);
  });

  it('همان اپراتور از GET جزئیات هم داده داخلی نمی‌گیرد', async () => {
    const { primary, quoteId } = await seedQuote();
    const operator = await client.createAdminWith(primary, 'opflow2', ['view_quotes']);
    const detail = await client.request(`/api/quotes/${quoteId}`, { cookie: operator.cookie });
    expect(detail.status).toBe(200);
    const text = JSON.stringify(detail.data);
    for (const key of FORBIDDEN) expect(text).not.toContain(`"${key}"`);
  });

  it('دارنده view_workshop_analysis همان پاسخ کامل را از مسیر تحلیل می‌گیرد', async () => {
    const { primary, rates } = await seedQuote();
    const analyst = await client.createAdminWith(primary, 'opflow3', [
      'view_quotes',
      'create_quotes',
      'view_workshop_analysis',
    ]);
    const created = await client.request('/api/quotes', {
      method: 'POST',
      cookie: analyst.cookie,
      csrf: analyst.csrfToken,
      body: referenceQuoteBody(rates.customerId, rates.boardRateId, rates.coverRateId),
    });
    expect(created.status).toBe(201);
    const newId = created.data.data.quote.id as string;

    const preview = await client.request('/api/quotes/preview', {
      method: 'POST',
      cookie: analyst.cookie,
      csrf: analyst.csrfToken,
      body: referenceQuoteBody(rates.customerId, rates.boardRateId, rates.coverRateId),
    });
    expect(preview.data.data.analysis.result.totals.finalTotalToman).toBeGreaterThan(0);

    const analysis = await client.request(`/api/quotes/${newId}/workshop-analysis`, { cookie: analyst.cookie });
    expect(analysis.status).toBe(200);
    expect(analysis.data.data.quote.input).toBeTruthy();
    expect(analysis.data.data.boardRate.pricePerKgToman).toBe(50000);
  });
});

describe('۲۱ — داشبورد مجوزمحور', () => {
  it('بدون view_quotes هیچ داده‌ای از استعلام‌ها نمی‌آید', async () => {
    const { primary } = await seedQuote();
    const manager = await client.createAdminWith(primary, 'dash1', ['view_customers', 'view_rates']);

    const res = await client.request('/api/dashboard', { cookie: manager.cookie });
    expect(res.status).toBe(200);
    expect(res.data.data.todayQuotes).toBeNull();
    expect(res.data.data.monthQuotes).toBeNull();
    expect(res.data.data.recentQuotes).toEqual([]);
    // نام مشتری/شماره استعلام/تیراژ/مبلغ نباید جایی در پاسخ باشد
    const text = JSON.stringify(res.data);
    for (const key of ['customerName', 'customerPhone', 'number', 'quantity', 'finalTotalToman', 'HB-']) {
      expect(text).not.toContain(key);
    }
  });

  it('بدون view_customers شمارش مشتریان افشا نمی‌شود', async () => {
    const { primary } = await seedQuote();
    const manager = await client.createAdminWith(primary, 'dash2', ['view_quotes', 'view_rates']);

    const res = await client.request('/api/dashboard', { cookie: manager.cookie });
    expect(res.data.data.totalCustomers).toBeNull();
    expect(res.data.data.todayQuotes).toBe(1); // حوزه مجاز دست‌نخورده می‌ماند
  });

  it('بدون view_rates نرخ‌ها و هشدارهای نرخ نمی‌آیند', async () => {
    const { primary } = await seedQuote();
    const manager = await client.createAdminWith(primary, 'dash3', ['view_quotes', 'view_customers']);

    const res = await client.request('/api/dashboard', { cookie: manager.cookie });
    expect(res.data.data.activeBoardRates).toBeNull();
    expect(res.data.data.activeCoverRates).toBeNull();
    expect(res.data.data.warnings).toEqual([]);
  });

  it('حساب بدون هیچ مجوزی فقط null و فهرست خالی می‌گیرد (نه صفر ساختگی)', async () => {
    const { primary } = await seedQuote();
    const manager = await client.createAdminWith(primary, 'dash4', []);

    const res = await client.request('/api/dashboard', { cookie: manager.cookie });
    expect(res.status).toBe(200);
    expect(res.data.data).toEqual({
      todayQuotes: null,
      monthQuotes: null,
      totalCustomers: null,
      activeBoardRates: null,
      activeCoverRates: null,
      recentQuotes: [],
      warnings: [],
    });
  });

  it('حساب اصلی همه بخش‌ها را با مقدار واقعی می‌بیند', async () => {
    const { primary } = await seedQuote();
    const res = await client.request('/api/dashboard', { cookie: primary.cookie });
    expect(res.data.data.todayQuotes).toBe(1);
    expect(res.data.data.monthQuotes).toBe(1);
    expect(res.data.data.totalCustomers).toBe(1);
    expect(res.data.data.activeBoardRates).toBe(1);
    expect(res.data.data.activeCoverRates).toBe(1);
    expect(res.data.data.recentQuotes).toHaveLength(1);
    expect(res.data.data.warnings).toEqual([]);
  });
});

describe('۲۳ — مجوزهای پیش‌فرض مدیر تازه‌ساخته‌شده', () => {
  /** مدیر تازه دقیقاً ۱۴ مجوز دارد: همه به‌جز manage_users */
  const EXPECTED: (typeof ALL_PERMISSIONS)[number][] = [
    'view_customers',
    'manage_customers',
    'view_rates',
    'manage_rates',
    'view_quotes',
    'create_quotes',
    'edit_drafts',
    'finalize_quotes',
    'cancel_quotes',
    'delete_quotes',
    'print_customer_quote',
    'view_workshop_analysis',
    'view_audit',
    'manage_settings',
  ];

  it('فهرست استثنا فقط manage_users است', () => {
    expect(DEFAULT_ADMIN_EXCLUDED).toEqual(['manage_users']);
  });

  it('فهرست پیش‌فرض دقیقاً ۱۴ مجوز است (همه به‌جز manage_users)', () => {
    expect(DEFAULT_ADMIN_PERMISSIONS).toHaveLength(14);
    expect([...DEFAULT_ADMIN_PERMISSIONS].sort()).toEqual([...EXPECTED].sort());
    // ترتیب رسمی فهرست حفظ می‌شود
    expect(DEFAULT_ADMIN_PERMISSIONS).toEqual(ALL_PERMISSIONS.filter((p) => p !== 'manage_users'));
    expect(DEFAULT_ADMIN_PERMISSIONS).not.toContain('manage_users');
  });

  it('مدیر تازه در API دقیقاً همین فهرست را می‌گیرد', async () => {
    const { primary } = await seedQuote();
    const created = await client.request('/api/users', {
      method: 'POST',
      cookie: primary.cookie,
      csrf: primary.csrfToken,
      body: { fullName: 'مدیر پیش‌فرض', username: 'defadmin1', password: 'Default1234', role: 'admin' },
    });
    expect(created.status).toBe(201);
    expect(created.data.data.permissions).toEqual(DEFAULT_ADMIN_PERMISSIONS);
  });

  it('مدیر تازه فقط به مدیریت کاربران دسترسی ندارد؛ تنظیمات و گزارش فعالیت باز است', async () => {
    const { primary } = await seedQuote();
    const manager = await client.createAdminWith(primary, 'defadmin2', DEFAULT_ADMIN_PERMISSIONS);

    const users = await client.request('/api/users', { cookie: manager.cookie });
    expect(users.status).toBe(403);

    // تنظیمات و گزارش فعالیت‌ها در فهرست پیش‌فرض هستند
    const settingsRead = await client.request('/api/settings', { cookie: manager.cookie });
    expect(settingsRead.status).toBe(200);
    const update = await client.request('/api/settings', {
      method: 'PUT',
      cookie: manager.cookie,
      csrf: manager.csrfToken,
      body: { ...settingsRead.data.data, boardTrimMm: 27 },
    });
    expect(update.status).toBe(200);

    const audit = await client.request('/api/audit', { cookie: manager.cookie });
    expect(audit.status).toBe(200);

    // کنترل دسترسی همچنان مجوز نیست و فقط به حساب اصلی تعلق دارد
    const access = await client.request('/api/access/managers', { cookie: manager.cookie });
    expect(access.status).toBe(403);
  });

  it('بقیه عملیات برای مدیر تازه باز است', async () => {
    const { primary, rates, quoteId } = await seedQuote();
    const manager = await client.createAdminWith(primary, 'defadmin3', DEFAULT_ADMIN_PERMISSIONS);
    const auth = { cookie: manager.cookie, csrf: manager.csrfToken };

    expect((await client.request('/api/customers', { cookie: manager.cookie })).status).toBe(200);
    expect((await client.request('/api/rates/board', { cookie: manager.cookie })).status).toBe(200);
    expect((await client.request('/api/quotes', { cookie: manager.cookie })).status).toBe(200);
    expect(
      (await client.request(`/api/quotes/${quoteId}/workshop-analysis`, { cookie: manager.cookie })).status,
    ).toBe(200);
    const preview = await client.request('/api/quotes/preview', {
      method: 'POST',
      ...auth,
      body: referenceQuoteBody(rates.customerId, rates.boardRateId, rates.coverRateId),
    });
    expect(preview.status).toBe(200);
    // چون تحلیل کارگاه را دارد، پیش‌نمایش هم بخش analysis را می‌گیرد
    expect(preview.data.data.analysis).toBeTruthy();
  });

  it('با تغییر نقش، فهرست پیش‌فرض جدید اعمال می‌شود', async () => {
    const { primary } = await seedQuote();
    const created = await client.request('/api/users', {
      method: 'POST',
      cookie: primary.cookie,
      csrf: primary.csrfToken,
      body: { fullName: 'کارمند پیش‌فرض', username: 'defstaff1', password: 'Default1234', role: 'staff' },
    });
    expect(created.data.data.permissions).toEqual(STAFF_PERMISSIONS);

    const promoted = await client.request(`/api/users/${created.data.data.id}`, {
      method: 'PATCH',
      cookie: primary.cookie,
      csrf: primary.csrfToken,
      body: { role: 'admin' },
    });
    expect(promoted.status).toBe(200);
    expect(promoted.data.data.permissions).toEqual(DEFAULT_ADMIN_PERMISSIONS);
  });

  it('انتقال حساب اصلی، مجوزهای ذخیره‌شده هیچ‌کدام از دو حساب را تغییر نمی‌دهد', async () => {
    const { primary } = await seedQuote();
    const created = await client.request('/api/users', {
      method: 'POST',
      cookie: primary.cookie,
      csrf: primary.csrfToken,
      body: { fullName: 'مدیر دوم', username: 'defadmin4', password: 'Default1234', role: 'admin' },
    });
    const targetId = created.data.data.id as string;
    // برای دیدن تفاوت، مجوزهای هدف را دستی محدود می‌کنیم
    await client.request(`/api/access/managers/${targetId}/permissions`, {
      method: 'PUT',
      cookie: primary.cookie,
      csrf: primary.csrfToken,
      body: { permissions: ['view_customers', 'view_quotes'] },
    });
    const stored = async (id: string) =>
      (
        await client.db
          .prepare('SELECT permissions, is_primary FROM users WHERE id = ?')
          .bind(id)
          .first<{ permissions: string; is_primary: number }>()
      )!;
    const beforeOld = (await stored(primary.userId)).permissions;
    const beforeTarget = (await stored(targetId)).permissions;

    // تأیید با رمز خودِ حساب اصلی جاری انجام می‌شود (رمز seed: Admin1234)
    const transfer = await client.request('/api/access/primary', {
      method: 'POST',
      cookie: primary.cookie,
      csrf: primary.csrfToken,
      body: { userId: targetId, password: 'Admin1234', acknowledged: true },
    });
    expect(transfer.status).toBe(200);

    // ستون permissions هر دو حساب بیت‌به‌بیت همان قبلی است
    const afterOld = await stored(primary.userId);
    const afterTarget = await stored(targetId);
    expect(afterOld.permissions).toBe(beforeOld);
    expect(afterTarget.permissions).toBe(beforeTarget);
    expect(afterOld.is_primary).toBe(0);
    expect(afterTarget.is_primary).toBe(1);

    // حساب قبلی همان مجوزهای قبلی خودش را دارد
    const oldMe = await client.request('/api/auth/me', { cookie: primary.cookie });
    expect(oldMe.data.data.user.isPrimary).toBe(false);
    expect(oldMe.data.data.user.permissions).toEqual(JSON.parse(beforeOld));

    // حساب اصلی جدید با وجود ستون محدود، همه مجوزها را دارد (مجوزها از is_primary می‌آید)
    const newMe = await client.login('defadmin4', 'Default1234');
    expect(newMe.data.data.user.isPrimary).toBe(true);
    expect(newMe.data.data.user.permissions).toEqual(ALL_PERMISSIONS);
  });

  it('Claim حساب اصلی هم ستون permissions را تغییر نمی‌دهد', async () => {
    const { primary } = await seedQuote();
    const created = await client.request('/api/users', {
      method: 'POST',
      cookie: primary.cookie,
      csrf: primary.csrfToken,
      body: { fullName: 'مدیر قدیمی', username: 'claimkeep', password: 'Default1234', role: 'admin' },
    });
    const claimerId = created.data.data.id as string;
    // وضعیت «دیتابیس بدون حساب اصلی» شبیه‌سازی می‌شود
    await client.db.prepare('UPDATE users SET is_primary = 0').run();

    const readRow = async (id: string) =>
      (await client.db
        .prepare('SELECT permissions, is_primary FROM users WHERE id = ?')
        .bind(id)
        .first<{ permissions: string; is_primary: number }>())!;
    const before = await readRow(primary.userId);
    expect(before.is_primary).toBe(0);
    expect(await readRow(claimerId)).toBeTruthy();

    // قدیمی‌ترین مدیر (seed) مجاز به claim است
    const claim = await client.request('/api/access/claim', {
      method: 'POST',
      cookie: primary.cookie,
      csrf: primary.csrfToken,
      body: { password: 'Admin1234' },
    });
    expect(claim.status).toBe(200);

    const after = await readRow(primary.userId);
    expect(after.is_primary).toBe(1);
    // ستون permissions بیت‌به‌بیت همان مقدار قبلی است (claim آن را بازنویسی نمی‌کند)
    expect(after.permissions).toBe(before.permissions);

    // مجوزهای مؤثر هم همان همه مجوزهاست، چون حساب اصلی است
    const me = await client.request('/api/auth/me', { cookie: primary.cookie });
    expect(me.data.data.user.isPrimary).toBe(true);
    expect(me.data.data.user.permissions).toEqual(ALL_PERMISSIONS);
  });
});

describe('۱۸ تا ۱۹ — حساب اصلی در migration و setup', () => {
  it('۱۹) اولین Setup در دیتابیس خالی حساب اصلی می‌سازد', async () => {
    const primary = await client.setupAdmin();
    const row = await client.db
      .prepare('SELECT is_primary, permissions FROM users WHERE id = ?')
      .bind(primary.userId)
      .first<{ is_primary: number; permissions: string }>();
    expect(row?.is_primary).toBe(1);
    expect(JSON.parse(row!.permissions)).toEqual(ALL_PERMISSIONS);
  });

  it('۱۸) قدیمی‌ترین مدیر فعال حساب اصلی می‌شود', async () => {
    // migration روی دیتابیسی با دو مدیر اجرا می‌شود
    const { createTestDatabase } = await import('./helpers/d1');
    const db = createTestDatabase({ applyMigrations: false });
    const { readFileSync } = await import('node:fs');
    db.exec(readFileSync('migrations/0001_initial_schema.sql', 'utf8'));
    db.exec(readFileSync('migrations/0002_seed_settings.sql', 'utf8'));
    const insert = db.prepare(
      `INSERT INTO users (id, username, full_name, password_hash, password_salt, password_iterations, role, active, created_at, updated_at)
       VALUES (?, ?, ?, 'h', 's', 1, ?, ?, ?, ?)`,
    );
    await insert.bind('newer', 'newer', 'مدیر جدید', 'admin', 1, '2026-02-01T00:00:00.000Z', '2026-02-01T00:00:00.000Z').run();
    await insert.bind('older', 'older', 'مدیر قدیمی', 'admin', 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z').run();
    await insert.bind('staff1', 'staff1', 'کارمند', 'staff', 1, '2025-12-01T00:00:00.000Z', '2025-12-01T00:00:00.000Z').run();

    db.exec(readFileSync('migrations/0003_primary_account_permissions.sql', 'utf8'));

    const rows = await db.prepare('SELECT username, is_primary FROM users ORDER BY created_at').all<{
      username: string;
      is_primary: number;
    }>();
    const primaryRow = rows.results.find((row) => row.is_primary === 1);
    expect(primaryRow?.username).toBe('older');
    expect(rows.results.filter((row) => row.is_primary === 1)).toHaveLength(1);
    db.close();
  });

  it('۱۸) اگر مدیر فعال نباشد، قدیمی‌ترین مدیر موجود انتخاب می‌شود', async () => {
    const { createTestDatabase } = await import('./helpers/d1');
    const db = createTestDatabase({ applyMigrations: false });
    const { readFileSync } = await import('node:fs');
    db.exec(readFileSync('migrations/0001_initial_schema.sql', 'utf8'));
    db.exec(readFileSync('migrations/0002_seed_settings.sql', 'utf8'));
    const insert = db.prepare(
      `INSERT INTO users (id, username, full_name, password_hash, password_salt, password_iterations, role, active, created_at, updated_at)
       VALUES (?, ?, ?, 'h', 's', 1, ?, 0, ?, ?)`,
    );
    await insert.bind('b', 'adminB', 'مدیر ب', 'admin', '2026-02-01T00:00:00.000Z', '2026-02-01T00:00:00.000Z').run();
    await insert.bind('a', 'adminA', 'مدیر الف', 'admin', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z').run();

    db.exec(readFileSync('migrations/0003_primary_account_permissions.sql', 'utf8'));
    const row = await db.prepare('SELECT username FROM users WHERE is_primary = 1').first<{ username: string }>();
    expect(row?.username).toBe('adminA');
    db.close();
  });

  it('در دیتابیس دارای مدیر فعال، فقط قدیمی‌ترین مدیر می‌تواند Claim کند', async () => {
    const { primary } = await seedQuote();
    // مدیر جدید ابتدا با حساب اصلی ساخته می‌شود، سپس وضعیت «بدون حساب اصلی» شبیه‌سازی می‌شود
    const newer = await client.createAdminWith(primary, 'lateadmin', ALL_PERMISSIONS);
    await client.db.prepare('UPDATE users SET is_primary = 0').run();
    // حساب اولیه قدیمی‌تر است، پس مدیر جدید نمی‌تواند Claim کند
    const denied = await client.request('/api/access/claim', {
      method: 'POST',
      cookie: newer.cookie,
      csrf: newer.csrfToken,
      body: { password: 'Admin1234' },
    });
    expect(denied.status).toBe(409);

    const status = await client.request('/api/access/status', { cookie: newer.cookie });
    expect(status.data.data.canClaim).toBe(false);

    // قدیمی‌ترین مدیر (همان حساب اولیه) می‌تواند
    const allowed = await client.request('/api/access/claim', {
      method: 'POST',
      cookie: primary.cookie,
      csrf: primary.csrfToken,
      body: { password: 'Admin1234' },
    });
    expect(allowed.status).toBe(200);
  });
});

describe('۲۲ — منوی موبایل مجوزها را رعایت می‌کند', () => {
  const source = readFileSync('src/client/components/Layout.tsx', 'utf8');

  it('هر آیتم منوی موبایل مجوز درست خودش را دارد', () => {
    const expected: [string, string][] = [
      ['/quotes', 'view_quotes'],
      ['/quotes/new', 'create_quotes'],
      ['/customers', 'view_customers'],
      ['/rates', 'view_rates'],
    ];
    for (const [path, permission] of expected) {
      const pattern = new RegExp(`to: '${path.replace('/', '\\/')}'[^}]*permission: '${permission}'`);
      expect(source).toMatch(pattern);
    }
  });

  it('آیتم داشبورد بدون مجوز می‌ماند و منوی موبایل هم با همان فیلتر ساخته می‌شود', () => {
    expect(source).toMatch(/to: '\/'[^}]*label: 'داشبورد'/);
    // فیلتر مشترک: بدون مجوز، آیتم ساخته نمی‌شود
    expect(source).toMatch(/mobileItems = MOBILE_ITEMS\.filter\(\(item\) => \{/);
    expect(source).toMatch(/hasPermission\(user, item\.permission\)/);
  });
});
