<?php
/**
 * نقطهٔ ورود همهٔ درخواست‌های API.
 * public_html/api.php فقط همین فایل را require می‌کند؛ هیچ منطقی در webroot نیست.
 *
 * جریان (همان ترتیب src/worker/index.ts):
 *   هدرهای امنیتی → بررسی Origin → روت عمومی/محافظت‌شده → مجوزها → CSRF → handler
 */
declare(strict_types=1);

namespace HiradBox;

spl_autoload_register(static function (string $class): void {
    if (!str_starts_with($class, 'HiradBox\\')) {
        return;
    }
    $relative = substr($class, strlen('HiradBox\\'));
    $path = __DIR__ . '/' . str_replace('\\', '/', $relative) . '.php';
    if (is_file($path)) {
        require $path;
    }
});

// فایل‌هایی که نامشان با کلاس یکی نیست (AppError + توابع خطای سراسری)
require_once __DIR__ . '/Errors.php';

use HiradBox\Http\Request;
use HiradBox\Http\Response;
use HiradBox\Http\Router;
use HiradBox\Security\Access;
use HiradBox\Security\SessionAuth;
use HiradBox\Support\Util;

final class App
{
    public readonly Db $db;
    public readonly SessionAuth $auth;
    public readonly Access $access;
    public readonly array $config;
    public readonly string $environment;
    /** @var array<string,mixed>|null */
    public ?array $authContext = null;
    public readonly string $clientIp;

    public function __construct(array $config, Db $db, string $clientIp)
    {
        $this->config = $config;
        $this->db = $db;
        $this->environment = $config['environment'] ?? 'production';
        $this->auth = new SessionAuth($db, (string) $config['sessionSecret']);
        $this->access = new Access($db);
        $this->clientIp = $clientIp;
    }
}

/** هدرهای امنیتی سراسری — معادل SECURITY_HEADERS منبع */
function securityHeaders(): array
{
    return [
        'X-Content-Type-Options' => 'nosniff',
        'X-Frame-Options' => 'DENY',
        'Referrer-Policy' => 'strict-origin-when-cross-origin',
        'Permissions-Policy' => 'camera=(), microphone=(), geolocation=()',
        'Strict-Transport-Security' => 'max-age=31536000; includeSubDomains',
    ];
}

/** پاک‌سازی هدرهای حساس از لاگ‌های خطا — معادل safeErrorLog */
function safeErrorLog(\Throwable $error): string
{
    if ($error instanceof AppError) {
        return $error->safeLog();
    }
    return $error::class . ': ' . $error->getMessage();
}

function loadConfig(): array
{
    $local = dirname(__DIR__) . '/config/config.local.php';
    if (!is_file($local)) {
        // بدون config محلی: فقط health بدون DB باید کار کند؛ بقیه INTERNAL می‌دهند.
        return [
            'db' => null,
            'sessionSecret' => str_repeat('0', 32),
            'environment' => 'development',
            'uploadsPath' => dirname(__DIR__) . '/uploads',
            'varPath' => dirname(__DIR__) . '/var',
        ];
    }
    $config = require $local;
    if (!is_array($config)) {
        throw new \RuntimeException('config.local.php باید آرایه برگرداند.');
    }
    return $config;
}

function clientIpFromServer(array $server): string
{
    $xff = $server['HTTP_X_FORWARDED_FOR'] ?? '';
    if (is_string($xff) && $xff !== '') {
        $first = trim(explode(',', $xff)[0]);
        if ($first !== '') {
            return $first;
        }
    }
    return (string) ($server['REMOTE_ADDR'] ?? '');
}

/** ساخت روتر با همهٔ خانواده‌های مسیر (TODO نهایی: ثبت مستقیم بدون class_exists وقتی همه نوشته شدند) */
function buildRouter(): Router
{
    $router = new Router();
    $families = [
        Routes\HealthRoutes::class,
        Routes\AuthRoutes::class,
        Routes\UserRoutes::class,
        Routes\AccessRoutes::class,
        Routes\CustomerRoutes::class,
        Routes\RateRoutes::class,
        Routes\SettingsRoutes::class,
        Routes\QuoteRoutes::class,
        Routes\DashboardRoutes::class,
        Routes\ProjectProgressRoutes::class,
        Routes\AuditRoutes::class,
    ];
    foreach ($families as $class) {
        if (class_exists($class)) {
            $class::register($router);
        }
    }
    return $router;
}

/** بررسی Origin برای متدهای ناامن — معادل middleware اول منبع */
function verifyOrigin(Request $request): void
{
    if ($request->isSafeMethod()) {
        return;
    }
    $origin = $request->header('origin');
    if ($origin === null || $origin === '') {
        return;
    }
    $allowedHosts = [];
    $hostHeader = $request->header('host');
    if ($hostHeader !== null && $hostHeader !== '') {
        $allowedHosts[] = $hostHeader;
    }
    $forwardedHost = $request->header('x-forwarded-host');
    if ($forwardedHost !== null && $forwardedHost !== '') {
        $allowedHosts[] = trim(explode(',', $forwardedHost)[0]);
    }
    $originHost = parse_url($origin, PHP_URL_HOST);
    if ($originHost === false || $originHost === null || $originHost === '') {
        throw forbidden('درخواست از منبع نامعتبر رد شد.');
    }
    // URL.host شامل port است؛ parse_url host بدون port — با Host header (که port دارد) تطبیق می‌دهیم
    $originPort = parse_url($origin, PHP_URL_PORT);
    $originAuthority = $originHost . ($originPort !== null && $originPort !== false ? ':' . $originPort : '');
    foreach ($allowedHosts as $allowed) {
        if (strcasecmp($allowed, $originAuthority) === 0 || strcasecmp($allowed, $originHost) === 0) {
            return;
        }
    }
    throw forbidden('درخواست از منبع نامعتبر رد شد.');
}

