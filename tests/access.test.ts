import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createClient, type TestClient } from './helpers/harness';
import {
  effectivePermissions,
  hasPermission,
  ALL_PERMISSIONS,
  DEFAULT_ADMIN_PERMISSIONS,
} from '../src/shared/permissions';

let client: TestClient;

beforeEach(() => {
  client = createClient();
});

afterEach(() => {
  client.close();
});

/** مجوزهای کامل یک مدیر معمولی (کنترل دسترسی مجوز واگذاری‌شدنی نیست) */
const MANAGER_PERMS = ALL_PERMISSIONS;

async function makeAdmin(username: string) {
  const primary = await client.setupAdmin();
  const created = await client.request('/api/users', {
    method: 'POST',
    cookie: primary.cookie,
    csrf: primary.csrfToken,
    body: { fullName: `مدیر ${username}`, username, password: 'Admin1234', role: 'admin' },
  });
  expect(created.status).toBe(201);
  const createdUser = created.data.data as { id: string; permissions: string[]; isPrimary: boolean };
  // برای سناریوهای جابه‌جایی، مدیر دوم همه مجوزهای مدیریتی را دارد
  const updated = await client.request(`/api/access/managers/${createdUser.id}/permissions`, {
    method: 'PUT',
    cookie: primary.cookie,
    csrf: primary.csrfToken,
    body: { permissions: MANAGER_PERMS },
  });
  expect(updated.status).toBe(200);
  return { primary, created: updated.data.data as { id: string; permissions: string[]; isPrimary: boolean } };
}

describe('مدل مجوزها (منطق خالص)', () => {
  it('حساب اصلی همیشه همه مجوزها را دارد', () => {
    expect(effectivePermissions({ role: 'admin', isPrimary: true, permissions: [] })).toEqual(ALL_PERMISSIONS);
  });

  it('مدیر فقط مجوزهای ذخیره‌شده را دارد', () => {
    const perms = effectivePermissions({ role: 'admin', isPrimary: false, permissions: ['create_quotes'] });
    expect(perms).toEqual(['create_quotes']);
  });

  it('مجوز ناشناخته نادیده گرفته می‌شود', () => {
    const perms = effectivePermissions({
      role: 'admin',
      isPrimary: false,
      permissions: ['create_quotes', 'hack.everything'],
    });
    expect(perms).toEqual(['create_quotes']);
  });

  it('کارمند مجوز مدیریتی ندارد', () => {
    expect(hasPermission({ role: 'staff' }, 'manage_settings')).toBe(false);
    expect(hasPermission({ role: 'staff' }, 'manage_users')).toBe(false);
    expect(hasPermission({ role: 'staff' }, 'create_quotes')).toBe(true);
  });
});

describe('راه‌اندازی حساب اصلی', () => {
  it('اولین حساب به‌صورت خودکار حساب اصلی است', async () => {
    const primary = await client.setupAdmin();
    const me = await client.request('/api/auth/me', { cookie: primary.cookie });
    expect(me.data.data.user.isPrimary).toBe(true);
    expect(me.data.data.user.permissions).toEqual(ALL_PERMISSIONS);
  });

  it('صفحه کنترل دسترسی فقط برای حساب اصلی است', async () => {
    await makeAdmin('manager1');
    const login = await client.login('manager1', 'Admin1234');
    expect(login.status).toBe(200);

    const forbidden = await client.request('/api/access/managers', { cookie: login.cookie! });
    expect(forbidden.status).toBe(403);
    expect(forbidden.data.error.message).toContain('حساب اصلی');
  });

  it('مدیر جدید همه مجوزها را دارد به‌جزmanage_users', async () => {
    const primary = await client.setupAdmin();
    const created = await client.request('/api/users', {
      method: 'POST',
      cookie: primary.cookie,
      csrf: primary.csrfToken,
      body: { fullName: 'مدیر تازه', username: 'manager2', password: 'Admin1234', role: 'admin' },
    });
    expect(created.status).toBe(201);
    const user = created.data.data as { isPrimary: boolean; permissions: string[] };
    expect(user.isPrimary).toBe(false);
    // دقیقاً همه مجوزها به‌جز مدیریت کاربران (۱۳ از ۱۴)
    expect(user.permissions).toEqual(ALL_PERMISSIONS.filter((permission) => permission !== 'manage_users'));
    expect(user.permissions).not.toContain('manage_users');
    expect(user.permissions).toEqual(DEFAULT_ADMIN_PERMISSIONS);
    expect(user.permissions).toContain('manage_settings');
    expect(user.permissions).toContain('view_audit');
    expect(user.permissions).not.toContain('access.manage');
  });
});

