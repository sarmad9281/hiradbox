<?php
/**
 * پورت کامل routes/users.ts — فهرست/جزئیات/ساخت/ویرایش/ابطال نشست کاربران
 * قواعد حساب اصلی و محدودیت مدیر عادی عیناً پیاده شده‌اند.
 */
declare(strict_types=1);

namespace HiradBox\Routes;

use HiradBox\App;
use HiradBox\AppError;
use HiradBox\Db;
use HiradBox\Http\Request;
use HiradBox\Http\Response;
use HiradBox\Http\Router;
use HiradBox\Security\Access;
use HiradBox\Security\Password;
use HiradBox\Support\Permissions;
use HiradBox\Support\Util;
use HiradBox\Support\Validation;

final class UserRoutes
{
    public static function register(Router $router): void
    {
        $router->get('/api/users', static fn (App $a, Request $r, array $p) => self::list($a));
        $router->get('/api/users/:id', static fn (App $a, Request $r, array $p) => self::get($a, $p));
        $router->post('/api/users', static fn (App $a, Request $r, array $p) => self::create($a, $r));
        $router->patch('/api/users/:id', static fn (App $a, Request $r, array $p) => self::patch($a, $r, $p));
        $router->post('/api/users/:id/revoke-sessions', static fn (App $a, Request $r, array $p) => self::revokeSessions($a, $r, $p));
    }

    /** خروجی محدود برای مدیری که فقط کارمندان را می‌بیند */
    private static function mapLimitedStaff(array $row): array
    {
        return [
            'id' => $row['id'],
            'username' => $row['username'],
            'fullName' => $row['full_name'],
            'role' => 'staff',
            'active' => (int) $row['active'] === 1,
            'createdAt' => $row['created_at'],
            'updatedAt' => $row['updated_at'],
        ];
    }

    /** خروجی کامل — معادل mapUser از db.ts */
    public static function mapUser(array $row): array
    {
        $isPrimary = (int) $row['is_primary'] === 1;
        $stored = Access::parseStoredPermissions($row['permissions'] ?? null);
        return [
            'id' => $row['id'],
            'username' => $row['username'],
            'fullName' => $row['full_name'],
            'role' => $row['role'],
            'isPrimary' => $isPrimary,
            // مثل mapUser منبع: حساب اصلی همه؛ بقیه همان مجوزهای ذخیره‌شده (بدون مؤثرسازی)
            'permissions' => $isPrimary ? Permissions::ALL : $stored,
            'active' => (int) $row['active'] === 1,
            'createdAt' => $row['created_at'],
            'updatedAt' => $row['updated_at'],
        ];
    }

    private static function auth(App $app): array
    {
        return Access::requirePermission($app->authContext ?? [], 'manage_users');
    }

    private static function loadTarget(App $app, string $id): array
    {
        $row = $app->db->first('SELECT * FROM users WHERE id = ?', [$id]);
        if ($row === null) {
            throw AppError::notFound('کاربر یافت نشد.');
        }
        return $row;
    }

    private static function assertCanTarget(array $auth, array $target): void
    {
        if (!empty($auth['user']['isPrimary'])) {
            return;
        }
        if ((int) $target['is_primary'] === 1 || $target['role'] === 'admin') {
            // برای جلوگیری از افشای وجود حساب اصلی، همان پاسخ «یافت نشد»
            throw AppError::notFound('کاربر یافت نشد.');
        }
    }

    private static function list(App $app): Response
    {
        $auth = self::auth($app);
        $rows = !empty($auth['user']['isPrimary'])
            ? $app->db->all('SELECT * FROM users ORDER BY is_primary DESC, created_at ASC')
            : $app->db->all("SELECT * FROM users WHERE role = 'staff' ORDER BY created_at ASC");

        $items = array_map(
            static fn (array $row): array => !empty($auth['user']['isPrimary']) ? self::mapUser($row) : self::mapLimitedStaff($row),
            $rows,
        );
        return Response::json([
            'ok' => true,
            'data' => $items,
            'meta' => [
                'scope' => !empty($auth['user']['isPrimary']) ? 'all' : 'staff-only',
                'canCreateAdmin' => !empty($auth['user']['isPrimary']),
                'canManageAdmins' => !empty($auth['user']['isPrimary']),
            ],
        ]);
    }

    private static function get(App $app, array $params): Response
    {
        $auth = self::auth($app);
        $target = self::loadTarget($app, (string) $params['id']);
        self::assertCanTarget($auth, $target);
        return Response::json([
            'ok' => true,
            'data' => !empty($auth['user']['isPrimary']) ? self::mapUser($target) : self::mapLimitedStaff($target),
        ]);
    }

