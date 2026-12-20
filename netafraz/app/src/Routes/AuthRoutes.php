<?php
/**
 * پورت کامل routes/auth.ts — setup، login، logout، me، change-password
 * قفل ورود، audit و کوکی نشست دقیقاً مثل منبع.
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
use HiradBox\Security\SessionAuth;
use HiradBox\Support\Permissions;
use HiradBox\Support\Util;
use HiradBox\Support\Validation;

final class AuthRoutes
{
    private const LOGIN_WINDOW_MINUTES = 15;
    private const MAX_FAILED_ATTEMPTS_PER_USER = 5;
    private const MAX_FAILED_ATTEMPTS_PER_IP = 20;
    private const LOCK_MINUTES = 15;

    public static function register(Router $router): void
    {
        $router->get('/api/auth/setup/status', static fn (App $a, Request $r, array $p) => self::setupStatus($a));
        $router->post('/api/auth/setup', static fn (App $a, Request $r, array $p) => self::setup($a, $r));
        $router->post('/api/auth/login', static fn (App $a, Request $r, array $p) => self::login($a, $r));
        $router->post('/api/auth/logout', static fn (App $a, Request $r, array $p) => self::logout($a, $r));
        $router->get('/api/auth/me', static fn (App $a, Request $r, array $p) => self::me($a, $r));
        $router->post('/api/auth/change-password', static fn (App $a, Request $r, array $p) => self::changePassword($a, $r));
    }

    /** cf-connecting-ip ← x-forwarded-for ← null — مثل منبع */
    public static function clientIp(Request $request): ?string
    {
        $cf = $request->header('cf-connecting-ip');
        if ($cf !== null && $cf !== '') {
            return $cf;
        }
        $xff = $request->header('x-forwarded-for');
        if ($xff !== null && $xff !== '') {
            $first = trim(explode(',', $xff)[0]);
            return $first !== '' ? $first : null;
        }
        return null;
    }

    public static function isSecureRequest(Request $request): bool
    {
        if ($request->header('x-forwarded-proto') === 'https') {
            return true;
        }
        return !empty($request->server['HTTPS']) && $request->server['HTTPS'] !== 'off';
    }

    private static function setupStatus(App $app): Response
    {
        $row = $app->db->first('SELECT COUNT(*) AS count FROM users');
        return Response::json(['ok' => true, 'data' => ['setupRequired' => (int) ($row['count'] ?? 0) === 0]]);
    }

    private static function setup(App $app, Request $request): Response
    {
        $countRow = $app->db->first('SELECT COUNT(*) AS count FROM users');
        if ((int) ($countRow['count'] ?? 0) > 0) {
            throw AppError::conflict('راه‌اندازی اولیه قبلاً انجام شده است. از صفحه ورود استفاده کنید.');
        }

        $body = Util::parseBody($request->json());
        $v = new Validation($body);
        $fullName = $v->string('fullName', 'نام و نام خانوادگی', ['required' => true, 'min' => 3, 'max' => 100]);
        $username = $v->string('username', 'نام کاربری', ['required' => true, 'min' => 3, 'max' => 40]);
        $password = $v->string('password', 'رمز عبور', ['required' => true, 'min' => 8, 'max' => 200, 'trim' => false]);
        $v->throwIfInvalid();

        if (preg_match('/^[a-zA-Z0-9_.-]+$/', (string) $username) !== 1) {
            throw AppError::validation('اطلاعات ارسالی معتبر نیست.', [
                'username' => 'نام کاربری فقط می‌تواند شامل حروف انگلیسی، عدد، نقطه، خط تیره و زیرخط باشد.',
            ]);
        }
        $policy = Password::validatePolicy((string) $password);
        if (!$policy['ok']) {
            throw AppError::validation('اطلاعات ارسالی معتبر نیست.', [
                'password' => $policy['message'] ?? 'رمز عبور معتبر نیست.',
            ]);
        }

        $hashed = Password::hash((string) $password);
        $id = Util::uuid();
        $timestamp = Util::nowIso();

        try {
            $app->db->run(
                'INSERT INTO users (id, username, full_name, password_hash, password_salt, password_iterations,
                                   role, is_primary, permissions, primary_set_at, active, created_at, updated_at)
                 SELECT ?, ?, ?, ?, ?, ?, \'admin\', 1, ?, ?, 1, ?, ?
                 WHERE NOT EXISTS (SELECT 1 FROM users)',
                $id,
                strtolower((string) $username),
                $fullName,
                $hashed['hash'],
                $hashed['salt'],
                $hashed['iterations'],
                Permissions::serialize(Permissions::ALL),
                $timestamp,
                $timestamp,
                $timestamp,
            );
            // در MariaDB: INSERT ... SELECT WHERE NOT EXISTS همیشه یک سطر یا صفر می‌سازد
            $count = $app->db->first('SELECT COUNT(*) AS c FROM users WHERE id = ?', [$id]);
            if ((int) ($count['c'] ?? 0) !== 1) {
                throw AppError::conflict('راه‌اندازی اولیه قبلاً انجام شده است. از صفحه ورود استفاده کنید.');
            }
        } catch (AppError $e) {
            throw $e;
        } catch (\Throwable) {
            throw AppError::conflict('ساخت مدیر اولیه ناموفق بود. اگر کاربری از قبل ساخته شده، از صفحهٔ ورود استفاده کنید.');
        }

        Db::writeAudit($app->db, [
            'actorId' => $id,
            'actorName' => $fullName,
            'action' => 'user.setup_primary',
            'entityType' => 'user',
            'entityId' => $id,
            'ip' => self::clientIp($request),
        ]);

        $session = $app->auth->create($id, $request->header('user-agent'));
        $user = [
            'id' => $id,
            'username' => strtolower((string) $username),
            'fullName' => $fullName,
            'role' => 'admin',
            'isPrimary' => true,
            'permissions' => Permissions::ALL,
        ];
        $response = Response::json(
            ['ok' => true, 'data' => ['user' => $user, 'csrfToken' => $session['csrfToken']]],
            201,
        );
        return SessionAuth::attachCookie($response, $session['token'], self::isSecureRequest($request));
    }

    private static function login(App $app, Request $request): Response
    {
        $body = Util::parseBody($request->json());
        $v = new Validation($body);
        $username = $v->string('username', 'نام کاربری', ['required' => true, 'max' => 40]);
        $password = $v->string('password', 'رمز عبور', ['required' => true, 'max' => 200, 'trim' => false]);
        $v->throwIfInvalid();

        $normalized = strtolower((string) $username);
        $ip = self::clientIp($request);
        $windowStart = self::isoMinusMinutes(self::LOGIN_WINDOW_MINUTES);

        $recent = $app->db->first(
            'SELECT
               SUM(CASE WHEN username = ? AND success = 0 THEN 1 ELSE 0 END) AS user_failures,
               SUM(CASE WHEN ip = ? AND success = 0 THEN 1 ELSE 0 END) AS ip_failures
             FROM login_attempts
             WHERE created_at > ? AND (username = ? OR ip = ?)',
            [$normalized, $ip, $windowStart, $normalized, $ip],
        );
        $userFailures = (int) ($recent['user_failures'] ?? 0);
        $ipFailures = (int) ($recent['ip_failures'] ?? 0);

        if ($ipFailures >= self::MAX_FAILED_ATTEMPTS_PER_IP) {
            throw AppError::rateLimited('تعداد تلاش‌های ناموفق از این اتصال زیاد است. چند دقیقه بعد دوباره تلاش کنید.');
        }

        $user = $app->db->first('SELECT * FROM users WHERE username = ?', [$normalized]);

        $recordFailure = static function (string $reason) use ($app, $request, $normalized, $ip, $user): void {
            $app->db->run(
                'INSERT INTO login_attempts (id, username, ip, success, created_at) VALUES (?, ?, ?, 0, ?)',
                Util::uuid(),
                $normalized,
                $ip,
                Util::nowIso(),
            );
            if ($user) {
                $app->db->run(
                    'UPDATE users SET failed_attempts = failed_attempts + 1, updated_at = ? WHERE id = ?',
                    Util::nowIso(),
                    $user['id'],
                );
            }
            Db::writeAudit($app->db, [
                'actorId' => $user['id'] ?? null,
                'actorName' => $normalized,
                'action' => 'auth.login_failed',
                'entityType' => 'user',
                'entityId' => $user['id'] ?? null,
                'details' => ['reason' => $reason],
                'ip' => $ip,
            ]);
        };

        if (!$user || (int) $user['active'] !== 1) {
            $recordFailure('user_not_found_or_inactive');
            throw AppError::unauthorized('نام کاربری یا رمز عبور نادرست است.');
        }

        if (!empty($user['locked_until']) && self::isoToMs((string) $user['locked_until']) > self::isoToMs(Util::nowIso())) {
            $recordFailure('account_locked');
            throw AppError::rateLimited('حساب کاربری موقتاً قفل شده است. چند دقیقه بعد دوباره تلاش کنید.');
        }

        if ($userFailures >= self::MAX_FAILED_ATTEMPTS_PER_USER) {
            $lockedUntil = self::isoPlusMinutes(self::LOCK_MINUTES);
            $app->db->run(
                'UPDATE users SET locked_until = ?, updated_at = ? WHERE id = ?',
                $lockedUntil,
                Util::nowIso(),
                $user['id'],
            );
            $recordFailure('too_many_failures');
            throw AppError::rateLimited('تعداد تلاش‌های ناموفق زیاد است. حساب برای چند دقیقه قفل شد.');
        }

        $valid = Password::verify((string) $password, [
            'hash' => (string) $user['password_hash'],
            'salt' => (string) $user['password_salt'],
            'iterations' => (int) $user['password_iterations'],
        ]);
        if (!$valid) {
            $recordFailure('bad_password');
            throw AppError::unauthorized('نام کاربری یا رمز عبور نادرست است.');
        }

        $app->db->run(
            'UPDATE users SET failed_attempts = 0, locked_until = NULL, last_login_at = ?, updated_at = ? WHERE id = ?',
            Util::nowIso(),
            Util::nowIso(),
            $user['id'],
        );
        $app->db->run(
            'INSERT INTO login_attempts (id, username, ip, success, created_at) VALUES (?, ?, ?, 1, ?)',
            Util::uuid(),
            $normalized,
            $ip,
            Util::nowIso(),
        );

        $session = $app->auth->create((string) $user['id'], $request->header('user-agent'));

        Db::writeAudit($app->db, [
            'actorId' => $user['id'],
            'actorName' => $user['full_name'],
            'action' => 'auth.login',
            'entityType' => 'user',
            'entityId' => $user['id'],
            'ip' => $ip,
        ]);

        $isPrimary = (int) $user['is_primary'] === 1;
        $sessionUser = [
            'id' => $user['id'],
            'username' => $user['username'],
            'fullName' => $user['full_name'],
            'role' => $user['role'],
            'isPrimary' => $isPrimary,
            'permissions' => $isPrimary
                ? Permissions::ALL
                : Permissions::effective([
                    'role' => (string) $user['role'],
                    'isPrimary' => $isPrimary,
                    'permissions' => Access::parseStoredPermissions($user['permissions'] ?? null),
                ]),
        ];
        $response = Response::json(['ok' => true, 'data' => ['user' => $sessionUser, 'csrfToken' => $session['csrfToken']]]);
        return SessionAuth::attachCookie($response, $session['token'], self::isSecureRequest($request));
    }

    private static function logout(App $app, Request $request): Response
    {
        $resolved = $app->auth->resolve($request->cookie(SessionAuth::SESSION_COOKIE));
        if ($resolved !== null) {
            $app->auth->verifyCsrf($request->method, $request->header(SessionAuth::CSRF_HEADER), (string) $resolved['csrfToken']);
            $app->db->run('DELETE FROM sessions WHERE id = ?', [$resolved['session']['id']]);
            Db::writeAudit($app->db, [
                'actorId' => $resolved['user']['id'],
                'actorName' => $resolved['user']['fullName'],
                'action' => 'auth.logout',
                'entityType' => 'session',
                'entityId' => $resolved['session']['id'],
                'ip' => self::clientIp($request),
            ]);
        }
        $response = Response::json(['ok' => true, 'data' => ['loggedOut' => true]]);
        return SessionAuth::clearCookie($response, self::isSecureRequest($request));
    }

    private static function me(App $app, Request $request): Response
    {
        $resolved = $app->auth->resolve($request->cookie(SessionAuth::SESSION_COOKIE));
        if ($resolved === null) {
            throw AppError::unauthorized();
        }
        $access = $app->access->loadUserAccess((string) $resolved['user']['id']);
        if ($access === null) {
            throw AppError::unauthorized();
        }
        $user = $resolved['user'];
        $user['isPrimary'] = $access['isPrimary'];
        $user['permissions'] = $access['permissions'];
        return Response::json([
            'ok' => true,
            'data' => ['user' => $user, 'csrfToken' => $resolved['csrfToken'], 'setupRequired' => false],
        ]);
    }

    private static function changePassword(App $app, Request $request): Response
    {
        $resolved = $app->auth->resolve($request->cookie(SessionAuth::SESSION_COOKIE));
        if ($resolved === null) {
            throw AppError::unauthorized();
        }
        $app->auth->verifyCsrf($request->method, $request->header(SessionAuth::CSRF_HEADER), (string) $resolved['csrfToken']);

        $body = Util::parseBody($request->json());
        $v = new Validation($body);
        $currentPassword = $v->string('currentPassword', 'رمز فعلی', ['required' => true, 'max' => 200, 'trim' => false]);
        $newPassword = $v->string('newPassword', 'رمز جدید', ['required' => true, 'min' => 8, 'max' => 200, 'trim' => false]);
        $v->throwIfInvalid();

        $row = $app->db->first(
            'SELECT password_hash, password_salt, password_iterations FROM users WHERE id = ?',
            [$resolved['user']['id']],
        );
        if (!$row) {
            throw AppError::unauthorized();
        }
        $valid = Password::verify((string) $currentPassword, [
            'hash' => (string) $row['password_hash'],
            'salt' => (string) $row['password_salt'],
            'iterations' => (int) $row['password_iterations'],
        ]);
        if (!$valid) {
            throw AppError::validation('اطلاعات ارسالی معتبر نیست.', ['currentPassword' => 'رمز فعلی نادرست است.']);
        }
        $policy = Password::validatePolicy((string) $newPassword);
        if (!$policy['ok']) {
            throw AppError::validation('اطلاعات ارسالی معتبر نیست.', [
                'newPassword' => $policy['message'] ?? 'رمز عبور معتبر نیست.',
            ]);
        }

        $hashed = Password::hash((string) $newPassword);
        $app->db->run(
            'UPDATE users SET password_hash = ?, password_salt = ?, password_iterations = ?, updated_at = ? WHERE id = ?',
            $hashed['hash'],
            $hashed['salt'],
            $hashed['iterations'],
            Util::nowIso(),
            $resolved['user']['id'],
        );
        // سایر نشست‌های این کاربر باطل می‌شوند
        $app->db->run(
            'DELETE FROM sessions WHERE user_id = ? AND id <> ?',
            [$resolved['user']['id'], $resolved['session']['id']],
        );

        Db::writeAudit($app->db, [
            'actorId' => $resolved['user']['id'],
            'actorName' => $resolved['user']['fullName'],
            'action' => 'user.change_own_password',
            'entityType' => 'user',
            'entityId' => $resolved['user']['id'],
            'ip' => self::clientIp($request),
        ]);

        return Response::json(['ok' => true, 'data' => ['updated' => true]]);
    }

    // — کمک‌های زمانی: فقط از ISO stringهای همان قالب nowIso —
    public static function isoToMs(string $iso): int
    {
        $parsed = Util::jsDateToIso($iso);
        if ($parsed === null) {
            return 0;
        }
        $dt = \DateTimeImmutable::createFromFormat('!Y-m-d\\TH:i:s.v', substr($parsed, 0, -1), new \DateTimeZone('UTC'));
        if ($dt === false) {
            return 0;
        }
        return (int) $dt->format('U') * 1000 + (int) round(((int) $dt->format('u')) / 1000);
    }

    private static function isoMinusMinutes(int $minutes): string
    {
        return self::isoShift(-$minutes);
    }

    private static function isoPlusMinutes(int $minutes): string
    {
        return self::isoShift($minutes);
    }

    private static function isoShift(int $minutes): string
    {
        $now = new \DateTimeImmutable('now', new \DateTimeZone('UTC'));
        $now = $now->modify(($minutes >= 0 ? '+' : '') . $minutes . ' minutes');
        return $now->format('Y-m-d\\TH:i:s.') . sprintf('%03d', (int) ($now->format('u') / 1000)) . 'Z';
    }
}
