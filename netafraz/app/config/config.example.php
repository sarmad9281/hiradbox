<?php
/**
 * قالب پیکربندی — مالک این فایل را به config.local.php کپی می‌کند و
 * مقادیر واقعی را خودش می‌نویسد (chmod 600).
 * config.local.php هرگز در Git، ZIP انتشار، لاگ یا پاسخ وب قرار نمی‌گیرد.
 */
declare(strict_types=1);

return [
    'db' => [
        'host' => '127.0.0.1',       // معمولاً localhost روی DirectAdmin
        'port' => 3306,
        'name' => 'YOUR_DB_NAME',    // نام دیتابیسی که می‌سازید
        'user' => 'YOUR_DB_USER',
        'password' => 'YOUR_DB_PASSWORD',
    ],
    // راز امضای توکن نشست (حداقل ۱۶ کاراکتر)؛ مالک یک رشته تصادفی بلند می‌سازد
    'sessionSecret' => 'CHANGE_ME_TO_A_LONG_RANDOM_STRING',
    // محیط: development | production
    'environment' => 'production',
    // مسیر آپلودها (خارج از مسیر deploy تا با هر انتشار حفظ شود)
    'uploadsPath' => dirname(__DIR__) . '/uploads',
    // مسیر لاگ‌ها و status (غیرعمومی؛ داخل ~/app است)
    'varPath' => dirname(__DIR__) . '/var',
];
