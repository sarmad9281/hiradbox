<?php
/**
 * اعتبارسنجی ورودی‌ها — پورت دقیق src/worker/lib/validation.ts
 * خطاها فارسی و قابل نمایش‌اند؛ اولین خطا برای هر فیلد ثبت می‌شود.
 */
declare(strict_types=1);

namespace HiradBox\Support;

use HiradBox\AppError;

final class Validation
{
    /** @var array<string,string> */
    private array $errors = [];

    public function __construct(private readonly array $body)
    {
    }

    private function value(string $field): mixed
    {
        return $this->body[$field] ?? null;
    }

    private function fail(string $field, string $message): void
    {
        if (!isset($this->errors[$field])) {
            $this->errors[$field] = $message;
        }
    }

    /** ثبت خطای فیلد از بیرون کلاس (مثل v.fail در منبع برای اعتبارسنج‌های سفارشی) */
    public function failPublic(string $field, string $message): void
    {
        $this->fail($field, $message);
    }

    public function hasErrors(): bool
    {
        return $this->errors !== [];
    }

    public function throwIfInvalid(): void
    {
        if ($this->hasErrors()) {
            throw AppError::validation('اطلاعات ارسالی معتبر نیست. موارد مشخص‌شده را اصلاح کنید.', $this->errors);
        }
    }

    /** @return array<string,string> */
    public function errorsList(): array
    {
        return $this->errors;
    }

    /** @param array{required?:bool,min?:int,max?:int,trim?:bool} $opts */
    public function string(string $field, string $label, array $opts = []): ?string
    {
        $raw = $this->value($field);
        if ($raw === null || $raw === '') {
            if (!empty($opts['required'])) {
                $this->fail($field, $label . ' الزامی است.');
            }
            return null;
        }
        if (!is_string($raw)) {
            $this->fail($field, $label . ' باید متن باشد.');
            return null;
        }
        $trim = $opts['trim'] ?? true;
        $value = $trim ? Util::jsTrim($raw) : $raw;
        if ((!empty($opts['required'])) && Util::jsLength($value) === 0) {
            $this->fail($field, $label . ' الزامی است.');
            return null;
        }
        $min = $opts['min'] ?? 0;
        $max = $opts['max'] ?? 500;
        $len = Util::jsLength($value);
        if ($len < $min) {
            $this->fail($field, $label . ' باید حداقل ' . $min . ' کاراکتر باشد.');
            return null;
        }
        if ($len > $max) {
            $this->fail($field, $label . ' نباید بیش از ' . $max . ' کاراکتر باشد.');
            return null;
        }
        return $value;
    }

    /** @return list<string>|null */
    public function stringArray(string $field, string $label, array $opts = []): ?array
    {
        $raw = $this->value($field);
        if ($raw === null) {
            return null;
        }
        if (!is_array($raw)) {
            $this->fail($field, $label . ' باید فهرست باشد.');
            return null;
        }
        $values = [];
        foreach ($raw as $item) {
            if (!is_string($item)) {
                $this->fail($field, $label . ' شامل مقدار نامعتبر است.');
                return null;
            }
            $values[] = $item;
        }
        $max = $opts['max'] ?? 100;
        if (count($values) > $max) {
            $this->fail($field, $label . ' نباید بیش از ' . $max . ' مورد باشد.');
            return null;
        }
        return $values;
    }

    /** @param array{required?:bool,min?:float,max?:float,integer?:bool} $opts */
    public function number(string $field, string $label, array $opts = []): ?float
    {
        $raw = $this->value($field);
        if ($raw === null || $raw === '') {
            if (!empty($opts['required'])) {
                $this->fail($field, $label . ' الزامی است.');
            }
            return null;
        }
        $num = is_int($raw) || is_float($raw)
            ? (float) $raw
            : Util::jsNumber(is_string($raw) ? preg_replace('/[,٬\s]/u', '', $raw) : '');
        if (!is_finite($num)) {
            $this->fail($field, $label . ' باید عدد باشد.');
            return null;
        }
        if (!empty($opts['integer']) && floor($num) !== $num) {
            $this->fail($field, $label . ' باید عدد صحیح باشد.');
            return null;
        }
        $min = $opts['min'] ?? -INF;
        $max = $opts['max'] ?? INF;
        if ($num < $min) {
            $this->fail($field, $label . ' نباید کمتر از ' . self::numText($min) . ' باشد.');
            return null;
        }
        if ($num > $max) {
            $this->fail($field, $label . ' نباید بیشتر از ' . self::numText($max) . ' باشد.');
            return null;
        }
        return $num;
    }

    private static function numText(float $n): string
    {
        // عدد صحیح بدون .0 مثل منبع (template literal JS)
        return floor($n) === $n ? (string) (int) $n : (string) $n;
    }

    /** @param array{required?:bool} $opts */
    public function boolean(string $field, array $opts = []): ?bool
    {
        $raw = $this->value($field);
        if ($raw === null) {
            if (!empty($opts['required'])) {
                $this->fail($field, 'این گزینه الزامی است.');
            }
            return null;
        }
        if (is_bool($raw)) {
            return $raw;
        }
        if ($raw === 1 || $raw === '1' || $raw === 'true') {
            return true;
        }
        if ($raw === 0 || $raw === '0' || $raw === 'false') {
            return false;
        }
        $this->fail($field, 'مقدار این گزینه معتبر نیست.');
        return null;
    }

    /** @param list<string> $allowed @param array{required?:bool} $opts */
    public function enumValue(string $field, string $label, array $allowed, array $opts = []): ?string
    {
        $raw = $this->value($field);
        if ($raw === null || $raw === '') {
            if (!empty($opts['required'])) {
                $this->fail($field, $label . ' الزامی است.');
            }
            return null;
        }
        if (!is_string($raw) || !in_array($raw, $allowed, true)) {
            $this->fail($field, $label . ' معتبر نیست.');
            return null;
        }
        return $raw;
    }

    /** @param array{required?:bool} $opts */
    public function isoDate(string $field, string $label, array $opts = []): ?string
    {
        $raw = $this->string($field, $label, ['required' => $opts['required'] ?? false, 'max' => 40]);
        if ($raw === null) {
            return null;
        }
        $parsed = Util::jsDateToIso($raw);
        if ($parsed === null) {
            $this->fail($field, $label . ' تاریخ معتبری نیست.');
            return null;
        }
        return $parsed;
    }
}
