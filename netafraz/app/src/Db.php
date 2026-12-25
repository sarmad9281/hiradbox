<?php
/**
 * اتصال PDO/MariaDB — لایهٔ جایگزین D1Database.
 * فقط متدهایی که کد منبع استفاده می‌کند: all/first/run/tx
 * پارامترها همیشه positional (?) — مثل bind در منبع.
 */
declare(strict_types=1);

namespace HiradBox;

use PDO;
use PDOException;
use PDOStatement;

final class Db
{
    public readonly PDO $pdo;

    public function __construct(PDO $pdo)
    {
        $this->pdo = $pdo;
    }

    /** @param array{host:string,port?:int,name:string,user:string,password:string} $cfg */
    public static function fromConfig(array $cfg): self
    {
        $port = $cfg['port'] ?? 3306;
        $dsn = sprintf(
            'mysql:host=%s;port=%d;dbname=%s;charset=utf8mb4',
            $cfg['host'],
            $port,
            $cfg['name'],
        );
        $pdo = new PDO($dsn, $cfg['user'], $cfg['password'], [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES => false,
            PDO::ATTR_STRINGIFY_FETCHES => false,
        ]);
        // جلسهٔ SQL در سطح اتصال (مثل PRAGMA در منبع)
        $pdo->exec("SET time_zone = '+00:00'");
        return new self($pdo);
    }

    private static function bind(PDOStatement $stmt, array $params): void
    {
        foreach (array_values($params) as $i => $v) {
            $idx = $i + 1;
            if ($v === null) {
                $stmt->bindValue($idx, null, PDO::PARAM_NULL);
            } elseif (is_int($v)) {
                $stmt->bindValue($idx, $v, PDO::PARAM_INT);
            } elseif (is_bool($v)) {
                $stmt->bindValue($idx, $v ? 1 : 0, PDO::PARAM_INT);
            } elseif (is_float($v) && floor($v) === $v && abs($v) < (float) PHP_INT_MAX) {
                // عدد صحیح شناور → int (مثل JS که همه عددند؛ جلوگیری از '1e+9' در رشته)
                $stmt->bindValue($idx, (int) $v, PDO::PARAM_INT);
            } else {
                $stmt->bindValue($idx, (string) $v, PDO::PARAM_STR);
            }
        }
    }

    /**
     * نرمال‌سازی پارامتر: هم صورت آرایه‌ای (run($sql, [$a,$b])) و هم variadic (run($sql,$a,$b))
     * @param list<mixed> $params
     * @return list<mixed>
     */
    private static function normalizeParams(array $params): array
    {
        if (count($params) === 1 && is_array($params[0]) && array_is_list($params[0])) {
            /** @var list<mixed> $inner */
            $inner = $params[0];
            return $inner;
        }
        return $params;
    }

    /** @return list<array<string,mixed>> */
    public function all(string $sql, mixed ...$params): array
    {
        $stmt = $this->pdo->prepare($sql);
        self::bind($stmt, self::normalizeParams($params));
        $stmt->execute();
        /** @var list<array<string,mixed>> $rows */
        $rows = $stmt->fetchAll();
        return $rows;
    }

    /** @return array<string,mixed>|null */
    public function first(string $sql, mixed ...$params): ?array
    {
        $stmt = $this->pdo->prepare($sql);
        self::bind($stmt, self::normalizeParams($params));
        $stmt->execute();
        $row = $stmt->fetch();
        return $row === false ? null : $row;
    }

    /** @return array{changes:int, lastInsertId:?string} */
    public function run(string $sql, mixed ...$params): array
    {
        $stmt = $this->pdo->prepare($sql);
        self::bind($stmt, self::normalizeParams($params));
        $stmt->execute();
        $lid = $this->pdo->lastInsertId();
        return [
            'changes' => $stmt->rowCount(),
            'lastInsertId' => ($lid === false || $lid === '0') ? null : $lid,
        ];
    }

