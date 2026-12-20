<?php
/**
 * پورت کامل routes/access.ts — کنترل دسترسی حساب اصلی:
 * فهرست مدیران، واگذاری مجوز، جابه‌جایی حساب اصلی، وضعیت/ادعای حساب اصلی، خلاصه.
 * همهٔ پیام‌های خطا فارسی و عین منبع.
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

final class AccessRoutes
{
    public static function register(Router $router): void
    {
        $router->get('/api/access/managers', static fn (App $a, Request $r, array $p) => self::managers($a));
        $router->put('/api/access/managers/:id/permissions', static fn (App $a, Request $r, array $p) => self::updatePermissions($a, $r, $p));
        $router->post('/api/access/primary', static fn (App $a, Request $r, array $p) => self::transferPrimary($a, $r));
        $router->get('/api/access/status', static fn (App $a, Request $r, array $p) => self::status($a));
        $router->post('/api/access/claim', static fn (App $a, Request $r, array $p) => self::claim($a, $r));
        $router->get('/api/access/summary', static fn (App $a, Request $r, array $p) => self::summary($a));
    }

    private static function assertPrimary(App $app): array
    {
        return Access::requirePrimary($app->authContext ?? []);
    }

    private static function actorIp(Request $request): ?string
    {
        return AuthRoutes::clientIp($request);
    }

    private static function managers(App $app): Response
    {
        self::assertPrimary($app);
        $rows = $app->db->all("SELECT * FROM users WHERE role = 'admin' ORDER BY is_primary DESC, created_at ASC");
        $items = array_map([UserRoutes::class, 'mapUser'], $rows);
        $primaryUserId = null;
        foreach ($items as $item) {
            if (!empty($item['isPrimary'])) {
                $primaryUserId = $item['id'];
                break;
            }
        }
        return Response::json([
            'ok' => true,
            'data' => [
                'items' => $items,
                'primaryUserId' => $primaryUserId,
                'allPermissions' => Permissions::ALL,
            ],
        ]);
    }

    private static function updatePermissions(App $app, Request $request, array $params): Response
    {
        $auth = self::assertPrimary($app);
        $id = (string) $params['id'];
        $target = $app->db->first('SELECT * FROM users WHERE id = ?', [$id]);
        if (!$target) {
            throw AppError::notFound('کاربر یافت نشد.');
        }
        if ($target['role'] !== 'admin') {
            throw AppError::conflict('مجوزهای کنترل دسترسی فقط به مدیران داده می‌شود.');
        }
        if ((int) $target['is_primary'] === 1) {
            throw AppError::conflict('مجوزهای حساب اصلی ثابت است و قابل تغییر نیست.');
        }

        $body = Util::parseBody($request->json());
        $v = new Validation($body);
        $rawPermissions = $v->stringArray('permissions', 'فهرست مجوزها', ['max' => 40]);
        $v->throwIfInvalid();

        $values = $rawPermissions ?? [];
        foreach ($values as $value) {
            if (!Permissions::isKey($value)) {
                throw AppError::validation('اطلاعات ارسالی معتبر نیست.', [
                    'permissions' => 'فهرست مجوزها شامل مقدار ناشناخته است.',
                ]);
            }
        }

        $nextPermissions = Permissions::normalize($values);
        $before = Access::parseStoredPermissions($target['permissions'] ?? null);
        $granted = array_values(array_diff($nextPermissions, $before));
        $revoked = array_values(array_diff($before, $nextPermissions));

        $app->db->run(
            'UPDATE users SET permissions = ?, updated_at = ? WHERE id = ?',
            Permissions::serialize($nextPermissions),
            Util::nowIso(),
            $target['id'],
        );

        Db::writeAudit($app->db, [
            'actorId' => $auth['user']['id'],
            'actorName' => $auth['user']['fullName'],
            'action' => 'access.permissions_update',
            'entityType' => 'user',
            'entityId' => $target['id'],
            'details' => ['username' => $target['username'], 'granted' => $granted, 'revoked' => $revoked],
            'ip' => self::actorIp($request),
        ]);

        $updated = $app->db->first('SELECT * FROM users WHERE id = ?', [$target['id']]);
        return Response::json(['ok' => true, 'data' => UserRoutes::mapUser($updated ?? [])]);
    }

    private static function transferPrimary(App $app, Request $request): Response
    {
        $auth = self::assertPrimary($app);
        $body = Util::parseBody($request->json());
        $v = new Validation($body);
        $userId = $v->string('userId', 'کاربر', ['required' => true, 'max' => 64]);
        $password = $v->string('password', 'رمز عبور', ['required' => true, 'max' => 200, 'trim' => false]);
        $v->throwIfInvalid();

        $accepted = $v->boolean('acknowledged');
        if ($accepted !== true) {
            throw AppError::validation('اطلاعات ارسالی معتبر نیست.', [
                'acknowledged' => 'برای جابه‌جایی حساب اصلی باید تأیید کنید که دسترسی شما به کنترل دسترسی برداشته می‌شود.',
            ]);
        }

        $current = $app->db->first('SELECT * FROM users WHERE id = ?', [$auth['user']['id']]);
        if (!$current) {
            throw AppError::forbidden('حساب جاری یافت نشد.');
        }
        $valid = Password::verify((string) $password, [
            'hash' => (string) $current['password_hash'],
            'salt' => (string) $current['password_salt'],
            'iterations' => (int) $current['password_iterations'],
        ]);
        if (!$valid) {
            throw AppError::validation('اطلاعات ارسالی معتبر نیست.', ['password' => 'رمز عبور نادرست است.']);
        }
        if ($userId === $current['id']) {
            throw AppError::conflict('این حساب از قبل حساب اصلی است.');
        }
        $target = $app->db->first('SELECT * FROM users WHERE id = ?', [$userId]);
        if (!$target) {
            throw AppError::notFound('کاربر یافت نشد.');
        }
        if ((int) $target['active'] !== 1) {
            throw AppError::conflict('حساب غیرفعال را نمی‌توان حساب اصلی کرد.');
        }
        if ($target['role'] !== 'admin') {
            throw AppError::conflict('حساب اصلی باید نقش مدیر داشته باشد. ابتدا نقش کاربر را به مدیر تغییر دهید.');
        }
        $timestamp = Util::nowIso();
        // جابه‌جایی اتمی (batch منبع) — ستون permissions هیچ‌کدام تغییر نمی‌کند
        $app->db->tx(static function (Db $tx) use ($timestamp, $current, $target): void {
            $tx->run(
                'UPDATE users SET is_primary = 0, primary_set_at = NULL, updated_at = ? WHERE id = ? AND is_primary = 1',
                [$timestamp, $current['id']],
            );
            $tx->run(
                'UPDATE users SET is_primary = 1, primary_set_at = ?, updated_at = ? WHERE id = ?',
                [$timestamp, $timestamp, $target['id']],
            );
        });

        Db::writeAudit($app->db, [
            'actorId' => $auth['user']['id'],
            'actorName' => $auth['user']['fullName'],
            'action' => 'access.primary_transfer',
            'entityType' => 'user',
            'entityId' => $target['id'],
            'details' => ['fromUsername' => $current['username'], 'toUsername' => $target['username']],
            'ip' => self::actorIp($request),
        ]);

        $updated = $app->db->first('SELECT * FROM users WHERE id = ?', [$target['id']]);
        return Response::json([
            'ok' => true,
            'data' => ['user' => UserRoutes::mapUser($updated ?? []), 'previousPrimaryId' => $current['id']],
        ]);
    }

    /** فقط قدیمی‌ترین مدیر فعال (یا در نبود مدیر فعال، قدیمی‌ترین مدیر) می‌تواند ادعا کند */
    private static function mayClaim(App $app, array $user): bool
    {
        if ($user['role'] !== 'admin') {
            return false;
        }
        $oldest = $app->db->first(
            "SELECT id FROM users WHERE role = 'admin' AND active = 1 ORDER BY created_at ASC, id ASC LIMIT 1",
        );
        if (!$oldest) {
            $anyAdmin = $app->db->first(
                "SELECT id FROM users WHERE role = 'admin' ORDER BY created_at ASC, id ASC LIMIT 1",
            );
            if (!$anyAdmin) {
                return true;
            }
            return $anyAdmin['id'] === $user['id'];
        }
        return $oldest['id'] === $user['id'];
    }

    private static function status(App $app): Response
    {
        $auth = $app->authContext ?? [];
        $primaries = $app->access->countPrimaries();
        return Response::json([
            'ok' => true,
            'data' => [
                'primaryConfigured' => $primaries > 0,
                'isPrimary' => !empty($auth['user']['isPrimary']),
                'canClaim' => $primaries === 0 && self::mayClaim($app, $auth['user'] ?? []),
            ],
        ]);
    }

    private static function claim(App $app, Request $request): Response
    {
        $auth = $app->authContext ?? [];
        if (($auth['user']['role'] ?? '') !== 'admin') {
            throw AppError::forbidden('فقط مدیر می‌تواند حساب اصلی را تعیین کند.');
        }
        if ($app->access->countPrimaries() > 0) {
            throw AppError::conflict('حساب اصلی از قبل تعیین شده است.');
        }
        if (!self::mayClaim($app, $auth['user'])) {
            throw AppError::conflict('قدیمی‌ترین مدیر فعال این سامانه باید حساب اصلی را تعیین کند. لطفاً با آن حساب وارد شوید.');
        }

        $body = Util::parseBody($request->json());
        $v = new Validation($body);
        $password = $v->string('password', 'رمز عبور', ['required' => true, 'max' => 200, 'trim' => false]);
        $v->throwIfInvalid();

        $current = $app->db->first('SELECT * FROM users WHERE id = ?', [$auth['user']['id']]);
        if (!$current) {
            throw AppError::forbidden('حساب جاری یافت نشد.');
        }
        $valid = Password::verify((string) $password, [
            'hash' => (string) $current['password_hash'],
            'salt' => (string) $current['password_salt'],
            'iterations' => (int) $current['password_iterations'],
        ]);
        if (!$valid) {
            throw AppError::validation('اطلاعات ارسالی معتبر نیست.', ['password' => 'رمز عبور نادرست است.']);
        }

        $timestamp = Util::nowIso();
        // شرط is_primary = 0 و NOT EXISTS از تعیین دو حساب اصلی هم‌زمان جلوگیری می‌کند.
        // (زیرپرس همان جدول → مشتق مثل migration 0003 برای MariaDB)
        $result = $app->db->run(
            'UPDATE users SET is_primary = 1, primary_set_at = ?, updated_at = ?
              WHERE id = ? AND is_primary = 0
                AND NOT EXISTS (SELECT 1 FROM (SELECT id FROM users WHERE is_primary = 1 LIMIT 1) AS existing_primary)',
            [$timestamp, $timestamp, $auth['user']['id']],
        );
        if ($result['changes'] !== 1) {
            throw AppError::conflict('حساب اصلی از قبل تعیین شده است.');
        }

        Db::writeAudit($app->db, [
            'actorId' => $auth['user']['id'],
            'actorName' => $auth['user']['fullName'],
            'action' => 'access.primary_claim',
            'entityType' => 'user',
            'entityId' => $auth['user']['id'],
            'details' => ['username' => $current['username']],
            'ip' => self::actorIp($request),
        ]);

        $updated = $app->db->first('SELECT * FROM users WHERE id = ?', [$auth['user']['id']]);
        return Response::json(['ok' => true, 'data' => UserRoutes::mapUser($updated ?? [])]);
    }

    private static function summary(App $app): Response
    {
        $auth = self::assertPrimary($app);
        $managers = $app->db->first("SELECT COUNT(*) AS count FROM users WHERE role = 'admin' AND active = 1");
        $primaries = $app->access->countActivePrimaries();
        return Response::json([
            'ok' => true,
            'data' => [
                'activeManagers' => (int) ($managers['count'] ?? 0),
                'activePrimaries' => $primaries,
                'isPrimary' => !empty($auth['user']['isPrimary']),
                'allPermissions' => Permissions::ALL,
            ],
        ]);
    }
}
