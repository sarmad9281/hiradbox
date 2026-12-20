<?php
/**
 * خطاهای API — معادل دقیق src/shared/errors.ts
 * (کد، status و متن فارسی باید عیناً حفظ شوند)
 * نکته: کد خطا در errorCode است چون Exception::$code از قبل int دارد.
 */
declare(strict_types=1);

namespace HiradBox;

final class AppError extends \Exception
{
    public function __construct(
        public readonly string $errorCode,
        string $message,
        public readonly int $status = 400,
        public readonly ?array $fields = null,
    ) {
        parent::__construct($message);
    }

    /** همان safeErrorLog منبع: بدون دادهٔ حساس */
    public function safeLog(): string
    {
        return $this->errorCode . ': ' . $this->getMessage();
    }

    public static function create(string $code, string $message, int $status = 400, ?array $fields = null): self
    {
        return new self($code, $message, $status, $fields);
    }

    public static function validation(string $message, ?array $fields = null): self
    {
        return new self('VALIDATION_ERROR', $message, 422, $fields);
    }

    public static function unauthorized(string $message = 'برای دسترسی به این بخش باید وارد شوید.'): self
    {
        return new self('UNAUTHORIZED', $message, 401);
    }

    public static function forbidden(string $message = 'شما اجازه انجام این عملیات را ندارید.'): self
    {
        return new self('FORBIDDEN', $message, 403);
    }

    public static function notFound(string $message = 'مورد درخواستی یافت نشد.'): self
    {
        return new self('NOT_FOUND', $message, 404);
    }

    public static function conflict(string $message): self
    {
        return new self('CONFLICT', $message, 409);
    }

    public static function rateLimited(string $message): self
    {
        return new self('RATE_LIMITED', $message, 429);
    }
}

// توابع سطح سراسری — همان نام‌های منبع برای خوانایی
function validationError(string $message, ?array $fields = null): AppError
{
    return AppError::validation($message, $fields);
}

function unauthorized(string $message = 'برای دسترسی به این بخش باید وارد شوید.'): AppError
{
    return AppError::unauthorized($message);
}

function forbidden(string $message = 'شما اجازه انجام این عملیات را ندارید.'): AppError
{
    return AppError::forbidden($message);
}

function notFound(string $message = 'مورد درخواستی یافت نشد.'): AppError
{
    return AppError::notFound($message);
}

function conflict(string $message): AppError
{
    return AppError::conflict($message);
}

function rateLimited(string $message): AppError
{
    return AppError::rateLimited($message);
}