/** پیشوندهای محافظت‌شده — همان PROTECTED_PREFIXES منبع */
const PROTECTED_PREFIXES = [
    '/api/users',
    '/api/access',
    '/api/customers',
    '/api/rates',
    '/api/settings',
    '/api/quotes',
    '/api/dashboard',
    '/api/project-progress',
    '/api/audit',
    '/api/auth/me',
    '/api/auth/logout',
    '/api/auth/change-password',
];

function requiresAuth(string $path): bool
{
    foreach (PROTECTED_PREFIXES as $prefix) {
        if ($path === $prefix || str_starts_with($path, $prefix . '/')) {
            return true;
        }
    }
    return false;
}

/**
 * اجرای کامل یک درخواست — برای فرانت‌کنترل و تست‌ها.
 * @param array<string,string> $headers هدرها با کلید کوچک‌حروف
 */
function handleRequest(Request $request, array $server, array $cookies): Response
{
    $config = loadConfig();

    try {
        //۲) بررسی Origin (پیش از هر route، مثل منبع)
        verifyOrigin($request);

        $db = null;
        if (($config['db'] ?? null) !== null) {
            $db = Db::fromConfig($config['db']);
        }
        $app = new App($config, $db ?? placeholderDb(), clientIpFromServer($server));

        $router = buildRouter();
        $match = $router->match($request->method, $request->path);

        if ($match === null) {
            if (str_starts_with($request->path, '/api')) {
                $response = notFoundResponse();
            } else {
                $response = Response::text('Not found', 404);
            }
        } else {
            //۳) پروکسی protected: نشست + مجوز + CSRF
            if (requiresAuth($request->path)) {
                $resolved = $app->auth->resolve($cookies[SessionAuth::SESSION_COOKIE] ?? null);
                if ($resolved === null) {
                    throw unauthorized();
                }
                $access = $app->access->loadUserAccess((string) $resolved['user']['id']);
                if ($access === null) {
                    throw unauthorized();
                }
                $auth = Access::withAccess([
                    'user' => $resolved['user'],
                    'sessionId' => $resolved['session']['id'],
                    'csrfToken' => $resolved['csrfToken'],
                ], $access);

                if ($request->path === '/api/settings' || str_starts_with($request->path, '/api/settings/')) {
                    if ($request->method !== 'GET') {
                        Access::requirePermission($auth, 'manage_settings');
                    }
                }
                if ($request->path === '/api/audit' || str_starts_with($request->path, '/api/audit/')) {
                    Access::requirePermission($auth, 'view_audit');
                }

                $app->authContext = $auth;
                $app->auth->verifyCsrf(
                    $request->method,
                    $request->header(SessionAuth::CSRF_HEADER),
                    (string) $auth['csrfToken'],
                );
            }

            $handler = $match['handler'];
            $result = $handler($app, $request, $match['params']);
            $response = $result instanceof Response ? $result : Response::json($result);
        }
    } catch (AppError $e) {
        $body = ['ok' => false, 'error' => ['code' => $e->errorCode, 'message' => $e->getMessage()]];
        if ($e->fields !== null) {
            $body['error']['fields'] = $e->fields;
        }
        $response = Response::json($body, $e->status);
    } catch (\Throwable $e) {
        // خطاهای پیش‌بینی‌نشده: فقط در لاگ سرور، بدون دادهٔ حساس
        $logPath = ($config['varPath'] ?? dirname(__DIR__) . '/var') . '/logs/app.log';
        @mkdir(dirname($logPath), 0770, true);
        @file_put_contents(
            $logPath,
            '[' . Util::nowIso() . '] ' . safeErrorLog($e) . "\n",
            FILE_APPEND | LOCK_EX,
        );
        $response = Response::json([
            'ok' => false,
            'error' => [
                'code' => 'INTERNAL',
                'message' => 'خطای غیرمنتظره‌ای رخ داد. لطفاً دوباره تلاش کنید.',
            ],
        ], 500);
    }

    //۴) هدرهای نهایی: امنیتی + no-store فقط برای /api
    $headers = securityHeaders() + $response->extraHeaders;
    if (str_starts_with($request->path, '/api')) {
        $headers['Cache-Control'] = 'no-store, no-cache, must-revalidate, private';
        $headers['Pragma'] = 'no-cache';
        $headers['Expires'] = '0';
    }
    return new Response($response->status, $response->body, $headers);
}

/** فقط برای حالت بدون config (health) — به هیچ وجه استفادهٔ DB نمی‌شود */
function placeholderDb(): Db
{
    $pdo = new \PDO('sqlite::memory:');
    return new Db($pdo);
}

function notFoundResponse(): Response
{
    return Response::json([
        'ok' => false,
        'error' => ['code' => 'NOT_FOUND', 'message' => 'مسیر درخواستی یافت نشد.'],
    ], 404);
}
