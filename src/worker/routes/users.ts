import { Hono } from 'hono';
import type { Env, AuthContext } from '../types';
import { conflict, forbidden, notFound, validationError } from '../../shared/errors';
import { hashPassword, validatePasswordPolicy } from '../lib/password';
import { nowIso, uuid } from '../lib/util';
import { Validator, parseBody } from '../lib/validation';
import { mapUser, writeAudit, type UserRowDb } from '../lib/db';
import { requirePermission, serializePermissions } from '../lib/access';
import { DEFAULT_ADMIN_PERMISSIONS } from '../../shared/permissions';
import type { Role } from '../../shared/types';

type AppEnv = { Bindings: Env; Variables: { auth: AuthContext } };

const users = new Hono<AppEnv>();

/** کنترل دسترسی این بخش: «مدیریت کاربران» */
function assertUserManager(c: { get: (key: 'auth') => AuthContext }): AuthContext {
  return requirePermission(c.get('auth'), 'users.manage');
}

async function countActiveAdmins(db: D1Database, excludeId?: string): Promise<number> {
  const row = await db
    .prepare(
      `SELECT COUNT(*) AS count FROM users WHERE role = 'admin' AND active = 1 ${excludeId ? 'AND id <> ?' : ''}`,
    )
    .bind(...(excludeId ? [excludeId] : []))
    .first<{ count: number }>();
  return row?.count ?? 0;
}

users.get('/', async (c) => {
  requirePermission(c.get('auth'), 'users.view');
  const rows = await c.env.DB.prepare('SELECT * FROM users ORDER BY created_at ASC').all<UserRowDb>();
  return c.json({ ok: true, data: (rows.results ?? []).map(mapUser) });
});

users.post('/', async (c) => {
  const auth = assertUserManager(c);
  const body = parseBody(await c.req.json().catch(() => null));
  const v = new Validator(body);
  const fullName = v.string('fullName', 'نام و نام خانوادگی', { required: true, min: 3, max: 100 });
  const username = v.string('username', 'نام کاربری', { required: true, min: 3, max: 40 });
  const password = v.string('password', 'رمز عبور', { required: true, min: 8, max: 200, trim: false });
  const role = v.enumValue<Role>('role', 'نقش', ['admin', 'staff'], { required: true });
  v.throwIfInvalid();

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
  // مدیر جدید بدون مجوزهای حساس (کنترل دسترسی و ویرایش تنظیمات) ساخته می‌شود
  const initialPermissions = role === 'admin' ? serializePermissions(DEFAULT_ADMIN_PERMISSIONS) : '[]';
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
    details: { username: username!.toLowerCase(), role },
    ip: c.req.header('cf-connecting-ip') ?? null,
  });

  const row = await c.env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(id).first<UserRowDb>();
  return c.json({ ok: true, data: mapUser(row!) }, 201);
});

users.patch('/:id', async (c) => {
  const auth = assertUserManager(c);
  const id = c.req.param('id');
  const target = await c.env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(id).first<UserRowDb>();
  if (!target) throw notFound('کاربر یافت نشد.');

  const body = parseBody(await c.req.json().catch(() => null));
  const v = new Validator(body);
  const fullName = v.string('fullName', 'نام و نام خانوادگی', { min: 3, max: 100 });
  const role = v.enumValue<Role>('role', 'نقش', ['admin', 'staff']);
  const active = v.boolean('active');
  const password = v.string('password', 'رمز عبور', { min: 8, max: 200, trim: false });
  v.throwIfInvalid();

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

  const isDemotingOrDeactivatingAdmin =
    target.role === 'admin' && target.active === 1 && (nextRole !== 'admin' || !nextActive);
  if (isDemotingOrDeactivatingAdmin) {
    const others = await countActiveAdmins(c.env.DB, target.id);
    if (others === 0) {
      throw conflict('غیرفعال‌کردن یا تغییر نقش آخرین مدیر فعال مجاز نیست.');
    }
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
  }
  if (active !== undefined) {
    updates.push('active = ?');
    values.push(active ? 1 : 0);
  }

  if (password !== undefined) {
    const policy = validatePasswordPolicy(password);
    if (!policy.ok) {
      throw validationError('اطلاعات ارسالی معتبر نیست.', { password: policy.message ?? 'رمز معتبر نیست.' });
    }
    const { hash, salt, iterations } = await hashPassword(password);
    updates.push('password_hash = ?', 'password_salt = ?', 'password_iterations = ?');
    values.push(hash, salt, iterations);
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
  if (password !== undefined) changes.passwordReset = true;

  await writeAudit(c.env.DB, {
    actorId: auth.user.id,
    actorName: auth.user.fullName,
    action: password !== undefined ? 'user.reset_password' : 'user.update',
    entityType: 'user',
    entityId: target.id,
    details: changes,
    ip: c.req.header('cf-connecting-ip') ?? null,
  });

  const updated = await c.env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(target.id).first<UserRowDb>();
  return c.json({ ok: true, data: mapUser(updated!) });
});

export default users;
