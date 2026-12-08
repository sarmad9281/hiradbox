import { Hono } from 'hono';
import type { Env, AuthContext } from '../types';
import { AppError, conflict, rateLimited, unauthorized, validationError } from '../../shared/errors';
import { hashPassword, validatePasswordPolicy, verifyPassword } from '../lib/password';
import { nowIso, uuid } from '../lib/util';
import {
  CSRF_HEADER,
  SESSION_COOKIE,
  clearSessionCookie,
  createSession,
  resolveSession,
  setSessionCookie,
  verifyCsrf,
} from '../lib/auth';
import { Validator, parseBody } from '../lib/validation';
import { writeAudit } from '../lib/db';
import { loadUserAccess, parseStoredPermissions, serializePermissions } from '../lib/access';
import { ALL_PERMISSIONS, effectivePermissions } from '../../shared/permissions';
import type { Role, SessionUser } from '../../shared/types';

type AppEnv = { Bindings: Env; Variables: { auth: AuthContext } };

const auth = new Hono<AppEnv>();

const LOGIN_WINDOW_MINUTES = 15;
const MAX_FAILED_ATTEMPTS_PER_USER = 5;
const MAX_FAILED_ATTEMPTS_PER_IP = 20;
const LOCK_MINUTES = 15;

function isSecureRequest(request: Request): boolean {
  const url = new URL(request.url);
  const forwarded = request.headers.get('x-forwarded-proto');
  if (forwarded === 'https') return true;
  return url.protocol === 'https:';
}

function clientIp(c: { req: { header: (name: string) => string | undefined } }): string | null {
  return c.req.header('cf-connecting-ip') ?? c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ?? null;
}

/** وضعیت راه‌اندازی اولیه: آیا هیچ کاربری وجود دارد؟ */
auth.get('/setup/status', async (c) => {
  const row = await c.env.DB.prepare('SELECT COUNT(*) AS count FROM users').first<{ count: number }>();
  return c.json({ ok: true, data: { setupRequired: (row?.count ?? 0) === 0 } });
});

/** ساخت اولین مدیر — فقط زمانی که جدول کاربران خالی است */
auth.post('/setup', async (c) => {
  const countRow = await c.env.DB.prepare('SELECT COUNT(*) AS count FROM users').first<{ count: number }>();
  if ((countRow?.count ?? 0) > 0) {
    throw conflict('راه‌اندازی اولیه قبلاً انجام شده است. از صفحه ورود استفاده کنید.');
  }

  const body = parseBody(await c.req.json().catch(() => null));
  const v = new Validator(body);
  const fullName = v.string('fullName', 'نام و نام خانوادگی', { required: true, min: 3, max: 100 });
  const username = v.string('username', 'نام کاربری', { required: true, min: 3, max: 40 });
  const password = v.string('password', 'رمز عبور', { required: true, min: 8, max: 200, trim: false });
  v.throwIfInvalid();

  if (!/^[a-zA-Z0-9_.-]+$/.test(username!)) {
    throw validationError('اطلاعات ارسالی معتبر نیست.', {
      username: 'نام کاربری فقط می‌تواند شامل حروف انگلیسی، عدد، نقطه، خط تیره و زیرخط باشد.',
    });
  }
  const policy = validatePasswordPolicy(password!);
  if (!policy.ok) {
    throw validationError('اطلاعات ارسالی معتبر نیست.', { password: policy.message ?? 'رمز عبور معتبر نیست.' });
  }

  const { hash, salt, iterations } = await hashPassword(password!);
  const id = uuid();
  const timestamp = nowIso();

  try {
    // شرط داخل همان INSERT از ساخت دو مدیر اولیه در درخواست‌های هم‌زمان جلوگیری می‌کند.
    const inserted = await c.env.DB.prepare(
      `INSERT INTO users (id, username, full_name, password_hash, password_salt, password_iterations,
                          role, is_primary, permissions, primary_set_at, active, created_at, updated_at)
       SELECT ?, ?, ?, ?, ?, ?, 'admin', 1, ?, ?, 1, ?, ?
       WHERE NOT EXISTS (SELECT 1 FROM users)`,
    )
      .bind(
        id,
        username!.toLowerCase(),
        fullName!,
        hash,
        salt,
        iterations,
        serializePermissions(ALL_PERMISSIONS),
        timestamp,
        timestamp,
        timestamp,
      )
      .run();
    if ((inserted.meta.changes ?? 0) !== 1) {
      throw conflict('راه‌اندازی اولیه قبلاً انجام شده است. از صفحه ورود استفاده کنید.');
    }
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw conflict('ساخت مدیر اولیه ناموفق بود. اگر کاربری از قبل ساخته شده، از صفحه ورود استفاده کنید.');
  }

  await writeAudit(c.env.DB, {
    actorId: id,
    actorName: fullName!,
    action: 'user.setup_primary',
    entityType: 'user',
    entityId: id,
    ip: clientIp(c),
  });

  const session = await createSession(c, id);
  await setSessionCookie(c, session.token, isSecureRequest(c.req.raw));
  const user: SessionUser = {
    id,
    username: username!.toLowerCase(),
    fullName: fullName!,
    role: 'admin',
    isPrimary: true,
    permissions: [...ALL_PERMISSIONS],
  };
  return c.json({ ok: true, data: { user, csrfToken: session.csrfToken } }, 201);
});

