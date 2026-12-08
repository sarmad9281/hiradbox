import { Hono } from 'hono';
import type { Env, AuthContext } from '../types';
import { conflict, forbidden, notFound, validationError } from '../../shared/errors';
import { nowIso } from '../lib/util';
import { Validator, parseBody } from '../lib/validation';
import { mapUser, writeAudit, type UserRowDb } from '../lib/db';
import {
  countActivePrimaries,
  countPrimaries,
  parseStoredPermissions,
  requirePrimary,
  serializePermissions,
} from '../lib/access';
import {
  ALL_PERMISSIONS,
  DEFAULT_ADMIN_PERMISSIONS,
  isPermissionKey,
  normalizePermissions,
  type PermissionKey,
} from '../../shared/permissions';

type AppEnv = { Bindings: Env; Variables: { auth: AuthContext } };

/**
 * «کنترل دسترسی» — همه مسیرهای این فایل فقط برای حساب اصلی مجاز است.
 * واگذاری مجوز به مدیران، گرفتن مجوز و تعیین/جابه‌جایی حساب اصلی از همین‌جا انجام می‌شود.
 */
const access = new Hono<AppEnv>();

function assertPrimary(c: { get: (key: 'auth') => AuthContext }): AuthContext {
  return requirePrimary(c.get('auth'));
}

function actorIp(c: { req: { header: (name: string) => string | undefined } }): string | null {
  return c.req.header('cf-connecting-ip') ?? c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ?? null;
}

/** فهرست مدیران و مجوزهای فعلی (حساب اصلی و مدیران) */
access.get('/managers', async (c) => {
  assertPrimary(c);
  const rows = await c.env.DB.prepare(
    "SELECT * FROM users WHERE role = 'admin' ORDER BY is_primary DESC, created_at ASC",
  ).all<UserRowDb>();
  const items = (rows.results ?? []).map(mapUser);
  const primary = items.find((item) => item.isPrimary) ?? null;
  return c.json({
    ok: true,
    data: {
      items,
      primaryUserId: primary ? primary.id : null,
      allPermissions: [...ALL_PERMISSIONS],
    },
  });
});

/** واگذاری یا گرفتن مجوز یک مدیر */
access.put('/managers/:id/permissions', async (c) => {
  const auth = assertPrimary(c);
  const id = c.req.param('id');
  const target = await c.env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(id).first<UserRowDb>();
  if (!target) throw notFound('کاربر یافت نشد.');

  if (target.role !== 'admin') {
    throw conflict('مجوزهای کنترل دسترسی فقط به مدیران داده می‌شود.');
  }
  if (target.is_primary === 1) {
    throw conflict('مجوزهای حساب اصلی ثابت است و قابل تغییر نیست.');
  }

  const body = parseBody(await c.req.json().catch(() => null));
  const v = new Validator(body);
  const rawPermissions = v.stringArray('permissions', 'فهرست مجوزها', { max: 40 });
  v.throwIfInvalid();

  const values = rawPermissions ?? [];
  const invalid = values.filter((value) => !isPermissionKey(value));
  if (invalid.length > 0) {
    throw validationError('اطلاعات ارسالی معتبر نیست.', {
      permissions: 'فهرست مجوزها شامل مقدار ناشناخته است.',
    });
  }

  const nextPermissions: PermissionKey[] = normalizePermissions(values);
  const before = parseStoredPermissions(target.permissions);
  const granted = nextPermissions.filter((key) => !before.includes(key));
  const revoked = before.filter((key) => !nextPermissions.includes(key));

  await c.env.DB.prepare('UPDATE users SET permissions = ?, updated_at = ? WHERE id = ?')
    .bind(serializePermissions(nextPermissions), nowIso(), target.id)
    .run();

  await writeAudit(c.env.DB, {
    actorId: auth.user.id,
    actorName: auth.user.fullName,
    action: 'access.permissions_update',
    entityType: 'user',
    entityId: target.id,
    details: { username: target.username, granted, revoked },
    ip: actorIp(c),
  });

  const updated = await c.env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(target.id).first<UserRowDb>();
  return c.json({ ok: true, data: mapUser(updated!) });
});

