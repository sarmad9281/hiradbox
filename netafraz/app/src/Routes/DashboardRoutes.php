<?php
/**
 * پورت routes/dashboard.ts — داشبورد مجوزمحور:
 * هر بخش فقط با مجوز حوزهٔ خودش پر می‌شود؛ بقیه null یا آرایهٔ خالی.
 */
declare(strict_types=1);

namespace HiradBox\Routes;

use HiradBox\App;
use HiradBox\Http\Request;
use HiradBox\Http\Response;
use HiradBox\Http\Router;
use HiradBox\Support\Permissions;
use HiradBox\Support\Util;

final class DashboardRoutes
{
    public static function register(Router $router): void
    {
        $router->get('/api/dashboard', static fn (App $a, Request $r, array $p) => self::index($a));
    }

    private static function index(App $app): Response
    {
        $user = $app->authContext['user'] ?? [];
        $canViewQuotes = Permissions::has($user, 'view_quotes');
        $canViewCustomers = Permissions::has($user, 'view_customers');
        $canViewRates = Permissions::has($user, 'view_rates');

        // مرز روز/ماه مثل منبع: از UTC امروز (Date.UTC)
        $now = new \DateTimeImmutable('now', new \DateTimeZone('UTC'));
        $startOfToday = sprintf(
            '%s-%s-%sT00:00:00.000Z',
            $now->format('Y'),
            $now->format('m'),
            $now->format('d'),
        );
        $startOfMonth = sprintf('%s-%s-01T00:00:00.000Z', $now->format('Y'), $now->format('m'));

        // فقط پرس‌وجوهای مجاز اجرا می‌شوند
        $todayCount = $canViewQuotes
            ? (int) ($app->db->first(
                "SELECT COUNT(*) AS count FROM quotes WHERE created_at >= ? AND status <> 'cancelled'",
                [$startOfToday],
            )['count'] ?? 0)
            : null;
        $monthCount = $canViewQuotes
            ? (int) ($app->db->first(
                "SELECT COUNT(*) AS count FROM quotes WHERE created_at >= ? AND status <> 'cancelled'",
                [$startOfMonth],
            )['count'] ?? 0)
            : null;
        $customersCount = $canViewCustomers
            ? (int) ($app->db->first('SELECT COUNT(*) AS count FROM customers')['count'] ?? 0)
            : null;
        $boardCount = $canViewRates
            ? (int) ($app->db->first('SELECT COUNT(*) AS count FROM board_rates WHERE active = 1')['count'] ?? 0)
            : null;
        $coverCount = $canViewRates
            ? (int) ($app->db->first('SELECT COUNT(*) AS count FROM cover_rates WHERE active = 1')['count'] ?? 0)
            : null;
        $recentRows = $canViewQuotes
            ? $app->db->all(\HiradBox\Support\QuoteSelect::SQL . ' ORDER BY q.created_at DESC LIMIT 6')
            : [];

        $warnings = [];
        if ($canViewRates) {
            if ($boardCount === 0) {
                $warnings[] = 'هیچ نرخ مقوای فعالی ثبت نشده است. برای ثبت استعلام ابتدا نرخ مقوا ثبت کنید.';
            }
            if ($coverCount === 0) {
                $warnings[] = 'هیچ نرخ روکش فعالی ثبت نشده است. برای ثبت استعلام ابتدا نرخ روکش ثبت کنید.';
            }
        }

        $recent = [];
        foreach ($recentRows as $row) {
            $recent[] = [
                'id' => $row['id'],
                'number' => $row['number'],
                'status' => $row['status'],
                'customerId' => $row['customer_id'],
                'customerName' => $row['customer_name'],
                'customerPhone' => $row['customer_phone'],
                'quantity' => $row['quantity'],
                'finalTotalToman' => $row['final_total_toman'],
                'createdAt' => $row['created_at'],
                'updatedAt' => $row['updated_at'],
                'finalizedAt' => $row['finalized_at'],
            ];
        }

        return Response::json([
            'ok' => true,
            'data' => [
                'todayQuotes' => $canViewQuotes ? $todayCount : null,
                'monthQuotes' => $canViewQuotes ? $monthCount : null,
                'totalCustomers' => $canViewCustomers ? $customersCount : null,
                'activeBoardRates' => $canViewRates ? $boardCount : null,
                'activeCoverRates' => $canViewRates ? $coverCount : null,
                'recentQuotes' => $canViewQuotes ? $recent : [],
                'warnings' => $warnings,
            ],
        ]);
    }
}