auth.post('/login', async (c) => {
  const body = parseBody(await c.req.json().catch(() => null));
  const v = new Validator(body);
  const username = v.string('username', 'نام کاربری', { required: true, max: 40 });
  const password = v.string('password', 'رمز عبور', { required: true, max: 200, trim: false });
  v.throwIfInvalid();

  const normalizedUsername = username!.toLowerCase();
  const ip = clientIp(c);
  const windowStart = new Date(Date.now() - LOGIN_WINDOW_MINUTES * 60 * 1000).toISOString();

  const recent = await c.env.DB.prepare(
    `SELECT
       SUM(CASE WHEN username = ? AND success = 0 THEN 1 ELSE 0 END) AS user_failures,
       SUM(CASE WHEN ip = ? AND success = 0 THEN 1 ELSE 0 END) AS ip_failures
     FROM login_attempts
     WHERE created_at > ? AND (username = ? OR ip = ?)`,
  )
    .bind(normalizedUsername, ip, windowStart, normalizedUsername, ip)
    .first<{ user_failures: number | null; ip_failures: number | null }>();

  const userFailures = recent?.user_failures ?? 0;
  const ipFailures = recent?.ip_failures ?? 0;
  if (ipFailures >= MAX_FAILED_ATTEMPTS_PER_IP) {
    throw rateLimited('تعداد تلاش‌های ناموفق از این اتصال زیاد است. چند دقیقه بعد دوباره تلاش کنید.');
  }

  const user = await c.env.DB.prepare('SELECT * FROM users WHERE username = ?')
    .bind(normalizedUsername)
    .first<{
      id: string;
      username: string;
      full_name: string;
      password_hash: string;
      password_salt: string;
      password_iterations: number;
      role: Role;
      is_primary: number;
      permissions: string | null;
      active: number;
      locked_until: string | null;
    }>();

  const recordFailure = async (reason: string) => {
    await c.env.DB.prepare(
      'INSERT INTO login_attempts (id, username, ip, success, created_at) VALUES (?, ?, ?, 0, ?)',
    )
      .bind(uuid(), normalizedUsername, ip, nowIso())
      .run();
    if (user) {
      await c.env.DB.prepare('UPDATE users SET failed_attempts = failed_attempts + 1, updated_at = ? WHERE id = ?')
        .bind(nowIso(), user.id)
        .run();
    }
    await writeAudit(c.env.DB, {
      actorId: user?.id ?? null,
      actorName: normalizedUsername,
      action: 'auth.login_failed',
      entityType: 'user',
      entityId: user?.id ?? null,
      details: { reason },
      ip,
    });
  };

  if (!user || user.active !== 1) {
    await recordFailure('user_not_found_or_inactive');
    throw unauthorized('نام کاربری یا رمز عبور نادرست است.');
  }

  if (user.locked_until && Date.parse(user.locked_until) > Date.now()) {
    await recordFailure('account_locked');
    throw rateLimited('حساب کاربری موقتاً قفل شده است. چند دقیقه بعد دوباره تلاش کنید.');
  }

  if (userFailures >= MAX_FAILED_ATTEMPTS_PER_USER) {
    const lockedUntil = new Date(Date.now() + LOCK_MINUTES * 60 * 1000).toISOString();
    await c.env.DB.prepare('UPDATE users SET locked_until = ?, updated_at = ? WHERE id = ?')
      .bind(lockedUntil, nowIso(), user.id)
      .run();
    await recordFailure('too_many_failures');
    throw rateLimited('تعداد تلاش‌های ناموفق زیاد است. حساب برای چند دقیقه قفل شد.');
  }

  const valid = await verifyPassword(password!, {
    hash: user.password_hash,
    salt: user.password_salt,
    iterations: user.password_iterations,
  });

  if (!valid) {
    await recordFailure('bad_password');
    throw unauthorized('نام کاربری یا رمز عبور نادرست است.');
  }

  await c.env.DB.prepare(
    'UPDATE users SET failed_attempts = 0, locked_until = NULL, last_login_at = ?, updated_at = ? WHERE id = ?',
  )
    .bind(nowIso(), nowIso(), user.id)
    .run();
  await c.env.DB.prepare('INSERT INTO login_attempts (id, username, ip, success, created_at) VALUES (?, ?, ?, 1, ?)')
    .bind(uuid(), normalizedUsername, ip, nowIso())
    .run();

  const session = await createSession(c, user.id);
  await setSessionCookie(c, session.token, isSecureRequest(c.req.raw));

  await writeAudit(c.env.DB, {
    actorId: user.id,
    actorName: user.full_name,
    action: 'auth.login',
    entityType: 'user',
    entityId: user.id,
    ip,
  });

  const isPrimary = user.is_primary === 1;
  const sessionUser: SessionUser = {
    id: user.id,
    username: user.username,
    fullName: user.full_name,
    role: user.role,
    isPrimary,
    permissions: isPrimary
      ? [...ALL_PERMISSIONS]
      : effectivePermissions({ role: user.role, isPrimary, permissions: parseStoredPermissions(user.permissions) }),
  };
  return c.json({ ok: true, data: { user: sessionUser, csrfToken: session.csrfToken } });
});