/** تعیین یک کاربر به‌عنوان حساب اصلی (جابه‌جایی حساب اصلی) */
access.post('/primary', async (c) => {
  const auth = assertPrimary(c);
  const body = parseBody(await c.req.json().catch(() => null));
  const v = new Validator(body);
  const userId = v.string('userId', 'کاربر', { required: true, max: 64 });
  const password = v.string('password', 'رمز عبور', { required: true, max: 200, trim: false });
  v.throwIfInvalid();

  // این عملیات حساس است؛ فقط با پذیرش صریح حساب اصلی جاری انجام می‌شود
  const accepted = v.boolean('acknowledged');
  if (accepted !== true) {
    throw validationError('اطلاعات ارسالی معتبر نیست.', {
      acknowledged: 'برای جابه‌جایی حساب اصلی باید تأیید کنید که دسترسی شما به کنترل دسترسی برداشته می‌شود.',
    });
  }

  const current = await c.env.DB.prepare('SELECT * FROM users WHERE id = ?')
    .bind(auth.user.id)
    .first<UserRowDb & { password_hash: string; password_salt: string; password_iterations: number }>();
  if (!current) throw forbidden('حساب جاری یافت نشد.');

  const { verifyPassword } = await import('../lib/password');
  const valid = await verifyPassword(password!, {
    hash: current.password_hash,
    salt: current.password_salt,
    iterations: current.password_iterations,
  });
  if (!valid) {
    throw validationError('اطلاعات ارسالی معتبر نیست.', { password: 'رمز عبور نادرست است.' });
  }

  if (userId === current.id) {
    throw conflict('این حساب از قبل حساب اصلی است.');
  }

  const target = await c.env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(userId).first<UserRowDb>();
  if (!target) throw notFound('کاربر یافت نشد.');
  if (target.active !== 1) throw conflict('حساب غیرفعال را نمی‌توان حساب اصلی کرد.');
  if (target.role !== 'admin') {
    throw conflict('حساب اصلی باید نقش مدیر داشته باشد. ابتدا نقش کاربر را به مدیر تغییر دهید.');
  }
  const timestamp = nowIso();
  // جابه‌جایی اتمی: اول حساب فعلی برداشته می‌شود، سپس حساب جدید نشانه‌گذاری می‌شود
  await c.env.DB.batch([
    // حساب قبلی به مجوزهای معمول مدیر برمی‌گردد تا کنترل دسترسی همراهش جابه‌جا شود
    c.env.DB.prepare(
      `UPDATE users SET is_primary = 0, primary_set_at = NULL, permissions = ?, updated_at = ?
        WHERE id = ? AND is_primary = 1`,
    ).bind(serializePermissions(DEFAULT_ADMIN_PERMISSIONS), timestamp, current.id),
    c.env.DB.prepare(
      `UPDATE users SET is_primary = 1, permissions = ?, primary_set_at = ?, updated_at = ? WHERE id = ?`,
    ).bind(serializePermissions(ALL_PERMISSIONS), timestamp, timestamp, target.id),
  ]);

  await writeAudit(c.env.DB, {
    actorId: auth.user.id,
    actorName: auth.user.fullName,
    action: 'access.primary_transfer',
    entityType: 'user',
    entityId: target.id,
    details: { fromUsername: current.username, toUsername: target.username },
    ip: actorIp(c),
  });

  const updated = await c.env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(target.id).first<UserRowDb>();
  return c.json({
    ok: true,
    data: { user: mapUser(updated!), previousPrimaryId: current.id },
  });
});

/**
 * قاعده مسیر پشتیبان «تعیین حساب اصلی»:
 * اگر مدیر فعالی وجود دارد، فقط قدیمی‌ترین مدیر فعال می‌تواند این کار را بکند تا
 * هیچ مدیر تازه‌واردی زودتر از بقیه حساب اصلی را تصاحب نکند. اگر مدیر فعالی نباشد
 * (یا فقط کارمند وجود داشته باشد)، هر مدیر واردشده مجاز است.
 */
async function mayClaim(
  db: D1Database,
  user: { id: string; role: string },
): Promise<boolean> {
  if (user.role !== 'admin') return false;
  const oldest = await db
    .prepare(
      `SELECT id FROM users
        WHERE role = 'admin' AND active = 1
        ORDER BY created_at ASC, id ASC
        LIMIT 1`,
    )
    .first<{ id: string }>();
  if (!oldest) {
    const anyAdmin = await db
      .prepare(`SELECT id FROM users WHERE role = 'admin' ORDER BY created_at ASC, id ASC LIMIT 1`)
      .first<{ id: string }>();
    if (!anyAdmin) return true;
    return anyAdmin.id === user.id;
  }
  return oldest.id === user.id;
}

