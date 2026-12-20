<?php
/** پاسخ HTTP + envelope سراسری — معادل c.json در منبع */
declare(strict_types=1);

namespace HiradBox\Http;

final class Response
{
    /** @param array<string,string> $extraHeaders */
    public function __construct(
        public readonly int $status,
        public readonly ?string $body,
        public readonly array $extraHeaders = [],
    ) {
    }

    public static function json(mixed $data, int $status = 200, array $headers = []): self
    {
        $body = json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        if ($body === false) {
            $body = '{"ok":false,"error":{"code":"INTERNAL","message":"خطای غیرمنتظره‌ای رخ داد. لطفاً دوباره تلاش کنید."}}';
            $status = 500;
        }
        $headers = ['Content-Type' => 'application/json; charset=utf-8'] + $headers;
        return new self($status, $body, $headers);
    }

    public static function text(string $body, int $status = 200, array $headers = []): self
    {
        return new self($status, $body, $headers);
    }

    /** افزودن/جایگزینی هدر Set-Cookie (برای هر پاسخ حداکثر یک کوکی استفاده می‌شود) */
    public function withSetCookie(string $name, string $value, int $maxAge, bool $secure): self
    {
        if ($maxAge < 0) {
            // deleteCookie منبع: بدون max-age، فقط پاک‌سازی
            $cookie = $name . '=; Path=/; HttpOnly; SameSite=Strict' . ($secure ? '; Secure' : '');
        } else {
            $cookie = $name . '=' . rawurlencode($value)
                . '; Path=/; Max-Age=' . $maxAge
                . '; HttpOnly; SameSite=Strict'
                . ($secure ? '; Secure' : '');
        }
        $headers = $this->extraHeaders;
        $headers['Set-Cookie'] = $cookie;
        return new self($this->status, $this->body, $headers);
    }
}
