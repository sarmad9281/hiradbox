<?php
/** درخواست HTTP — معادل سطح Hono c.req */
declare(strict_types=1);

namespace HiradBox\Http;

final class Request
{
    public readonly string $method;
    public readonly string $path;        // مسیر بدون query (همان URL.pathname منبع)
    public readonly string $rawUri;
    /** @var array<string,string> */
    public readonly array $query;
    /** @var array<string,string> */
    private array $headers = [];
    private mixed $jsonCache = null;
    private bool $jsonParsed = false;
    /** @var array<string,string> */
    private array $injectedCookies = [];

    public function __construct(
        string $method,
        string $rawUri,
        array $server,
        array $headers,
        private readonly ?string $bodyOverride = null,
        array $cookies = [],
    ) {
        $this->injectedCookies = $cookies;
        $this->method = strtoupper($method);
        $this->rawUri = $rawUri;
        $path = parse_url($rawUri, PHP_URL_PATH);
        $this->path = $path === false || $path === null ? '/' : $path;
        $qs = parse_url($rawUri, PHP_URL_QUERY);
        $queryParams = [];
        if (is_string($qs) && $qs !== '') {
            parse_str($qs, $parsed);
            foreach ($parsed as $k => $v) {
                if (is_string($v)) {
                    $queryParams[(string) $k] = $v;
                }
            }
        }
        $this->query = $queryParams;
        foreach ($headers as $k => $v) {
            $this->headers[strtolower((string) $k)] = (string) $v;
        }
        // headerهای CGI با преکس HTTP_
        foreach ($server as $k => $v) {
            if (str_starts_with((string) $k, 'HTTP_')) {
                $name = strtolower(str_replace('_', '-', substr((string) $k, 5)));
                if (!isset($this->headers[$name])) {
                    $this->headers[$name] = (string) $v;
                }
            }
        }
        if (isset($server['CONTENT_TYPE']) && !isset($this->headers['content-type'])) {
            $this->headers['content-type'] = (string) $server['CONTENT_TYPE'];
        }
        if (isset($server['CONTENT_LENGTH']) && !isset($this->headers['content-length'])) {
            $this->headers['content-length'] = (string) $server['CONTENT_LENGTH'];
        }
    }

    public function header(string $name): ?string
    {
        return $this->headers[strtolower($name)] ?? null;
    }

    /** ساخت از سوپرگلوبال‌های PHP — برای فرانت‌کنترل */
    public static function fromGlobals(): self
    {
        $uri = $_SERVER['REQUEST_URI'] ?? '/';
        return new self(
            (string) ($_SERVER['REQUEST_METHOD'] ?? 'GET'),
            is_string($uri) ? $uri : '/',
            $_SERVER,
            [],
        );
    }

    public function cookie(string $name): ?string
    {
        if (array_key_exists($name, $this->injectedCookies)) {
            return $this->injectedCookies[$name];
        }
        $value = $_COOKIE[$name] ?? null;
        return is_string($value) ? $value : null;
    }

    public function isSafeMethod(): bool
    {
        return in_array($this->method, ['GET', 'HEAD', 'OPTIONS'], true);
    }

    /**
     * بدنهٔ درخواست — معادل await c.req.json() در منبع:
     * JSON خراب/خالی → null (که parseBody همان را 400 می‌کند، مثل .catch(()=>null) منبع)
     * خروجی: stdClass برای object، array برای آرایه، scalar/null برای بقیه
     */
    public function json(): mixed
    {
        if ($this->jsonParsed) {
            return $this->jsonCache;
        }
        $this->jsonParsed = true;
        $raw = $this->bodyOverride;
        if ($raw === null) {
            $raw = file_get_contents('php://input');
        }
        if ($raw === false || $raw === '') {
            $this->jsonCache = null;
            return null;
        }
        // نسخهٔ شیء برای تشخیص «فقط object» (مثل typeof در منبع)
        $asObject = json_decode($raw);
        if (json_last_error() !== JSON_ERROR_NONE || !is_object($asObject)) {
            $this->jsonCache = null;
            return null;
        }
        // نسخهٔ آرایه‌ای عمیق برای اعتبارسنج‌ها (شیءهای تو در تو هم array می‌شوند)
        $this->jsonCache = json_decode($raw, true);
        return $this->jsonCache;
    }

    /** @return array<string,string> */
    public function cookies(): array
    {
        return array_filter($_COOKIE, 'is_string') ?: [];
    }
}