/**
 * وضعیت حساب اصلی — برای هر کاربر واردشده قابل خواندن است.
 * اگر دیتابیسی از قبل کاربر داشته و هنوز حساب اصلی تعیین نشده، این نقطه تنها راه
 * اطلاع رابط کاربری از نیاز به تعیین حساب اصلی است.
 */
access.get('/status', async (c) => {
  const auth = c.get('auth');
  const primaries = await countPrimaries(c.env.DB);
  return c.json({
    ok: true,
    data: {
      primaryConfigured: primaries > 0,
      isPrimary: auth.user.isPrimary,
      canClaim: primaries === 0 && (await mayClaim(c.env.DB, auth.user)),
    },
  });
});

/**
 * تعیین حساب اصلی در دیتابیسی که از قبل کاربر دارد و هنوز حساب اصلی ندارد.
 * فقط یک بار و فقط با تأیید رمز عبور خود کاربر انجام می‌شود.
 */
access.post('/claim', async (c) => {
  const auth = c.get('auth');
  if (auth.user.role !== 'admin') {
    throw forbidden('فقط مدیر می‌تواند حساب اصلی را تعیین کند.');
  }
  if ((await countPrimaries(c.env.DB)) > 0) {
    throw conflict('حساب اصلی از قبل تعیین شده است.');
  }
  if (!(await mayClaim(c.env.DB, auth.user))) {
    throw conflict(
      'قدیمی‌ترین مدیر فعال این سامانه باید حساب اصلی را تعیین کند. لطفاً با آن حساب وارد شوید.',
    );
  }

  const body = parseBody(await c.req.json().catch(() => null));
  const v = new Validator(body);
  const password = v.string('password', 'رمز عبور', { required: true, max: 200, trim: false });
  v.throwIfInvalid();

  const current = await c.env.DB.prepare('SELECT * FROM users WHERE id = ?')
    .bind(auth.user.id)
    .first<UserRowDb & { password_hash: string; password_salt: string; password_iterations: number }>();
  if (!current) throw forbidden('حساب جاری یافت نشد.');

  const { verifyPassword } = await import('../lib/password');
  const valid = await verifyPassword(password!, {
    hash: current.password_hash,
    salt: current.password_salt,
    iterations: current.password_iterations,
  });
  if (!valid) {
    throw validationError('اطلاعات ارسالی معتبر نیست.', { password: 'رمز عبور نادرست است.' });
  }

  const timestamp = nowIso();
  // شرط is_primary = 0 از تعیین دو حساب اصلی هم‌زمان جلوگیری می‌کند
  const result = await c.env.DB.prepare(
    `UPDATE users SET is_primary = 1, permissions = ?, primary_set_at = ?, updated_at = ?
      WHERE id = ? AND is_primary = 0
        AND NOT EXISTS (SELECT 1 FROM users WHERE is_primary = 1)`,
  )
    .bind(serializePermissions(ALL_PERMISSIONS), timestamp, timestamp, auth.user.id)
    .run();
  if ((result.meta.changes ?? 0) !== 1) {
    throw conflict('حساب اصلی از قبل تعیین شده است.');
  }

  await writeAudit(c.env.DB, {
    actorId: auth.user.id,
    actorName: auth.user.fullName,
    action: 'access.primary_claim',
    entityType: 'user',
    entityId: auth.user.id,
    details: { username: current.username },
    ip: actorIp(c),
  });

  const updated = await c.env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(auth.user.id).first<UserRowDb>();
  return c.json({ ok: true, data: mapUser(updated!) });
});

/** خلاصه وضعیت برای بالای صفحه کنترل دسترسی */
access.get('/summary', async (c) => {
  const auth = assertPrimary(c);
  const managers = await c.env.DB.prepare(
    "SELECT COUNT(*) AS count FROM users WHERE role = 'admin' AND active = 1",
  ).first<{ count: number }>();
  const primaries = await countActivePrimaries(c.env.DB);
  return c.json({
    ok: true,
    data: {
      activeManagers: managers?.count ?? 0,
      activePrimaries: primaries,
      isPrimary: auth.user.isPrimary,
      allPermissions: [...ALL_PERMISSIONS],
    },
  });
});

export default access;