describe('واگذاری و گرفتن مجوز', () => {
  it('حساب اصلی می‌تواند مجوز بدهد و بگیرد؛ اثر آن فوری است', async () => {
    const { primary, created } = await makeAdmin('manager3');

    // مدیر پیش‌فرض «مدیریت تنظیمات» را دارد؛ اول این مجوز را می‌گیریم
    const revoke = await client.request(`/api/access/managers/${created.id}/permissions`, {
      method: 'PUT',
      cookie: primary.cookie,
      csrf: primary.csrfToken,
      body: {
        permissions: DEFAULT_ADMIN_PERMISSIONS.filter((permission) => permission !== 'manage_settings'),
      },
    });
    expect(revoke.status).toBe(200);
    expect(revoke.data.data.permissions).not.toContain('manage_settings');

    const managerLogin = await client.login('manager3', 'Admin1234');
    const settings = await client.request('/api/settings', { cookie: managerLogin.cookie! });
    const blockedFirst = await client.request('/api/settings', {
      method: 'PUT',
      cookie: managerLogin.cookie!,
      csrf: managerLogin.csrfToken!,
      body: { ...settings.data.data, boardTrimMm: 16 },
    });
    expect(blockedFirst.status).toBe(403);

    // واگذاری مجوز، بدون خروج کاربر، فوراً اثر می‌کند
    const grant = await client.request(`/api/access/managers/${created.id}/permissions`, {
      method: 'PUT',
      cookie: primary.cookie,
      csrf: primary.csrfToken,
      body: { permissions: [...DEFAULT_ADMIN_PERMISSIONS, 'manage_settings'] },
    });
    expect(grant.status).toBe(200);

    const update = await client.request('/api/settings', {
      method: 'PUT',
      cookie: managerLogin.cookie!,
      csrf: managerLogin.csrfToken!,
      body: { ...settings.data.data, boardTrimMm: 17 },
    });
    expect(update.status).toBe(200);

    // و گرفتن دوباره آن، جلوی ویرایش را می‌گیرد
    const revokeAgain = await client.request(`/api/access/managers/${created.id}/permissions`, {
      method: 'PUT',
      cookie: primary.cookie,
      csrf: primary.csrfToken,
      body: {
        permissions: DEFAULT_ADMIN_PERMISSIONS.filter((permission) => permission !== 'manage_settings'),
      },
    });
    expect(revokeAgain.status).toBe(200);

    const blocked = await client.request('/api/settings', {
      method: 'PUT',
      cookie: managerLogin.cookie!,
      csrf: managerLogin.csrfToken!,
      body: { ...settings.data.data, boardTrimMm: 19 },
    });
    expect(blocked.status).toBe(403);
  });

  it('گزارش فعالیت‌ها بدون مجوز view_audit بسته است', async () => {
    const { primary, created } = await makeAdmin('manager4');
    await client.request(`/api/access/managers/${created.id}/permissions`, {
      method: 'PUT',
      cookie: primary.cookie,
      csrf: primary.csrfToken,
      body: { permissions: created.permissions.filter((permission) => permission !== 'view_audit') },
    });
    const login = await client.login('manager4', 'Admin1234');
    const audit = await client.request('/api/audit', { cookie: login.cookie! });
    expect(audit.status).toBe(403);
  });

  it('مجوز نامعتبر رد می‌شود', async () => {
    const { primary, created } = await makeAdmin('manager5');
    const invalid = await client.request(`/api/access/managers/${created.id}/permissions`, {
      method: 'PUT',
      cookie: primary.cookie,
      csrf: primary.csrfToken,
      body: { permissions: ['destroy.database'] },
    });
    expect(invalid.status).toBe(422);
  });

  it('مجوز حساب اصلی قابل تغییر نیست', async () => {
    const primary = await client.setupAdmin();
    const me = await client.request('/api/auth/me', { cookie: primary.cookie });
    const response = await client.request(`/api/access/managers/${primary.userId}/permissions`, {
      method: 'PUT',
      cookie: primary.cookie,
      csrf: primary.csrfToken,
      body: { permissions: [] },
    });
    expect(response.status).toBe(409);
    expect(me.data.data.user.permissions).toEqual(ALL_PERMISSIONS);
  });

  it('واگذاری مجوز به کارمند ممکن نیست', async () => {
    const primary = await client.setupAdmin();
    const staff = await client.request('/api/users', {
      method: 'POST',
      cookie: primary.cookie,
      csrf: primary.csrfToken,
      body: { fullName: 'کارمند تست', username: 'staff9', password: 'Staff1234', role: 'staff' },
    });
    const response = await client.request(`/api/access/managers/${staff.data.data.id}/permissions`, {
      method: 'PUT',
      cookie: primary.cookie,
      csrf: primary.csrfToken,
      body: { permissions: ['manage_settings'] },
    });
    expect(response.status).toBe(409);
  });

  it('تغییر مجوز در گزارش فعالیت‌ها ثبت می‌شود', async () => {
    const { primary, created } = await makeAdmin('manager6');
    // گرفتن مجوز «مدیریت کاربران» ثبت می‌شود
    await client.request(`/api/access/managers/${created.id}/permissions`, {
      method: 'PUT',
      cookie: primary.cookie,
      csrf: primary.csrfToken,
      body: { permissions: MANAGER_PERMS.filter((permission) => permission !== 'manage_users') },
    });
    const audit = await client.request('/api/audit', { cookie: primary.cookie });
    const entry = audit.data.data.items.find(
      (item: { action: string }) => item.action === 'access.permissions_update',
    );
    expect(entry).toBeTruthy();
    expect(JSON.stringify(entry.details)).toContain('manage_users');
  });
});