    private static function create(App $app, Request $request): Response
    {
        $auth = self::auth($app);
        $body = Util::parseBody($request->json());
        $v = new Validation($body);
        $fullName = $v->string('fullName', 'نام و نام خانوادگی', ['required' => true, 'min' => 3, 'max' => 100]);
        $username = $v->string('username', 'نام کاربری', ['required' => true, 'min' => 3, 'max' => 40]);
        $password = $v->string('password', 'رمز عبور', ['required' => true, 'min' => 8, 'max' => 200, 'trim' => false]);
        $role = $v->enumValue('role', 'نقش', ['admin', 'staff'], ['required' => true]);
        $v->throwIfInvalid();

        if ($role === 'admin' && empty($auth['user']['isPrimary'])) {
            throw AppError::forbidden('ساخت کاربر مدیر فقط توسط حساب اصلی انجام می‌شود.');
        }
        if (preg_match('/^[a-zA-Z0-9_.-]+$/', (string) $username) !== 1) {
            throw AppError::validation('اطلاعات ارسالی معتبر نیست.', [
                'username' => 'نام کاربری فقط می‌تواند شامل حروف انگلیسی، عدد، نقطه، خط تیره و زیرخط باشد.',
            ]);
        }
        $policy = Password::validatePolicy((string) $password);
        if (!$policy['ok']) {
            throw AppError::validation('اطلاعات ارسالی معتبر نیست.', ['password' => $policy['message'] ?? 'رمز معتبر نیست.']);
        }

        $existing = $app->db->first('SELECT id FROM users WHERE username = ?', [strtolower((string) $username)]);
        if ($existing) {
            throw AppError::conflict('این نام کاربری قبلاً ثبت شده است.');
        }

        $hashed = Password::hash((string) $password);
        $id = Util::uuid();
        $timestamp = Util::nowIso();
        $initialPermissions = $role === 'admin'
            ? Permissions::serialize(Permissions::defaultAdmin())
            : Permissions::serialize(Permissions::STAFF);

        $app->db->run(
            'INSERT INTO users (id, username, full_name, password_hash, password_salt, password_iterations,
                                role, permissions, active, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)',
            $id,
            strtolower((string) $username),
            $fullName,
            $hashed['hash'],
            $hashed['salt'],
            $hashed['iterations'],
            $role,
            $initialPermissions,
            $timestamp,
            $timestamp,
        );

        Db::writeAudit($app->db, [
            'actorId' => $auth['user']['id'],
            'actorName' => $auth['user']['fullName'],
            'action' => 'user.create',
            'entityType' => 'user',
            'entityId' => $id,
            'details' => [
                'username' => strtolower((string) $username),
                'role' => $role,
                'createdByPrimary' => !empty($auth['user']['isPrimary']),
            ],
            'ip' => $request->header('cf-connecting-ip'),
        ]);

