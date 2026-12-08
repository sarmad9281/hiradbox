import { Hono } from 'hono';
import type { Env, AuthContext } from '../types';
import { conflict, forbidden, notFound, validationError } from '../../shared/errors';
import { hashPassword, validatePasswordPolicy } from '../lib/password';
import { nowIso, uuid } from '../lib/util';
import { Validator, parseBody } from '../lib/validation';
import { mapUser, writeAudit, type UserRowDb } from '../lib/db';
import { requirePermission, serializePermissions } from '../lib/access';
import { ALL_PERMISSIONS, DEFAULT_ADMIN_PERMISSIONS, STAFF_PERMISSIONS } from '../../shared/permissions';
import type { Role } from '../../shared/types';

type AppEnv = { Bindings: Env; Variables: { auth: AuthContext } };

const users = new Hono<AppEnv>();

/** خروجی محدود برای مدیری که فقط کارمندان را می‌بیند: بدون اطلاعات حساب اصلی و مجوزها. */
function mapLimitedStaff(row: UserRowDb) {
  return {
    id: row.id,
    username: row.username,
    fullName: row.full_name,
    role: 'staff' as const,
    active: row.active === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function loadTarget(db: D1Database, id: string): Promise<UserRowDb> {
  const row = await db.prepare('SELECT * FROM users WHERE id = ?').bind(id).first<UserRowDb>();
  if (!row) throw notFound('کاربر یافت نشد.');
  return row;
}

/**
 * قاعده دسترسی به یک کاربر مشخص.
 * مدیر معمولی فقط به کارمندها دسترسی دارد؛ مدیر و حساب اصلی برای او وجود ندارند.
 */
function assertCanTarget(auth: AuthContext, target: UserRowDb): void {
  if (auth.user.isPrimary) return;
  if (target.is_primary === 1 || target.role === 'admin') {
    // برای جلوگیری از افشای وجود حساب اصلی، همان پاسخ «یافت نشد» برگردانده می‌شود
    throw notFound('کاربر یافت نشد.');
  }
}

users.get('/', async (c) => {
  const auth = requirePermission(c.get('auth'), 'manage_users');
  const rows = auth.user.isPrimary
    ? await c.env.DB.prepare('SELECT * FROM users ORDER BY is_primary DESC, created_at ASC').all<UserRowDb>()
    : await c.env.DB.prepare("SELECT * FROM users WHERE role = 'staff' ORDER BY created_at ASC").all<UserRowDb>();

  const items = (rows.results ?? []).map((row) => (auth.user.isPrimary ? mapUser(row) : mapLimitedStaff(row)));
  return c.json({
    ok: true,
    data: items,
    meta: {
      scope: auth.user.isPrimary ? 'all' : 'staff-only',
      // فقط حساب اصلی می‌تواند حساب اصلی تعیین کند
      canCreateAdmin: auth.user.isPrimary,
      canManageAdmins: auth.user.isPrimary,
    },
  });
});

users.get('/:id', async (c) => {
  const auth = requirePermission(c.get('auth'), 'manage_users');
  const target = await loadTarget(c.env.DB, c.req.param('id'));
  assertCanTarget(auth, target);
  return c.json({ ok: true, data: auth.user.isPrimary ? mapUser(target) : mapLimitedStaff(target) });
});

users.post('/', async (c) => {
  const auth = requirePermission(c.get('auth'), 'manage_users');
  const body = parseBody(await c.req.json().catch(() => null));
  const v = new Validator(body);
  const fullName = v.string('fullName', 'نام و نام خانوادگی', { required: true, min: 3, max: 100 });
  const username = v.string('username', 'نام کاربری', { required: true, min: 3, max: 40 });
  const password = v.string('password', 'رمز عبور', { required: true, min: 8, max: 200, trim: false });
  const role = v.enumValue<Role>('role', 'نقش', ['admin', 'staff'], { required: true });
  v.throwIfInvalid();

  // فقط حساب اصلی می‌تواند مدیر بسازد
  if (role === 'admin' && !auth.user.isPrimary) {
    throw forbidden('ساخت کاربر مدیر فقط توسط حساب اصلی انجام می‌شود.');
  }

  if (!/^[a-zA-Z0-9_.-]+$/.test(username!)) {
    throw validationError('اطلاعات ارسالی معتبر نیست.', {
      username: 'نام کاربری فقط می‌تواند شامل حروف انگلیسی، عدد، نقطه، خط تیره و زیرخط باشد.',
    });
  }
  const policy = validatePasswordPolicy(password!);
  if (!policy.ok) {
    throw validationError('اطلاعات ارسالی معتبر نیست.', { password: policy.message ?? 'رمز معتبر نیست.' });
  }

  const existing = await c.env.DB.prepare('SELECT id FROM users WHERE username = ?')
    .bind(username!.toLowerCase())
    .first<{ id: string }>();
  if (existing) {
    throw conflict('این نام کاربری قبلاً ثبت شده است.');
  }

  const { hash, salt, iterations } = await hashPassword(password!);
  const id = uuid();
  const timestamp = nowIso();
  const initialPermissions =
    role === 'admin' ? serializePermissions(DEFAULT_ADMIN_PERMISSIONS) : serializePermissions(STAFF_PERMISSIONS);

  await c.env.DB.prepare(
    `INSERT INTO users (id, username, full_name, password_hash, password_salt, password_iterations,
                        role, permissions, active, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
  )
    .bind(
      id,
      username!.toLowerCase(),
      fullName!,
      hash,
      salt,
      iterations,
      role!,
      initialPermissions,
      timestamp,
      timestamp,
    )
    .run();

  await writeAudit(c.env.DB, {
    actorId: auth.user.id,
    actorName: auth.user.fullName,
    action: 'user.create',
    entityType: 'user',
    entityId: id,
    details: { username: username!.toLowerCase(), role, createdByPrimary: auth.user.isPrimary },
    ip: c.req.header('cf-connecting-ip') ?? null,
  });

  const row = await c.env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(id).first<UserRowDb>();
  return c.json({ ok: true, data: auth.user.isPrimary ? mapUser(row!) : mapLimitedStaff(row!) }, 201);
});

users.patch('/:id', async (c) => {
  const auth = requirePermission(c.get('auth'), 'manage_users');
  const target = await loadTarget(c.env.DB, c.req.param('id'));
  assertCanTarget(auth, target);

  const body = parseBody(await c.req.json().catch(() => null));
  const v = new Validator(body);
  const fullName = v.string('fullName', 'نام و نام خانوادگی', { min: 3, max: 100 });
  const role = v.enumValue<Role>('role', 'نقش', ['admin', 'staff']);
  const active = v.boolean('active');
  const password = v.string('password', 'رمز عبور', { min: 8, max: 200, trim: false });
  v.throwIfInvalid();

  // تغییر نقش فقط برای حساب اصلی مجاز است
  if (role !== undefined && role !== target.role) {
    if (!auth.user.isPrimary) {
      throw forbidden('تغییر نقش کاربران فقط توسط حساب اصلی انجام می‌شود.');
    }
  }
  // مدیر عادی نمی‌تواند رمز دیگری را عوض کند؛ فقط حساب اصلی این کار را می‌کند
  if (password !== undefined && !auth.user.isPrimary && target.id !== auth.user.id) {
    throw forbidden('تغییر رمز سایر کاربران فقط توسط حساب اصلی انجام می‌شود.');
  }

  const nextRole = role ?? target.role;
  const nextActive = active === undefined ? target.active === 1 : active;

  // قواعد حساب اصلی: نه غیرفعال می‌شود، نه نقشش عوض می‌شود، نه توسط مدیر دیگری تغییر می‌کند
  if (target.is_primary === 1) {
    if (!nextActive) {
      throw conflict('حساب اصلی را نمی‌توان غیرفعال کرد. برای جابه‌جایی، ابتدا حساب اصلی دیگری تعیین کنید.');
    }
    if (nextRole !== 'admin') {
      throw conflict('نقش حساب اصلی قابل تغییر نیست.');
    }
    if (target.id !== auth.user.id) {
      throw forbidden('اطلاعات حساب اصلی فقط توسط خودش قابل تغییر است.');
    }
  }

  // غیرفعال‌کردن حساب‌های مدیر فقط توسط حساب اصلی
  if (target.role === 'admin' && active === false && !auth.user.isPrimary) {
    throw forbidden('غیرفعال‌کردن مدیران فقط توسط حساب اصلی انجام می‌شود.');
  }

  if (target.id === auth.user.id && !nextActive) {
    throw conflict('نمی‌توانید حساب کاربری خودتان را غیرفعال کنید.');
  }

  const updates: string[] = ['updated_at = ?'];
  const values: (string | number)[] = [nowIso()];
  if (fullName !== undefined) {
    updates.push('full_name = ?');
    values.push(fullName);
  }
  if (role !== undefined) {
    updates.push('role = ?');
    values.push(role);
    // با تغییر نقش، مجوزهای پیش‌فرض همان نقش اعمال می‌شود
    updates.push('permissions = ?');
    values.push(serializePermissions(role === 'admin' ? DEFAULT_ADMIN_PERMISSIONS : STAFF_PERMISSIONS));
  }
  if (active !== undefined) {
    updates.push('active = ?');
    values.push(active ? 1 : 0);
  }

  let passwordReset = false;
  if (password !== undefined) {
    const policy = validatePasswordPolicy(password);
    if (!policy.ok) {
      throw validationError('اطلاعات ارسالی معتبر نیست.', { password: policy.message ?? 'رمز معتبر نیست.' });
    }
    const { hash, salt, iterations } = await hashPassword(password);
    updates.push('password_hash = ?', 'password_salt = ?', 'password_iterations = ?');
    values.push(hash, salt, iterations);
    passwordReset = true;
    // نشست‌های کاربر هدف باطل می‌شوند
    await c.env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(target.id).run();
  }

  values.push(target.id);
  await c.env.DB.prepare(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`).bind(...values).run();

  if (active === false) {
    await c.env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(target.id).run();
  }

  const changes: Record<string, unknown> = {};
  if (fullName !== undefined && fullName !== target.full_name) changes.fullName = fullName;
  if (role !== undefined && role !== target.role) changes.role = role;
  if (active !== undefined && (active ? 1 : 0) !== target.active) changes.active = active;
  if (passwordReset) changes.passwordReset = true;

  await writeAudit(c.env.DB, {
    actorId: auth.user.id,
    actorName: auth.user.fullName,
    action: passwordReset ? 'user.reset_password' : 'user.update',
    entityType: 'user',
    entityId: target.id,
    details: changes,
    ip: c.req.header('cf-connecting-ip') ?? null,
  });

  const updated = await c.env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(target.id).first<UserRowDb>();
  return c.json({ ok: true, data: auth.user.isPrimary ? mapUser(updated!) : mapLimitedStaff(updated!) });
});

users.post('/:id/revoke-sessions', async (c) => {
  const auth = requirePermission(c.get('auth'), 'manage_users');
  const target = await loadTarget(c.env.DB, c.req.param('id'));
  // فقط حساب اصلی می‌تواند نشست مدیران/حساب اصلی را باطل کند
  if ((target.role === 'admin' || target.is_primary === 1) && !auth.user.isPrimary) {
    throw forbidden('ابطال نشست مدیران فقط توسط حساب اصلی انجام می‌شود.');
  }

  const result = await c.env.DB.prepare("DELETE FROM sessions WHERE user_id = ? AND id <> ?")
    .bind(target.id, auth.sessionId)
    .run();

  await writeAudit(c.env.DB, {
    actorId: auth.user.id,
    actorName: auth.user.fullName,
    action: 'user.revoke_sessions',
    entityType: 'user',
    entityId: target.id,
    details: { username: target.username, revoked: result.meta.changes ?? 0 },
    ip: c.req.header('cf-connecting-ip') ?? null,
  });

  return c.json({ ok: true, data: { revoked: result.meta.changes ?? 0 } });
});

export { ALL_PERMISSIONS };
export default users;