describe('محافظت از حساب اصلی', () => {
  it('حساب اصلی غیرفعال نمی‌شود', async () => {
    const primary = await client.setupAdmin();
    const response = await client.request(`/api/users/${primary.userId}`, {
      method: 'PATCH',
      cookie: primary.cookie,
      csrf: primary.csrfToken,
      body: { active: false },
    });
    expect(response.status).toBe(409);
    expect(response.data.error.message).toContain('حساب اصلی');
  });

  it('نقش حساب اصلی تغییر نمی‌کند', async () => {
    const primary = await client.setupAdmin();
    const response = await client.request(`/api/users/${primary.userId}`, {
      method: 'PATCH',
      cookie: primary.cookie,
      csrf: primary.csrfToken,
      body: { role: 'staff' },
    });
    expect(response.status).toBe(409);
  });

  it('مدیر دیگری نمی‌تواند حساب اصلی را تغییر دهد', async () => {
    const { primary } = await makeAdmin('manager7');
    const login = await client.login('manager7', 'Admin1234');
    const grant = await client.request(`/api/access/managers/${(await client.request('/api/auth/me', { cookie: login.cookie! })).data.data.user.id}/permissions`, {
      method: 'PUT',
      cookie: primary.cookie,
      csrf: primary.csrfToken,
      body: { permissions: ALL_PERMISSIONS },
    });
    expect(grant.status).toBe(200);

    // مدیر حتی با همه مجوزها، حساب اصلی را «نمی‌بیند» (پاسخ ۴۰۴)
    const response = await client.request(`/api/users/${primary.userId}`, {
      method: 'PATCH',
      cookie: login.cookie!,
      csrf: login.csrfToken!,
      body: { fullName: 'تغییر غیرمجاز', active: true },
    });
    expect(response.status).toBe(404);
  });

  it('کاربران فقط با مجوز کاربران دیده می‌شوند', async () => {
    const { primary, created } = await makeAdmin('manager8');
    await client.request(`/api/access/managers/${created.id}/permissions`, {
      method: 'PUT',
      cookie: primary.cookie,
      csrf: primary.csrfToken,
      body: { permissions: ['create_quotes'] },
    });
    const login = await client.login('manager8', 'Admin1234');
    const list = await client.request('/api/users', { cookie: login.cookie! });
    expect(list.status).toBe(403);
    // اما profile خودش را می‌بیند
    const me = await client.request('/api/auth/me', { cookie: login.cookie! });
    expect(me.status).toBe(200);
  });
});