        $row = $app->db->first('SELECT * FROM users WHERE id = ?', [$id]);
        return Response::json([
            'ok' => true,
            'data' => !empty($auth['user']['isPrimary']) ? self::mapUser($row ?? []) : self::mapLimitedStaff($row ?? []),
        ], 201);
    }

    private static function patch(App $app, Request $request, array $params): Response
    {
        $auth = self::auth($app);
        $target = self::loadTarget($app, (string) $params['id']);
        self::assertCanTarget($auth, $target);

        $body = Util::parseBody($request->json());
        $v = new Validation($body);
        $fullName = $v->string('fullName', 'نام و نام خانوادگی', ['min' => 3, 'max' => 100]);
        $role = $v->enumValue('role', 'نقش', ['admin', 'staff']);
        $active = $v->boolean('active');
        $password = $v->string('password', 'رمز عبور', ['min' => 8, 'max' => 200, 'trim' => false]);
        $v->throwIfInvalid();

        if ($role !== null && $role !== $target['role'] && empty($auth['user']['isPrimary'])) {
            throw AppError::forbidden('تغییر نقش کاربران فقط توسط حساب اصلی انجام می‌شود.');
        }
        if ($password !== null && empty($auth['user']['isPrimary']) && $target['id'] !== $auth['user']['id']) {
            throw AppError::forbidden('تغییر رمز سایر کاربران فقط توسط حساب اصلی انجام می‌شود.');
        }

        $nextRole = $role ?? $target['role'];
        $nextActive = $active === null ? (int) $target['active'] === 1 : $active;

        if ((int) $target['is_primary'] === 1) {
            if (!$nextActive) {
                throw AppError::conflict('حساب اصلی را نمی‌توان غیرفعال کرد. برای جابه‌جایی، ابتدا حساب اصلی دیگری تعیین کنید.');
            }
            if ($nextRole !== 'admin') {
                throw AppError::conflict('نقش حساب اصلی قابل تغییر نیست.');
            }
            if ($target['id'] !== $auth['user']['id']) {
                throw AppError::forbidden('اطلاعات حساب اصلی فقط توسط خودش قابل تغییر است.');
            }
        }

        if ($target['role'] === 'admin' && $active === false && empty($auth['user']['isPrimary'])) {
            throw AppError::forbidden('غیرفعال‌کردن مدیران فقط توسط حساب اصلی انجام می‌شود.');
        }

        if ($target['id'] === $auth['user']['id'] && $active === false) {
            throw AppError::conflict('نمی‌توانید حساب کاربری خودتان را غیرفعال کنید.');
        }

        $updates = ['updated_at = ?'];
        $values = [Util::nowIso()];
        if ($fullName !== null) {
            $updates[] = 'full_name = ?';
            $values[] = $fullName;
        }
        if ($role !== null) {
            $updates[] = 'role = ?';
            $values[] = $role;
            $updates[] = 'permissions = ?';
            $values[] = Permissions::serialize($role === 'admin' ? Permissions::defaultAdmin() : Permissions::STAFF);
        }
        if ($active !== null) {
            $updates[] = 'active = ?';
            $values[] = $active ? 1 : 0;
        }

        $passwordReset = false;
        if ($password !== null) {
            $policy = Password::validatePolicy($password);
            if (!$policy['ok']) {
                throw AppError::validation('اطلاعات ارسالی معتبر نیست.', ['password' => $policy['message'] ?? 'رمز معتبر نیست.']);
            }
            $hashed = Password::hash($password);
            $updates[] = 'password_hash = ?';
            $values[] = $hashed['hash'];
            $updates[] = 'password_salt = ?';
            $values[] = $hashed['salt'];
            $updates[] = 'password_iterations = ?';
            $values[] = $hashed['iterations'];
            $passwordReset = true;
            $app->db->run('DELETE FROM sessions WHERE user_id = ?', [$target['id']]);
        }

        $values[] = $target['id'];
        $app->db->run('UPDATE users SET ' . implode(', ', $updates) . ' WHERE id = ?', $values);

        if ($active === false) {
            $app->db->run('DELETE FROM sessions WHERE user_id = ?', [$target['id']]);
        }

        $changes = [];
        if ($fullName !== null && $fullName !== $target['full_name']) {
            $changes['fullName'] = $fullName;
        }
        if ($role !== null && $role !== $target['role']) {
            $changes['role'] = $role;
        }
        if ($active !== null && ($active ? 1 : 0) !== (int) $target['active']) {
            $changes['active'] = $active;
        }
        if ($passwordReset) {
            $changes['passwordReset'] = true;
        }

        Db::writeAudit($app->db, [
            'actorId' => $auth['user']['id'],
            'actorName' => $auth['user']['fullName'],
            'action' => $passwordReset ? 'user.reset_password' : 'user.update',
            'entityType' => 'user',
            'entityId' => $target['id'],
            'details' => $changes,
            'ip' => $request->header('cf-connecting-ip'),
        ]);

        $updated = $app->db->first('SELECT * FROM users WHERE id = ?', [$target['id']]);
        return Response::json([
            'ok' => true,
            'data' => !empty($auth['user']['isPrimary']) ? self::mapUser($updated ?? []) : self::mapLimitedStaff($updated ?? []),
        ]);
    }

    private static function revokeSessions(App $app, Request $request, array $params): Response
    {
        $auth = self::auth($app);
        $target = self::loadTarget($app, (string) $params['id']);
        if (($target['role'] === 'admin' || (int) $target['is_primary'] === 1) && empty($auth['user']['isPrimary'])) {
            throw AppError::forbidden('ابطال نشست مدیران فقط توسط حساب اصلی انجام می‌شود.');
        }

        $result = $app->db->run(
            'DELETE FROM sessions WHERE user_id = ? AND id <> ?',
            [$target['id'], $auth['sessionId']],
        );

        Db::writeAudit($app->db, [
            'actorId' => $auth['user']['id'],
            'actorName' => $auth['user']['fullName'],
            'action' => 'user.revoke_sessions',
            'entityType' => 'user',
            'entityId' => $target['id'],
            'details' => ['username' => $target['username'], 'revoked' => $result['changes']],
            'ip' => $request->header('cf-connecting-ip'),
        ]);

        return Response::json(['ok' => true, 'data' => ['revoked' => $result['changes']]]);
    }
}