auth.post('/logout', async (c) => {
  const resolved = await resolveSession(c);
  if (resolved) {
    verifyCsrf(c, resolved.csrfToken);
    await c.env.DB.prepare('DELETE FROM sessions WHERE id = ?').bind(resolved.session.id).run();
    await writeAudit(c.env.DB, {
      actorId: resolved.user.id,
      actorName: resolved.user.fullName,
      action: 'auth.logout',
      entityType: 'session',
      entityId: resolved.session.id,
      ip: clientIp(c),
    });
  }
  await clearSessionCookie(c, isSecureRequest(c.req.raw));
  return c.json({ ok: true, data: { loggedOut: true } });
});

auth.get('/me', async (c) => {
  const resolved = await resolveSession(c);
  if (!resolved) throw unauthorized();
  const access = await loadUserAccess(c.env.DB, resolved.user.id);
  if (!access) throw unauthorized();
  const user: SessionUser = {
    ...resolved.user,
    isPrimary: access.isPrimary,
    permissions: access.permissions,
  };
  return c.json({
    ok: true,
    data: { user, csrfToken: resolved.csrfToken, setupRequired: false },
  });
});

/** تغییر رمز توسط خود کاربر */
auth.post('/change-password', async (c) => {
  const resolved = await resolveSession(c);
  if (!resolved) throw unauthorized();
  verifyCsrf(c, resolved.csrfToken);

  const body = parseBody(await c.req.json().catch(() => null));
  const v = new Validator(body);
  const currentPassword = v.string('currentPassword', 'رمز فعلی', { required: true, max: 200, trim: false });
  const newPassword = v.string('newPassword', 'رمز جدید', { required: true, min: 8, max: 200, trim: false });
  v.throwIfInvalid();

  const row = await c.env.DB.prepare('SELECT password_hash, password_salt, password_iterations FROM users WHERE id = ?')
    .bind(resolved.user.id)
    .first<{ password_hash: string; password_salt: string; password_iterations: number }>();
  if (!row) throw unauthorized();

  const valid = await verifyPassword(currentPassword!, {
    hash: row.password_hash,
    salt: row.password_salt,
    iterations: row.password_iterations,
  });
  if (!valid) {
    throw new AppError('VALIDATION_ERROR', 'اطلاعات ارسالی معتبر نیست.', 422, {
      currentPassword: 'رمز فعلی نادرست است.',
    });
  }

  const policy = validatePasswordPolicy(newPassword!);
  if (!policy.ok) {
    throw validationError('اطلاعات ارسالی معتبر نیست.', { newPassword: policy.message ?? 'رمز عبور معتبر نیست.' });
  }

  const { hash, salt, iterations } = await hashPassword(newPassword!);
  await c.env.DB.prepare(
    'UPDATE users SET password_hash = ?, password_salt = ?, password_iterations = ?, updated_at = ? WHERE id = ?',
  )
    .bind(hash, salt, iterations, nowIso(), resolved.user.id)
    .run();
  // سایر نشست‌های این کاربر باطل می‌شوند
  await c.env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND id <> ?')
    .bind(resolved.user.id, resolved.session.id)
    .run();

  await writeAudit(c.env.DB, {
    actorId: resolved.user.id,
    actorName: resolved.user.fullName,
    action: 'user.change_own_password',
    entityType: 'user',
    entityId: resolved.user.id,
    ip: clientIp(c),
  });

  return c.json({ ok: true, data: { updated: true } });
});

export { CSRF_HEADER, SESSION_COOKIE };
export default auth;
