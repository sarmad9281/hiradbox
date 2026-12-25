import type { BoardRate, CoverKind, CoverRate, CoverSheetSize, Customer, QuoteStatus, Role } from '../../shared/types';
import { nowIso, uuid } from './util';
import { ALL_PERMISSIONS } from '../../shared/permissions';
import { parseStoredPermissions } from './access';

export interface BoardRateRow {
  id: string;
  title: string;
  thickness_mm: number;
  sheet_width_mm: number;
  sheet_length_mm: number;
  price_per_kg_toman: number;
  sheet_weight_kg: number;
  mold_cost_toman: number;
  effective_from: string;
  active: number;
  note: string | null;
  created_at: string;
  updated_at: string;
}

export interface CoverSheetSizeRow {
  id: string;
  width_mm: number;
  height_mm: number;
  price_per_sheet_toman: number | null;
  active: number;
  created_at: string;
  updated_at: string;
}

export interface CoverRateRow {
  id: string;
  title: string;
  kind: CoverKind;
  sheet_width_mm: number;
  sheet_length_mm: number;
  price_per_sheet_toman: number;
  effective_from: string;
  active: number;
  note: string | null;
  created_at: string;
  updated_at: string;
}

export interface CustomerRow {
  id: string;
  name: string;
  phone: string | null;
  address: string | null;
  note: string | null;
  created_at: string;
  updated_at: string;
}

export interface UserRowDb {
  id: string;
  username: string;
  full_name: string;
  role: Role;
  is_primary: number;
  permissions: string | null;
  active: number;
  created_at: string;
  updated_at: string;
}

export function mapBoardRate(row: BoardRateRow): BoardRate {
  return {
    id: row.id,
    title: row.title,
    thicknessMm: row.thickness_mm === 1.5 ? 1.5 : 2,
    sheetWidthMm: row.sheet_width_mm,
    sheetLengthMm: row.sheet_length_mm,
    pricePerKgToman: row.price_per_kg_toman,
    sheetWeightKg: row.sheet_weight_kg,
    moldCostToman: row.mold_cost_toman ?? 0,
    effectiveFrom: row.effective_from,
    active: row.active === 1,
    note: row.note,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapCoverSheetSize(row: CoverSheetSizeRow): CoverSheetSize {
  return {
    id: row.id,
    widthMm: row.width_mm,
    heightMm: row.height_mm,
    pricePerSheetToman: row.price_per_sheet_toman ?? null,
    active: row.active === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapCoverRate(row: CoverRateRow): CoverRate {
  return {
    id: row.id,
    title: row.title,
    kind: row.kind,
    sheetWidthMm: row.sheet_width_mm,
    sheetLengthMm: row.sheet_length_mm,
    pricePerSheetToman: row.price_per_sheet_toman,
    effectiveFrom: row.effective_from,
    active: row.active === 1,
    note: row.note,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapCustomer(row: CustomerRow): Customer {
  return {
    id: row.id,
    name: row.name,
    phone: row.phone,
    address: row.address,
    note: row.note,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapUser(row: UserRowDb) {
  const isPrimary = row.is_primary === 1;
  const stored = parseStoredPermissions(row.permissions);
  return {
    id: row.id,
    username: row.username,
    fullName: row.full_name,
    role: row.role,
    isPrimary,
    permissions: isPrimary ? [...ALL_PERMISSIONS] : stored,
    active: row.active === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function writeAudit(
  db: D1Database,
  entry: {
    actorId: string | null;
    actorName: string | null;
    action: string;
    entityType: string;
    entityId?: string | null;
    details?: unknown;
    ip?: string | null;
  },
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO audit_logs (id, actor_id, actor_name, action, entity_type, entity_id, details_json, ip, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      uuid(),
      entry.actorId,
      entry.actorName,
      entry.action,
      entry.entityType,
      entry.entityId ?? null,
      entry.details === undefined ? null : JSON.stringify(entry.details),
      entry.ip ?? null,
      nowIso(),
    )
    .run();
}

/** شماره استعلام یکتا و خوانا: HB-{سال شمسی}-{شماره ترتیبی} */
export async function nextQuoteNumber(db: D1Database, jalaliYear: number): Promise<string> {
  // افزایش و دریافت مقدار در یک statement انجام می‌شود تا درخواست‌های هم‌زمان شماره تکراری نگیرند.
  const row = await db
    .prepare('UPDATE counters SET value = value + 1 WHERE name = ? RETURNING value')
    .bind('quote_number')
    .first<{ value: number }>();
  if (!row) {
    throw new Error('شمارنده استعلام مقداردهی نشده است؛ migrationهای دیتابیس را اجرا کنید.');
  }
  return `HB-${jalaliYear}-${String(row.value).padStart(4, '0')}`;
}

export interface QuoteRow {
  id: string;
  number: string;
  status: QuoteStatus;
  customer_id: string;
  created_by: string;
  finalized_by: string | null;
  width_mm: number;
  length_mm: number;
  base_height_mm: number;
  lid_height_mm: number;
  quantity: number;
  board_rate_id: string;
  lid_board_rate_id: string;
  cover_rate_id: string;
  waste_percent: number;
  extra_cover_sheets: number;
  four_color_print_enabled: number;
  uv_enabled: number;
  uv_area_width_cm: number;
  uv_area_height_cm: number;
  uv_film_cost_toman: number;
  services_cost_toman: number;
  print_cost_toman: number;
  accessories_cost_toman: number;
  other_cost_toman: number;
  discount_toman: number;
  profit_percent: number;
  tax_enabled: number;
  tax_percent: number;
  manual_costs_confirmed: number;
  pricing_overrides_json: string | null;
  internal_note: string | null;
  customer_note: string | null;
  final_total_toman: number | null;
  revision_of: string | null;
  created_at: string;
  updated_at: string;
  finalized_at: string | null;
}

export interface QuoteFullRow extends QuoteRow {
  customer_name: string;
  customer_phone: string | null;
  customer_address: string | null;
  created_by_name: string;
  finalized_by_name: string | null;
  revision_of_number: string | null;
}

export interface QuoteSnapshotRow {
  id: string;
  quote_id: string;
  formulas_json: string;
  board_rate_json: string;
  cover_rate_json: string;
  settings_json: string;
  result_json: string;
  created_at: string;
}

export const QUOTE_SELECT = `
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
`;
