<?php
/**
 * پورت QUOTE_SELECT از lib/db.ts — پرس‌وجوی مشترک استعلام‌ها با اتصال‌ها.
 * هم در داشبورد و هم در خانوادهٔ quotes استفاده می‌شود.
 */
declare(strict_types=1);

namespace HiradBox\Support;

final class QuoteSelect
{
    public const SQL = <<<'SQL'
  SELECT q.*,
         c.name AS customer_name,
         c.phone AS customer_phone,
         c.address AS customer_address,
         u.full_name AS created_by_name,
         f.full_name AS finalized_by_name,
         r.number AS revision_of_number
    FROM quotes q
    JOIN customers c ON c.id = q.customer_id
    JOIN users u ON u.id = q.created_by
    LEFT JOIN users f ON f.id = q.finalized_by
    LEFT JOIN quotes r ON r.id = q.revision_of
SQL;
}