    /**
     * تراکنش — معادل مرزهای تراکنش منبع؛ خطا → rollback و پرتاب همان استثنا.
     * @template T
     * @param callable(self): T $fn
     * @return T
     */
    public function tx(callable $fn): mixed
    {
        $this->pdo->beginTransaction();
        try {
            $result = $fn($this);
            $this->pdo->commit();
            return $result;
        } catch (\Throwable $e) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }
    }

    public function inTransaction(): bool
    {
        return $this->pdo->inTransaction();
    }

    /** ثبت audit log — پورت writeAudit از db.ts؛ جزئیات با JSON (مثل JSON.stringify) */
    public static function writeAudit(Db $db, array $entry): void
    {
        $db->run(
            'INSERT INTO audit_logs (id, actor_id, actor_name, action, entity_type, entity_id, details_json, ip, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
            [
                Support\Util::uuid(),
                $entry['actorId'] ?? null,
                $entry['actorName'] ?? null,
                $entry['action'],
                $entry['entityType'],
                $entry['entityId'] ?? null,
                array_key_exists('details', $entry) && $entry['details'] !== null
                    ? json_encode(
                        $entry['details'] === [] ? (object) [] : $entry['details'],
                        JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES,
                    )
                    : null,
                $entry['ip'] ?? null,
                Support\Util::nowIso(),
            ],
        );
    }

    /** — مپرهای ردیف به شکل API (نقشه دقیق mapCustomer/mapBoardRate/mapCoverRate منبع) — */

    public static function mapCustomer(array $row): array
    {
        return [
            'id' => $row['id'],
            'name' => $row['name'],
            'phone' => $row['phone'],
            'address' => $row['address'],
            'note' => $row['note'],
            'createdAt' => $row['created_at'],
            'updatedAt' => $row['updated_at'],
        ];
    }

    public static function mapBoardRate(array $row): array
    {
        return [
            'id' => $row['id'],
            'title' => $row['title'],
            'thicknessMm' => ((float) $row['thickness_mm'] === 1.5) ? 1.5 : 2,
            'sheetWidthMm' => $row['sheet_width_mm'],
            'sheetLengthMm' => $row['sheet_length_mm'],
            'pricePerKgToman' => $row['price_per_kg_toman'],
            'sheetWeightKg' => $row['sheet_weight_kg'],
            'moldCostToman' => (int) ($row['mold_cost_toman'] ?? 0),
            'effectiveFrom' => $row['effective_from'],
            'active' => (int) $row['active'] === 1,
            'note' => $row['note'],
            'createdAt' => $row['created_at'],
            'updatedAt' => $row['updated_at'],
        ];
    }

    public static function mapCoverRate(array $row): array
    {
        return [
            'id' => $row['id'],
            'title' => $row['title'],
            'kind' => $row['kind'],
            'sheetWidthMm' => $row['sheet_width_mm'],
            'sheetLengthMm' => $row['sheet_length_mm'],
            'pricePerSheetToman' => $row['price_per_sheet_toman'],
            'effectiveFrom' => $row['effective_from'],
            'active' => (int) $row['active'] === 1,
            'note' => $row['note'],
            'createdAt' => $row['created_at'],
            'updatedAt' => $row['updated_at'],
        ];
    }

    public static function mapCoverSheetSize(array $row): array
    {
        return [
            'id' => $row['id'],
            'widthMm' => $row['width_mm'],
            'heightMm' => $row['height_mm'],
            'pricePerSheetToman' => $row['price_per_sheet_toman'] ?? null,
            'active' => (int) $row['active'] === 1,
            'createdAt' => $row['created_at'],
            'updatedAt' => $row['updated_at'],
        ];
    }

    /** شماره استعلام بعدی — UPDATE+SELECT در یک تراکنش (معادل RETURNING منبع) */
    public function nextQuoteNumber(string $jalaliYear): string
    {
        return $this->tx(function (Db $tx) use ($jalaliYear): string {
            $tx->run('UPDATE counters SET value = value + 1 WHERE name = ?', ['quote_number']);
            $row = $tx->first('SELECT value FROM counters WHERE name = ?', ['quote_number']);
            if (!$row) {
                throw new \RuntimeException('شمارنده استعلام مقداردهی نشده است؛ migrationهای دیتابیس را اجرا کنید.');
            }
            return sprintf('HB-%s-%04d', $jalaliYear, (int) $row['value']);
        });
    }
}