describe('جابه‌جایی حساب اصلی', () => {
  it('فقط با رمز و تأیید صریح انجام می‌شود', async () => {
    const { primary, created } = await makeAdmin('manager9');

    const noPassword = await client.request('/api/access/primary', {
      method: 'POST',
      cookie: primary.cookie,
      csrf: primary.csrfToken,
      body: { userId: created.id, password: 'WrongPass1', acknowledged: true },
    });
    expect(noPassword.status).toBe(422);

    const noAck = await client.request('/api/access/primary', {
      method: 'POST',
      cookie: primary.cookie,
      csrf: primary.csrfToken,
      body: { userId: created.id, password: 'Admin1234', acknowledged: false },
    });
    expect(noAck.status).toBe(422);

    const ok = await client.request('/api/access/primary', {
      method: 'POST',
      cookie: primary.cookie,
      csrf: primary.csrfToken,
      body: { userId: created.id, password: 'Admin1234', acknowledged: true },
    });
    expect(ok.status).toBe(200);
    expect(ok.data.data.user.isPrimary).toBe(true);

    // حساب قبلی دیگر حساب اصلی نیست و کنترل دسترسی ندارد
    const oldMe = await client.request('/api/auth/me', { cookie: primary.cookie });
    expect(oldMe.data.data.user.isPrimary).toBe(false);
    expect(oldMe.data.data.user.permissions).not.toContain('access.manage');

    const oldAccess = await client.request('/api/access/managers', { cookie: primary.cookie });
    expect(oldAccess.status).toBe(403);
  });

  it('همیشه فقط یک حساب اصلی وجود دارد', async () => {
    const { primary, created } = await makeAdmin('manager10');
    await client.request('/api/access/primary', {
      method: 'POST',
      cookie: primary.cookie,
      csrf: primary.csrfToken,
      body: { userId: created.id, password: 'Admin1234', acknowledged: true },
    });
    const rows = await client.db.prepare('SELECT COUNT(*) AS count FROM users WHERE is_primary = 1').first<{ count: number }>();
    expect(rows?.count).toBe(1);
  });

  it('کاربر غیرفعال یا کارمند نمی‌تواند حساب اصلی شود', async () => {
    const primary = await client.setupAdmin();
    const staff = await client.request('/api/users', {
      method: 'POST',
      cookie: primary.cookie,
      csrf: primary.csrfToken,
      body: { fullName: 'کارمند دوم', username: 'staff10', password: 'Staff1234', role: 'staff' },
    });
    const response = await client.request('/api/access/primary', {
      method: 'POST',
      cookie: primary.cookie,
      csrf: primary.csrfToken,
      body: { userId: staff.data.data.id, password: 'Admin1234', acknowledged: true },
    });
    expect(response.status).toBe(409);
    expect(response.data.error.message).toContain('نقش مدیر');
  });

  it('جابه‌جایی حساب اصلی در گزارش فعالیت‌ها ثبت می‌شود', async () => {
    const { primary, created } = await makeAdmin('manager11');
    await client.request('/api/access/primary', {
      method: 'POST',
      cookie: primary.cookie,
      csrf: primary.csrfToken,
      body: { userId: created.id, password: 'Admin1234', acknowledged: true },
    });
    // حساب قبلی حالا مجوز پیش‌فرض مدیر را دارد و گزارش فعالیت‌ها را نمی‌بیند؛
    // حساب اصلی جدید (که همه مجوزها را دارد) سوابق را می‌خواند.
    const newPrimary = await client.login('manager11', 'Admin1234');
    const audit = await client.request('/api/audit', { cookie: newPrimary.cookie! });
    const actions = audit.data.data.items.map((item: { action: string }) => item.action);
    expect(actions).toContain('access.primary_transfer');
  });
});

describe('اصطلاحات رابط کاربری', () => {
  it('پیام‌های API از واژه‌های ممنوع استفاده نمی‌کنند', async () => {
    const primary = await client.setupAdmin();
    const responses = await Promise.all([
      client.request('/api/access/managers', { cookie: primary.cookie }),
      client.request('/api/users', { cookie: primary.cookie }),
    ]);
    const forbiddenWords = ['مالک', 'Super Admin', 'پنل مخفی', 'پنل توسعه‌دهنده'];
    for (const response of responses) {
      const text = JSON.stringify(response.data);
      for (const word of forbiddenWords) {
        expect(text).not.toContain(word);
      }
    }
  });
});

describe('دیتابیس موجود بدون حساب اصلی', () => {
  it('مدیر می‌تواند یک‌بار حساب اصلی را تعیین کند', async () => {
    const admin = await client.setupAdmin();
    // شبیه‌سازی دیتابیس قدیمی که بعد از migration حساب اصلی ندارد
    await client.db.prepare('UPDATE users SET is_primary = 0, permissions = ?').bind('[]').run();

    const status = await client.request('/api/access/status', { cookie: admin.cookie });
    expect(status.data.data.primaryConfigured).toBe(false);
    expect(status.data.data.canClaim).toBe(true);

    const claim = await client.request('/api/access/claim', {
      method: 'POST',
      cookie: admin.cookie,
      csrf: admin.csrfToken,
      body: { password: 'Admin1234' },
    });
    expect(claim.status).toBe(200);
    expect(claim.data.data.isPrimary).toBe(true);

    // بار دوم مجاز نیست
    const again = await client.request('/api/access/claim', {
      method: 'POST',
      cookie: admin.cookie,
      csrf: admin.csrfToken,
      body: { password: 'Admin1234' },
    });
    expect(again.status).toBe(409);

    const me = await client.request('/api/auth/me', { cookie: admin.cookie });
    expect(me.data.data.user.permissions).toEqual(ALL_PERMISSIONS);
  });

  it('تعیین حساب اصلی با رمز نادرست رد می‌شود', async () => {
    const admin = await client.setupAdmin();
    await client.db.prepare('UPDATE users SET is_primary = 0').run();
    const claim = await client.request('/api/access/claim', {
      method: 'POST',
      cookie: admin.cookie,
      csrf: admin.csrfToken,
      body: { password: 'WrongPass1' },
    });
    expect(claim.status).toBe(422);
  });
});
