import { Hono } from 'hono';
import type { Env, AuthContext } from '../types';
import { conflict, notFound, validationError } from '../../shared/errors';
import { clampInt, nowIso, uuid } from '../lib/util';
import { Validator, parseBody } from '../lib/validation';
import {
  QUOTE_SELECT,
  mapBoardRate,
  mapCoverRate,
  mapCustomer,
  nextQuoteNumber,
  writeAudit,
  type BoardRateRow,
  type CoverRateRow,
  type CustomerRow,
  type QuoteFullRow,
  type QuoteSnapshotRow,
} from '../lib/db';
import { formulaConstantsFromSettings, loadSettings } from '../lib/settings';
import { assertCoverSheetSizeChosen, assertDualRatesUsable, materialsForEngine, runEngine, validateQuoteInput, withMaterialOverrides, type LoadedMaterials } from '../lib/quote-service';
import type { QuoteInput } from '../../shared/api-types';
import { resolveEffectivePricing, wastePercentForQuantity, type QuoteEngineInput, type QuoteEngineResult } from '../../shared/quote-engine';
import type { AppSettings, QuotePricingOverrides, QuoteStatus } from '../../shared/types';
import { toJalaliParts } from '../../shared/jalali';
import { requirePermission } from '../lib/access';
import {
  buildPreviewResponse,
  toQuoteMutationResponse,
  toQuotePublicFields,
} from '../lib/quote-payloads';
import type { PermissionKey } from '../../shared/permissions';

type AppEnv = { Bindings: Env; Variables: { auth: AuthContext } };

const quotes = new Hono<AppEnv>();

/* ------------------------------ اعتبارسنجی ------------------------------ */

interface ParsedQuoteInput {
  input: QuoteInput;
  engineInput: QuoteEngineInput;
}

function engineInputFromQuoteInput(input: QuoteInput): QuoteEngineInput {
  return {
    widthMm: input.widthMm,
    lengthMm: input.lengthMm,
    baseHeightMm: input.baseHeightMm,
    lidHeightMm: input.lidHeightMm,
    quantity: input.quantity,
    extraCoverSheets: input.extraCoverSheets,
    fourColorPrintEnabled: input.fourColorPrintEnabled,
    uvEnabled: input.uvEnabled,
    uvAreaWidthCm: input.uvAreaWidthCm,
    uvAreaHeightCm: input.uvAreaHeightCm,
    uvFilmCostToman: input.uvFilmCostToman,
    servicesCostToman: input.servicesCostToman,
    printCostToman: input.printCostToman,
    accessoriesCostToman: input.accessoriesCostToman,
    otherCostToman: input.otherCostToman,
    discountToman: input.discountToman,
    profitPercent: input.profitPercent,
    taxEnabled: input.taxEnabled,
    taxPercent: input.taxPercent,
    pricingOverrides: input.pricingOverrides ?? null,
  };
}


function parsePricingOverrides(raw: unknown, v: Validator): QuotePricingOverrides | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    v.fail('pricingOverrides', 'مقادیر قیمت‌گذاریِ این استعلام معتبر نیست.');
    return null;
  }
  const o = raw as Record<string, unknown>;
  const out: QuotePricingOverrides = {};
  const num = (key: keyof QuotePricingOverrides, min: number, max: number, integer: boolean, label: string) => {
    const val = o[key as string];
    if (val === undefined || val === null) return;
    const n = typeof val === 'number' ? val : Number.NaN;
    if (!Number.isFinite(n) || n < min || n > max || (integer && !Number.isInteger(n))) {
      v.fail(`pricingOverrides.${String(key)}`, `${label} معتبر نیست.`);
      return;
    }
    (out as unknown as Record<string, unknown>)[key as string] = n;
  };
  num('boardTrimMm', 0, 200, false, 'حاشیه برش مقوا');
  num('lidClearanceMm', 0, 200, false, 'لقی درب');
  num('coverTurnInMm', 0, 500, false, 'تا خوردگی روکش');
  num('boardWastePercent', 0, 100, false, 'درصد پرت مقوا');
  num('coverWastePercent', 0, 100, false, 'درصد پرت روکش');
  num('coverPaperGsm', 1, 1000, false, 'گرماژ کاغذ روکش');
  num('coverPaperPricePerGramToman', 0, 1_000_000_000, false, 'نرخ هر گرم کاغذ روکش');
  num('cellophanePricePerCm2Toman', 0, 1_000_000, false, 'نرخ سلفون');
  num('fourColorZincPricePerPlateToman', 0, 1_000_000_000, true, 'قیمت هر زینک');
  num('fourColorPrintRatePerBoxToman', 0, 1_000_000_000, true, 'نرخ چاپ هر جعبه');
  num('uvPricePerBoxToman', 0, 1_000_000_000, true, 'نرخ UV هر جعبه');
  num('uvStencilCostToman', 0, 1_000_000_000, true, 'هزینه شابلون UV');
  num('moldCostToman', 0, 1_000_000_000, true, 'هزینه ساخت قالب');
  const subNum = (
    target: Record<string, number>,
    field: string,
    sub: Record<string, unknown>,
    key: string,
    min: number,
    max: number,
    integer: boolean,
    label: string,
  ) => {
    const val = sub[key];
    if (val === undefined || val === null) return;
    const n = typeof val === 'number' ? val : Number.NaN;
    if (!Number.isFinite(n) || n < min || n > max || (integer && !Number.isInteger(n))) {
      v.fail(`pricingOverrides.${field}.${key}`, `${label} معتبر نیست.`);
      return;
    }
    target[key] = n;
  };
  for (const field of ['baseBoard', 'lidBoard'] as const) {
    const sub = o[field];
    if (sub === undefined || sub === null) continue;
    if (typeof sub !== 'object' || Array.isArray(sub)) {
      v.fail(`pricingOverrides.${field}`, 'مشخصات ورق مقوای این استعلام معتبر نیست.');
      continue;
    }
    const so = sub as Record<string, unknown>;
    const res: Record<string, number> = {};
    subNum(res, field, so, 'sheetWidthMm', 1, 5000, true, 'عرض ورق مقوا');
    subNum(res, field, so, 'sheetLengthMm', 1, 5000, true, 'طول ورق مقوا');
    subNum(res, field, so, 'pricePerKgToman', 0, 1_000_000_000, true, 'قیمت هر کیلو مقوا');
    subNum(res, field, so, 'sheetWeightKg', 0.0001, 500, false, 'وزن ورق مقوا');
    subNum(res, field, so, 'thicknessMm', 0, 1000, false, 'ضخامت مقوا');
    if (Object.keys(res).length > 0) out[field] = res as never;
  }
  const coverSub = o.cover;
  if (coverSub !== undefined && coverSub !== null) {
    if (typeof coverSub !== 'object' || Array.isArray(coverSub)) {
      v.fail('pricingOverrides.cover', 'مشخصات شیت روکشِ این استعلام معتبر نیست.');
    } else {
      const so = coverSub as Record<string, unknown>;
      const res: Record<string, number> = {};
      subNum(res, 'cover', so, 'sheetWidthMm', 1, 5000, true, 'عرض شیت روکش');
      subNum(res, 'cover', so, 'sheetLengthMm', 1, 5000, true, 'طول شیت روکش');
      subNum(res, 'cover', so, 'pricePerSheetToman', 0, 1_000_000_000, true, 'قیمت هر شیت روکش');
      if (Object.keys(res).length > 0) out.cover = res as never;
    }
  }
  return Object.keys(out).length > 0 ? out : null;
}

function parseOverridesJson(raw: string | null | undefined): QuotePricingOverrides | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as QuotePricingOverrides) : null;
  } catch {
    return null;
  }
}

function parseQuoteFields(body: Record<string, unknown>, settings: AppSettings): ParsedQuoteInput {
  const v = new Validator(body);
  const customerId = v.string('customerId', 'مشتری', { required: true, max: 60 });
  const widthMm = v.number('widthMm', 'عرض داخلی', { required: true, min: 1, max: 5000 });
  const lengthMm = v.number('lengthMm', 'طول داخلی', { required: true, min: 1, max: 5000 });
  const baseHeightMm = v.number('baseHeightMm', 'ارتفاع کفی', { required: true, min: 1, max: 2000 });
  const lidHeightMm = v.number('lidHeightMm', 'ارتفاع درب', { required: true, min: 1, max: 2000 });
  const quantity = v.number('quantity', 'تیراژ', { required: true, min: 1, max: 1_000_000, integer: true });
  const boardRateId = v.string('boardRateId', 'نرخ مقوای کفی', { required: true, max: 60 });
  const lidBoardRateId = v.string('lidBoardRateId', 'نرخ مقوای در', { max: 60 });
  const coverRateId = v.string('coverRateId', 'نرخ روکش', { required: true, max: 60 });
  // مقادیر قیمت‌گذاریِ همین استعلام (قابل ویرایش در فرم)؛ خالی یعنی پیش‌فرض تنظیمات/نرخ.
  const pricingOverrides = parsePricingOverrides(body.pricingOverrides, v);
  const wastePercent =
    pricingOverrides?.coverWastePercent ??
    (quantity === undefined ? 0 : wastePercentForQuantity(quantity, settings.coverWasteTiers));
  const extraCoverSheets = v.number('extraCoverSheets', 'شیت اضافه روکش', { min: 0, max: 100000, integer: true });
  const fourColorPrintEnabled = v.boolean('fourColorPrintEnabled');
  const uvEnabled = v.boolean('uvEnabled');
  const uvAreaWidthCm = v.number('uvAreaWidthCm', 'عرض سطح UV', { min: 0, max: 5000 });
  const uvAreaHeightCm = v.number('uvAreaHeightCm', 'طول سطح UV', { min: 0, max: 5000 });
  const uvFilmCostToman = v.number('uvFilmCostToman', 'مبلغ فیلم UV', {
    min: 0,
    max: 100_000_000_000,
    integer: true,
  });
  const servicesCostToman = v.number('servicesCostToman', 'خدمات و اجرت دستی', { min: 0, max: 100_000_000_000 });
  const printCostToman = v.number('printCostToman', 'چاپ دستی اضافی', { min: 0, max: 100_000_000_000 });
  const accessoriesCostToman = v.number('accessoriesCostToman', 'متعلقات', { min: 0, max: 100_000_000_000 });
  const otherCostToman = v.number('otherCostToman', 'سایر هزینه‌ها', { min: 0, max: 100_000_000_000 });
  const discountToman = v.number('discountToman', 'تخفیف', { min: 0, max: 100_000_000_000 });
  const profitPercent = v.number('profitPercent', 'درصد سود', { min: 0, max: 1000 });
  const taxEnabled = v.boolean('taxEnabled');
  const taxPercent = v.number('taxPercent', 'درصد مالیات', { min: 0, max: 100 });
  const manualCostsConfirmed = v.boolean('manualCostsConfirmed');
  const internalNote = v.string('internalNote', 'توضیحات داخلی', { max: 2000 });
  const customerNote = v.string('customerNote', 'توضیحات قابل نمایش', { max: 2000 });
  if (uvEnabled && uvFilmCostToman === undefined) {
    v.fail('uvFilmCostToman', 'برای چاپ UV مبلغ واقعی فیلم را وارد کنید.');
  }
  v.throwIfInvalid();

  const input: QuoteInput = {
    customerId: customerId!,
    widthMm: widthMm!,
    lengthMm: lengthMm!,
    baseHeightMm: baseHeightMm!,
    lidHeightMm: lidHeightMm!,
    quantity: quantity!,
    boardRateId: boardRateId!,
    lidBoardRateId: lidBoardRateId ?? boardRateId!,
    coverRateId: coverRateId!,
    wastePercent,
    pricingOverrides,
    extraCoverSheets: extraCoverSheets ?? 0,
    fourColorPrintEnabled: fourColorPrintEnabled ?? false,
    uvEnabled: uvEnabled ?? false,
    uvAreaWidthCm: uvAreaWidthCm ?? 0,
    uvAreaHeightCm: uvAreaHeightCm ?? 0,
    uvFilmCostToman: uvFilmCostToman ?? 0,
    servicesCostToman: servicesCostToman ?? 0,
    printCostToman: printCostToman ?? 0,
    accessoriesCostToman: accessoriesCostToman ?? 0,
    otherCostToman: otherCostToman ?? 0,
    discountToman: discountToman ?? 0,
    profitPercent: profitPercent ?? 0,
    taxEnabled: taxEnabled ?? false,
    taxPercent: taxPercent ?? 0,
    manualCostsConfirmed: manualCostsConfirmed ?? false,
    internalNote: internalNote ?? null,
    customerNote: customerNote ?? null,
  };

  const engineInput = engineInputFromQuoteInput(input);
  validateQuoteInput(engineInput);
  return { input, engineInput };
}

async function loadMaterials(db: D1Database, baseBoardRateId: string, lidBoardRateId: string, coverRateId: string): Promise<LoadedMaterials> {
  const [baseRow, lidRow, coverRow] = await Promise.all([
    db.prepare('SELECT * FROM board_rates WHERE id = ?').bind(baseBoardRateId).first<BoardRateRow>(),
    db.prepare('SELECT * FROM board_rates WHERE id = ?').bind(lidBoardRateId).first<BoardRateRow>(),
    db.prepare('SELECT * FROM cover_rates WHERE id = ?').bind(coverRateId).first<CoverRateRow>(),
  ]);
  return assertDualRatesUsable(baseRow ? mapBoardRate(baseRow) : null, lidRow ? mapBoardRate(lidRow) : null, coverRow ? mapCoverRate(coverRow) : null);
}

async function ensureCustomer(db: D1Database, customerId: string): Promise<CustomerRow> {
  const row = await db.prepare('SELECT * FROM customers WHERE id = ?').bind(customerId).first<CustomerRow>();
  if (!row) {
    throw validationError('اطلاعات ارسالی معتبر نیست.', { customerId: 'مشتری انتخابی یافت نشد.' });
  }
  return row;
}

/** بارگذاری یک ردیف استعلام یا خطای ۴۰۴ */
async function loadQuoteRow(db: D1Database, id: string): Promise<QuoteFullRow> {
  const row = await db.prepare(`${QUOTE_SELECT} WHERE q.id = ?`).bind(id).first<QuoteFullRow>();
  if (!row) throw notFound('استعلام یافت نشد.');
  return row;
}

/* ------------------------------ دسترسی‌ها -------------------------------- */

/** هر تابع مسیر مجوز لازم خودش را کنترل می‌کند؛ مجوز در هر درخواست از دیتابیس خوانده می‌شود. */
function guard(c: { get: (key: 'auth') => AuthContext }, permission: PermissionKey): AuthContext {
  return requirePermission(c.get('auth'), permission);
}

/* -------------------------------- پیش‌نمایش ------------------------------- */

quotes.post('/preview', async (c) => {
  guard(c, 'create_quotes');
  const body = parseBody(await c.req.json().catch(() => null));
  const settings = await loadSettings(c.env.DB);
  const { input, engineInput } = parseQuoteFields(body, settings);
  await ensureCustomer(c.env.DB, input.customerId);
  const materials = withMaterialOverrides(
    await loadMaterials(c.env.DB, input.boardRateId, input.lidBoardRateId ?? input.boardRateId, input.coverRateId),
    input.pricingOverrides,
  );
  const effPreview = resolveEffectivePricing(
    input.pricingOverrides,
    formulaConstantsFromSettings(settings),
    materialsForEngine(materials),
    settings,
  );
  const result = runEngine(engineInput, settings, materials);

  // داده داخلی پیش‌نمایش فقط با مجوز تحلیل کارگاه؛ مجوز create_quotes به‌تنهایی کافی نیست.
  return c.json({
    ok: true,
    data: buildPreviewResponse({
      user: c.get('auth').user,
      result,
      settings: { ...settings, ...effPreview.settings },
      constants: effPreview.constants,
      boardRate: materials.baseBoard,
      lidBoardRate: materials.lidBoard,
      coverRate: materials.cover,
    }),
  });
});

/* ------------------------------- لیست سفارش‌ها ------------------------------ */

quotes.get('/', async (c) => {
  guard(c, 'view_quotes');
  const q = (c.req.query('q') ?? '').trim();
  const status = c.req.query('status');
  const from = c.req.query('from');
  const to = c.req.query('to');
  const page = clampInt(c.req.query('page'), 1, 10000, 1);
  const pageSize = clampInt(c.req.query('pageSize'), 1, 100, 20);
  const offset = (page - 1) * pageSize;

  const conditions: string[] = [];
  const params: (string | number)[] = [];

  if (q) {
    conditions.push(
      `(q.number LIKE ? ESCAPE '\\' OR c.name LIKE ? ESCAPE '\\' OR c.phone LIKE ? ESCAPE '\\')`,
    );
    const like = `%${q.replace(/[%_]/g, (m) => `\\${m}`)}%`;
    params.push(like, like, like);
  }
  if (status && ['draft', 'final', 'cancelled'].includes(status)) {
    conditions.push('q.status = ?');
    params.push(status);
  }
  if (from) {
    conditions.push('q.created_at >= ?');
    params.push(new Date(from).toISOString());
  }
  if (to) {
    const toDate = new Date(to);
    toDate.setUTCDate(toDate.getUTCDate() + 1);
    conditions.push('q.created_at < ?');
    params.push(toDate.toISOString());
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const baseFrom = `FROM quotes q JOIN customers c ON c.id = q.customer_id ${where}`;

  const total = await c.env.DB.prepare(`SELECT COUNT(*) AS count ${baseFrom}`)
    .bind(...params)
    .first<{ count: number }>();

  const rows = await c.env.DB.prepare(
    `${QUOTE_SELECT} ${where} ORDER BY q.created_at DESC LIMIT ? OFFSET ?`,
  )
    .bind(...params, pageSize, offset)
    .all<QuoteFullRow>();

  await Promise.resolve();
  return c.json({
    ok: true,
    data: {
      items: (rows.results ?? []).map(mapQuoteListItem),
      total: total?.count ?? 0,
      page,
      pageSize,
    },
  });
});

function mapQuoteListItem(row: QuoteFullRow) {
  return {
    id: row.id,
    number: row.number,
    status: row.status,
    customerId: row.customer_id,
    customerName: row.customer_name,
    customerPhone: row.customer_phone,
    quantity: row.quantity,
    finalTotalToman: row.final_total_toman,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    finalizedAt: row.finalized_at,
  };
}

/* ------------------------------- جزئیات سفارش ------------------------------ */

interface SnapshotPayload {
  boardRate: unknown;
  lidBoardRate?: unknown;
  coverRate: unknown;
  settings: AppSettings;
  constants: { boardTrimMm: number; lidClearanceMm: number; coverTurnInMm: number };
  pricingOverrides?: QuotePricingOverrides | null;
  result: QuoteEngineResult;
}

async function buildQuoteDetail(db: D1Database, row: QuoteFullRow) {
  const snapshotRow = await db
    .prepare('SELECT * FROM quote_snapshots WHERE quote_id = ?')
    .bind(row.id)
    .first<QuoteSnapshotRow>();

  const input: QuoteInput = {
    customerId: row.customer_id,
    widthMm: row.width_mm,
    lengthMm: row.length_mm,
    baseHeightMm: row.base_height_mm,
    lidHeightMm: row.lid_height_mm,
    quantity: row.quantity,
    boardRateId: row.board_rate_id,
    lidBoardRateId: row.lid_board_rate_id ?? row.board_rate_id,
    coverRateId: row.cover_rate_id,
    wastePercent: row.waste_percent,
    extraCoverSheets: row.extra_cover_sheets,
    fourColorPrintEnabled: row.four_color_print_enabled === 1,
    uvEnabled: row.uv_enabled === 1,
    uvAreaWidthCm: row.uv_area_width_cm,
    uvAreaHeightCm: row.uv_area_height_cm,
    uvFilmCostToman: row.uv_film_cost_toman,
    servicesCostToman: row.services_cost_toman,
    printCostToman: row.print_cost_toman,
    accessoriesCostToman: row.accessories_cost_toman,
    otherCostToman: row.other_cost_toman,
    discountToman: row.discount_toman,
    profitPercent: row.profit_percent,
    taxEnabled: row.tax_enabled === 1,
    taxPercent: row.tax_percent,
    pricingOverrides: parseOverridesJson(row.pricing_overrides_json),
    manualCostsConfirmed: row.manual_costs_confirmed === 1,
    internalNote: row.internal_note,
    customerNote: row.customer_note,
  };

  const engineInput = engineInputFromQuoteInput(input);
  const customerRow = await db.prepare('SELECT * FROM customers WHERE id = ?').bind(row.customer_id).first<CustomerRow>();

  if (snapshotRow) {
    const snapshot = JSON.parse(snapshotRow.result_json) as SnapshotPayload;
    return {
      quote: mapQuoteBase(row, input),
      customer: customerRow ? mapCustomer(customerRow) : null,
      createdByName: row.created_by_name,
      finalizedByName: row.finalized_by_name,
      constants: snapshot.constants,
      boardRate: snapshot.boardRate,
      lidBoardRate: snapshot.lidBoardRate ?? snapshot.boardRate,
      coverRate: snapshot.coverRate,
      settings: snapshot.settings,
      result: snapshot.result,
      isSnapshot: true,
    };
  }

  // پیش‌نویس: محاسبه زنده با نرخ‌های فعلی
  const settings = await loadSettings(db);
  input.wastePercent =
    input.pricingOverrides?.coverWastePercent ??
    wastePercentForQuantity(input.quantity, settings.coverWasteTiers);
  const boardRow = await db.prepare('SELECT * FROM board_rates WHERE id = ?').bind(row.board_rate_id).first<BoardRateRow>();
  const lidBoardRow = await db.prepare('SELECT * FROM board_rates WHERE id = ?').bind(row.lid_board_rate_id ?? row.board_rate_id).first<BoardRateRow>();
  const coverRow = await db.prepare('SELECT * FROM cover_rates WHERE id = ?').bind(row.cover_rate_id).first<CoverRateRow>();
  const materials: LoadedMaterials = {
    board: boardRow ? mapBoardRate(boardRow) : ({} as never),
    baseBoard: boardRow ? mapBoardRate(boardRow) : ({} as never),
    lidBoard: lidBoardRow ? mapBoardRate(lidBoardRow) : ({} as never),
    cover: coverRow ? mapCoverRate(coverRow) : ({} as never),
  };

  const effMaterials = withMaterialOverrides(materials, input.pricingOverrides);
  const effDraft = resolveEffectivePricing(
    input.pricingOverrides,
    formulaConstantsFromSettings(settings),
    materialsForEngine(effMaterials),
    settings,
  );

  let result: QuoteEngineResult;
  if (boardRow && lidBoardRow && coverRow) {
    result = runEngine(engineInput, settings, materials);
  } else {
    result = buildUnavailableResult(engineInput);
  }

  return {
    quote: mapQuoteBase(row, input),
    customer: customerRow ? mapCustomer(customerRow) : null,
    createdByName: row.created_by_name,
    finalizedByName: row.finalized_by_name,
    constants: effDraft.constants,
    boardRate: boardRow ? effMaterials.baseBoard : null,
    lidBoardRate: lidBoardRow ? effMaterials.lidBoard : null,
    coverRate: coverRow ? effMaterials.cover : null,
    settings: { ...settings, ...effDraft.settings },
    result,
    isSnapshot: false,
  };
}

function mapQuoteBase(row: QuoteFullRow, input: QuoteInput) {
  return {
    id: row.id,
    number: row.number,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    finalizedAt: row.finalized_at,
    revisionOf: row.revision_of,
    revisionOfNumber: row.revision_of_number,
    customerNote: row.customer_note,
    internalNote: row.internal_note,
    finalTotalToman: row.final_total_toman,
    input,
  };
}

/** اگر نرخ حذف/غیرفعال شده باشد، پیش‌نویس قدیمی همچنان نمایش داده می‌شود اما محاسبه معتبر نیست. */
function buildUnavailableResult(input: QuoteEngineInput): QuoteEngineResult {
  return {
    ok: false,
    errors: ['نرخ مقوا یا روکش این پیش‌نویس دیگر در دسترس نیست. یک نرخ فعال انتخاب کنید.'],
    dimensions: {
      board: { baseWidthMm: 0, baseLengthMm: 0, lidWidthMm: 0, lidLengthMm: 0 },
      cover: { baseWidthMm: 0, baseLengthMm: 0, lidWidthMm: 0, lidLengthMm: 0 },
    },
    boardPlan: { chosen: null, alternatives: [], setsWithWaste: 0, boardSheets: 0, error: 'نرخ نامعتبر' },
    coverPlan: {
      sheetWidthMm: 0,
      sheetLengthMm: 0,
      pattern: 'combined',
      setsPerSheet: 0,
      basePerSheet: 0,
      lidPerSheet: 0,
      layout: null,
      layouts: [],
      wastePercent: 100,
      sheetsNeeded: 0,
      baseSheetsNeeded: null,
      lidSheetsNeeded: null,
      error: 'نرخ نامعتبر',
    },
    quantities: {
      quantity: input.quantity,
      wastePercent: 0,
      boardWastePercent: 0,
      piecesWithWaste: 0,
      boardSheets: 0,
      coverSheets: 0,
      extraCoverSheets: 0,
      coverPieces: input.quantity * 2,
    },
    pricing: {
      boardCostToman: 0,
      coverPaperCostToman: 0,
      cellophaneCostToman: 0,
      coverWasteCostToman: 0,
      coverCostToman: 0,
      materialsCostToman: 0,
      servicesCostToman: 0,
      manualPrintCostToman: 0,
      fourColorPrintCostToman: 0,
      fourColorZincCostToman: 0,
      uvProductionCostToman: 0,
      uvStencilCostToman: 0,
      uvFilmCostToman: 0,
      moldCostToman: 0,
      printCostToman: 0,
      accessoriesCostToman: 0,
      otherCostToman: 0,
      baseCostToman: 0,
      profitToman: 0,
      subtotalToman: 0,
      discountToman: 0,
      afterDiscountToman: 0,
      taxToman: 0,
      finalTotalToman: 0,
    },
    totals: { finalTotalToman: 0, finalTotalRial: 0, unitPriceToman: 0, unitPriceRial: 0 },
    chosenBoardPlan: null,
    warnings: [],
  };
}

/**
 * پاسخ عمومی استعلام — فقط اطلاعات مجاز برای `view_quotes`.
 * هیچ نرخ، فرمول، ریز هزینه، تعداد ورق/شیت، نقشه چیدمان یا یادداشت داخلی ندارد.
 */
quotes.get('/:id', async (c) => {
  guard(c, 'view_quotes');
  const row = await loadQuoteRow(c.env.DB, c.req.param('id'));
  const customerRow = await c.env.DB.prepare('SELECT * FROM customers WHERE id = ?')
    .bind(row.customer_id)
    .first<CustomerRow>();
  const settings = await loadSettings(c.env.DB);
  return c.json({
    ok: true,
    data: {
      quote: toQuotePublicFields(row),
      customer: customerRow ? mapCustomer(customerRow) : null,
      createdByName: row.created_by_name,
      finalizedByName: row.finalized_by_name,
      validityDays: settings.quoteValidityDays,
    },
  });
});

interface CustomerInvoiceLineDef {
  key: string;
  label: string;
  field: 'boardCostToman' | 'coverPaperCostToman' | 'cellophaneCostToman' | 'coverWasteCostToman' | 'servicesCostToman' | 'fourColorPrintCostToman' | 'fourColorZincCostToman' | 'uvProductionCostToman' | 'uvStencilCostToman' | 'uvFilmCostToman' | 'manualPrintCostToman' | 'moldCostToman' | 'accessoriesCostToman' | 'otherCostToman';
  toggle: 'invoiceShowBoard' | 'invoiceShowCoverPaper' | 'invoiceShowCellophane' | 'invoiceShowCoverWaste' | 'invoiceShowServices' | 'invoiceShowFourColorPrint' | 'invoiceShowZinc' | 'invoiceShowUvProduction' | 'invoiceShowUvStencil' | 'invoiceShowUvFilm' | 'invoiceShowManualPrint' | 'invoiceShowMold' | 'invoiceShowAccessories' | 'invoiceShowOther';
}

const CUSTOMER_INVOICE_LINE_DEFS: CustomerInvoiceLineDef[] = [
  { key: 'board', label: 'مقوا', field: 'boardCostToman', toggle: 'invoiceShowBoard' },
  { key: 'coverPaper', label: 'کاغذ/روکش', field: 'coverPaperCostToman', toggle: 'invoiceShowCoverPaper' },
  { key: 'cellophane', label: 'سلفون', field: 'cellophaneCostToman', toggle: 'invoiceShowCellophane' },
  { key: 'coverWaste', label: 'پرت کاغذ و سلفون', field: 'coverWasteCostToman', toggle: 'invoiceShowCoverWaste' },
  { key: 'services', label: 'خدمات و اجرت دستی', field: 'servicesCostToman', toggle: 'invoiceShowServices' },
  { key: 'fourColorPrint', label: 'چاپ چهاررنگ (تیراژی)', field: 'fourColorPrintCostToman', toggle: 'invoiceShowFourColorPrint' },
  { key: 'zinc', label: 'چهار زینک چاپ', field: 'fourColorZincCostToman', toggle: 'invoiceShowZinc' },
  { key: 'uvProduction', label: 'چاپ UV (تیراژی)', field: 'uvProductionCostToman', toggle: 'invoiceShowUvProduction' },
  { key: 'uvStencil', label: 'شابلون UV', field: 'uvStencilCostToman', toggle: 'invoiceShowUvStencil' },
  { key: 'uvFilm', label: 'فیلم UV (مبلغ دستی سفارش)', field: 'uvFilmCostToman', toggle: 'invoiceShowUvFilm' },
  { key: 'manualPrint', label: 'چاپ/سلفون دستی اضافی', field: 'manualPrintCostToman', toggle: 'invoiceShowManualPrint' },
  { key: 'mold', label: 'قالب', field: 'moldCostToman', toggle: 'invoiceShowMold' },
  { key: 'accessories', label: 'متعلقات دستی', field: 'accessoriesCostToman', toggle: 'invoiceShowAccessories' },
  { key: 'other', label: 'سایر هزینه‌ها', field: 'otherCostToman', toggle: 'invoiceShowOther' },
];

async function buildCustomerInvoice(db: D1Database, row: QuoteFullRow, settings: AppSettings) {
  const empty = {
    detailEnabled: settings.invoiceDetailEnabled,
    lines: [] as Array<{ key: string; label: string; amountToman: number }>,
    baseCostToman: 0,
    profitToman: 0,
    discountToman: 0,
    taxToman: 0,
    showProfit: settings.invoiceShowProfit,
    showDiscount: settings.invoiceShowDiscount,
    showTax: settings.invoiceShowTax,
  };
  if (!settings.invoiceDetailEnabled || row.status !== 'final') return empty;
  const snap = await db
    .prepare('SELECT result_json FROM quote_snapshots WHERE quote_id = ?')
    .bind(row.id)
    .first<{ result_json: string }>();
  if (!snap?.result_json) return empty;
  let pricing: QuoteEngineResult['pricing'] | undefined;
  try {
    pricing = (JSON.parse(snap.result_json) as { result?: QuoteEngineResult }).result?.pricing;
  } catch {
    return empty;
  }
  if (!pricing) return empty;
  const lines = CUSTOMER_INVOICE_LINE_DEFS.filter(
    (def) => settings[def.toggle] && ((pricing?.[def.field] as number | undefined) ?? 0) !== 0,
  ).map((def) => ({ key: def.key, label: def.label, amountToman: (pricing?.[def.field] as number | undefined) ?? 0 }));
  return {
    detailEnabled: true,
    lines,
    baseCostToman: pricing.baseCostToman ?? 0,
    profitToman: pricing.profitToman ?? 0,
    discountToman: pricing.discountToman ?? 0,
    taxToman: pricing.taxToman ?? 0,
    showProfit: settings.invoiceShowProfit,
    showDiscount: settings.invoiceShowDiscount,
    showTax: settings.invoiceShowTax,
  };
}

/** پیش‌فاکتور مشتری — مبلغ نهایی؛ جزئیات فقط طبق تنظیمات مدیر (invoiceDetailEnabled) و از snapshot نهایی. */
quotes.get('/:id/customer-print', async (c) => {
  guard(c, 'print_customer_quote');
  const row = await loadQuoteRow(c.env.DB, c.req.param('id'));
  const customerRow = await c.env.DB.prepare('SELECT * FROM customers WHERE id = ?')
    .bind(row.customer_id)
    .first<CustomerRow>();
  const settings = await loadSettings(c.env.DB);
  const finalTotalToman = row.final_total_toman ?? 0;
  const invoice = await buildCustomerInvoice(c.env.DB, row, settings);
  return c.json({
    ok: true,
    data: {
      quote: {
        id: row.id,
        number: row.number,
        status: row.status,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        finalizedAt: row.finalized_at,
        revisionOf: row.revision_of,
        revisionOfNumber: row.revision_of_number,
        customerNote: row.customer_note,
        finalTotalToman: row.final_total_toman,
        box: {
          widthMm: row.width_mm,
          lengthMm: row.length_mm,
          baseHeightMm: row.base_height_mm,
          lidHeightMm: row.lid_height_mm,
          quantity: row.quantity,
        },
      },
      customer: customerRow ? mapCustomer(customerRow) : null,
      createdByName: row.created_by_name,
      finalizedByName: row.finalized_by_name,
      validityDays: settings.quoteValidityDays,
      company: {
        name: settings.companyName,
        phone: settings.companyPhone,
        address: settings.companyAddress,
        nationalId: settings.companyNationalId,
        note: settings.companyNote,
      },
      totals: {
        finalTotalToman,
        unitPriceToman: row.quantity > 0 ? Math.round(finalTotalToman / row.quantity) : 0,
      },
      invoice,
    },
  });
});

/** برگه تحلیل کارگاه — تمام اطلاعات داخلی؛ فقط با مجوز اختصاصی. */
quotes.get('/:id/workshop-analysis', async (c) => {
  guard(c, 'view_workshop_analysis');
  const row = await loadQuoteRow(c.env.DB, c.req.param('id'));
  return c.json({ ok: true, data: await buildQuoteDetail(c.env.DB, row) });
});

/* ------------------------------ ایجاد استعلام ----------------------------- */

async function insertQuote(
  db: D1Database,
  params: {
    input: QuoteInput;
    userId: string;
    status: QuoteStatus;
    revisionOf?: string | null;
    result?: QuoteEngineResult | null;
  },
): Promise<string> {
  const { input, userId, status } = params;
  const id = uuid();
  const now = nowIso();
  const year = toJalaliParts(now).year;
  const number = await nextQuoteNumber(db, year);

  await db
    .prepare(
      `INSERT INTO quotes (
         id, number, status, customer_id, created_by, finalized_by,
         width_mm, length_mm, base_height_mm, lid_height_mm, quantity,
         board_rate_id, lid_board_rate_id, cover_rate_id, waste_percent, extra_cover_sheets,
         four_color_print_enabled, uv_enabled, uv_area_width_cm, uv_area_height_cm, uv_film_cost_toman,
         services_cost_toman, print_cost_toman, accessories_cost_toman, other_cost_toman,
         discount_toman, profit_percent, tax_enabled, tax_percent, manual_costs_confirmed,
         internal_note, customer_note, final_total_toman, revision_of, created_at, updated_at, finalized_at, pricing_overrides_json
       ) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
    )
    .bind(
      id,
      number,
      status,
      input.customerId,
      userId,
      input.widthMm,
      input.lengthMm,
      input.baseHeightMm,
      input.lidHeightMm,
      input.quantity,
      input.boardRateId,
      input.lidBoardRateId ?? input.boardRateId,
      input.coverRateId,
      input.wastePercent,
      input.extraCoverSheets,
      input.fourColorPrintEnabled ? 1 : 0,
      input.uvEnabled ? 1 : 0,
      input.uvAreaWidthCm,
      input.uvAreaHeightCm,
      input.uvFilmCostToman,
      input.servicesCostToman,
      input.printCostToman,
      input.accessoriesCostToman,
      input.otherCostToman,
      input.discountToman,
      input.profitPercent,
      input.taxEnabled ? 1 : 0,
      input.taxPercent,
      input.manualCostsConfirmed ? 1 : 0,
      input.internalNote ?? null,
      input.customerNote ?? null,
      null,
      params.revisionOf ?? null,
      now,
      now,
      JSON.stringify(input.pricingOverrides ?? null),
    )
    .run();

  return id;
}

quotes.post('/', async (c) => {
  guard(c, 'create_quotes');
  const auth = c.get('auth');
  const body = parseBody(await c.req.json().catch(() => null));
  const settings = await loadSettings(c.env.DB);
  const { input } = parseQuoteFields(body, settings);
  assertCoverSheetSizeChosen(input.pricingOverrides);
  await ensureCustomer(c.env.DB, input.customerId);

  const id = await insertQuote(c.env.DB, { input, userId: auth.user.id, status: 'draft' });

  await writeAudit(c.env.DB, {
    actorId: auth.user.id,
    actorName: auth.user.fullName,
    action: 'quote.create_draft',
    entityType: 'quote',
    entityId: id,
    details: { customerId: input.customerId, quantity: input.quantity },
  });

  const row = await c.env.DB.prepare(`${QUOTE_SELECT} WHERE q.id = ?`).bind(id).first<QuoteFullRow>();
  return c.json({ ok: true, data: toQuoteMutationResponse(row!) }, 201);
});

/* ----------------------------- ویرایش پیش‌نویس ---------------------------- */

quotes.put('/:id', async (c) => {
  guard(c, 'edit_drafts');
  const auth = c.get('auth');
  const id = c.req.param('id');
  const existing = await c.env.DB.prepare('SELECT * FROM quotes WHERE id = ?').bind(id).first<QuoteFullRow>();
  if (!existing) throw notFound('استعلام یافت نشد.');
  if (existing.status === 'final') {
    throw conflict('استعلام نهایی‌شده قابل ویرایش مستقیم نیست. برای اصلاح، از آن کپی بگیرید.');
  }
  if (existing.status === 'cancelled') {
    throw conflict('استعلام لغوشده قابل ویرایش نیست.');
  }

  const body = parseBody(await c.req.json().catch(() => null));
  const settings = await loadSettings(c.env.DB);
  const { input } = parseQuoteFields(body, settings);
  assertCoverSheetSizeChosen(input.pricingOverrides);
  await ensureCustomer(c.env.DB, input.customerId);

  await c.env.DB.prepare(
    `UPDATE quotes SET customer_id = ?, width_mm = ?, length_mm = ?, base_height_mm = ?, lid_height_mm = ?, quantity = ?,
       board_rate_id = ?, lid_board_rate_id = ?, cover_rate_id = ?, waste_percent = ?, extra_cover_sheets = ?,
       four_color_print_enabled = ?, uv_enabled = ?, uv_area_width_cm = ?, uv_area_height_cm = ?, uv_film_cost_toman = ?,
       services_cost_toman = ?, print_cost_toman = ?, accessories_cost_toman = ?, other_cost_toman = ?,
       discount_toman = ?, profit_percent = ?, tax_enabled = ?, tax_percent = ?, manual_costs_confirmed = ?,
       internal_note = ?, customer_note = ?, pricing_overrides_json = ?, updated_at = ?
     WHERE id = ?`,
  )
    .bind(
      input.customerId,
      input.widthMm,
      input.lengthMm,
      input.baseHeightMm,
      input.lidHeightMm,
      input.quantity,
      input.boardRateId,
      input.lidBoardRateId ?? input.boardRateId,
      input.coverRateId,
      input.wastePercent,
      input.extraCoverSheets,
      input.fourColorPrintEnabled ? 1 : 0,
      input.uvEnabled ? 1 : 0,
      input.uvAreaWidthCm,
      input.uvAreaHeightCm,
      input.uvFilmCostToman,
      input.servicesCostToman,
      input.printCostToman,
      input.accessoriesCostToman,
      input.otherCostToman,
      input.discountToman,
      input.profitPercent,
      input.taxEnabled ? 1 : 0,
      input.taxPercent,
      input.manualCostsConfirmed ? 1 : 0,
      input.internalNote ?? null,
      input.customerNote ?? null,
      JSON.stringify(input.pricingOverrides ?? null),
      nowIso(),
      id,
    )
    .run();

  await writeAudit(c.env.DB, {
    actorId: auth.user.id,
    actorName: auth.user.fullName,
    action: 'quote.update_draft',
    entityType: 'quote',
    entityId: id,
    details: { quantity: input.quantity },
  });

  const row = await c.env.DB.prepare(`${QUOTE_SELECT} WHERE q.id = ?`).bind(id).first<QuoteFullRow>();
  return c.json({ ok: true, data: toQuoteMutationResponse(row!) });
});

/* ------------------------------ نهایی‌سازی ------------------------------- */

quotes.post('/:id/finalize', async (c) => {
  guard(c, 'finalize_quotes');
  const auth = c.get('auth');
  const id = c.req.param('id');
  const existing = await c.env.DB.prepare('SELECT * FROM quotes WHERE id = ?').bind(id).first<QuoteFullRow>();
  if (!existing) throw notFound('استعلام یافت نشد.');
  if (existing.status === 'final') throw conflict('این استعلام قبلاً نهایی شده است.');
  if (existing.status === 'cancelled') throw conflict('استعلام لغوشده قابل نهایی‌سازی نیست.');
  if (existing.manual_costs_confirmed !== 1) {
    throw validationError('برای نهایی‌سازی باید تأیید کنید که هزینه‌های دستی و خدمات بررسی شده است.', {
      manualCostsConfirmed: 'این تأیید الزامی است. سفارش فقط به‌صورت پیش‌نویس ذخیره می‌شود.',
    });
  }

  const quoteInput: QuoteInput = {
    customerId: existing.customer_id,
    widthMm: existing.width_mm,
    lengthMm: existing.length_mm,
    baseHeightMm: existing.base_height_mm,
    lidHeightMm: existing.lid_height_mm,
    quantity: existing.quantity,
    boardRateId: existing.board_rate_id,
    lidBoardRateId: existing.lid_board_rate_id ?? existing.board_rate_id,
    coverRateId: existing.cover_rate_id,
    wastePercent: existing.waste_percent,
    extraCoverSheets: existing.extra_cover_sheets,
    fourColorPrintEnabled: existing.four_color_print_enabled === 1,
    uvEnabled: existing.uv_enabled === 1,
    uvAreaWidthCm: existing.uv_area_width_cm,
    uvAreaHeightCm: existing.uv_area_height_cm,
    uvFilmCostToman: existing.uv_film_cost_toman,
    servicesCostToman: existing.services_cost_toman,
    printCostToman: existing.print_cost_toman,
    accessoriesCostToman: existing.accessories_cost_toman,
    otherCostToman: existing.other_cost_toman,
    discountToman: existing.discount_toman,
    profitPercent: existing.profit_percent,
    taxEnabled: existing.tax_enabled === 1,
    taxPercent: existing.tax_percent,
    pricingOverrides: parseOverridesJson(existing.pricing_overrides_json),
    manualCostsConfirmed: existing.manual_costs_confirmed === 1,
    internalNote: existing.internal_note,
    customerNote: existing.customer_note,
  };
  const input = engineInputFromQuoteInput(quoteInput);
  validateQuoteInput(input);

  const settings = await loadSettings(c.env.DB);
  const materials = withMaterialOverrides(
    await loadMaterials(c.env.DB, existing.board_rate_id, existing.lid_board_rate_id ?? existing.board_rate_id, existing.cover_rate_id),
    quoteInput.pricingOverrides,
  );
  const result = runEngine(input, settings, materials);

  if (!result.ok) {
    throw validationError('امکان نهایی‌سازی وجود ندارد.', {
      calculation: result.errors.join(' '),
    });
  }

  const timestamp = nowIso();
  const effFinal = resolveEffectivePricing(
    quoteInput.pricingOverrides,
    formulaConstantsFromSettings(settings),
    materialsForEngine(materials),
    settings,
  );
  const snapshotPayload: SnapshotPayload = {
    boardRate: materials.baseBoard,
    lidBoardRate: materials.lidBoard,
    coverRate: materials.cover,
    settings: { ...settings, ...effFinal.settings },
    constants: effFinal.constants,
    pricingOverrides: quoteInput.pricingOverrides ?? null,
    result,
  };

  await c.env.DB.batch([
    c.env.DB.prepare(
      `UPDATE quotes SET status = 'final', finalized_by = ?, finalized_at = ?, final_total_toman = ?, waste_percent = ?, updated_at = ?
       WHERE id = ? AND status = 'draft'`,
    ).bind(auth.user.id, timestamp, result.totals.finalTotalToman, result.quantities.wastePercent, timestamp, id),
    c.env.DB.prepare(
      `INSERT INTO quote_snapshots (id, quote_id, formulas_json, board_rate_json, cover_rate_json, settings_json, result_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (quote_id) DO UPDATE SET
         formulas_json = excluded.formulas_json,
         board_rate_json = excluded.board_rate_json,
         cover_rate_json = excluded.cover_rate_json,
         settings_json = excluded.settings_json,
         result_json = excluded.result_json,
         created_at = excluded.created_at`,
    ).bind(
      uuid(),
      id,
      JSON.stringify(snapshotPayload.constants),
      JSON.stringify(snapshotPayload.boardRate),
      JSON.stringify(snapshotPayload.coverRate),
      JSON.stringify(snapshotPayload.settings),
      JSON.stringify(snapshotPayload),
      timestamp,
    ),
  ]);

  await writeAudit(c.env.DB, {
    actorId: auth.user.id,
    actorName: auth.user.fullName,
    action: 'quote.finalize',
    entityType: 'quote',
    entityId: id,
    details: {
      number: existing.number,
      finalTotalToman: result.totals.finalTotalToman,
      constants: snapshotPayload.constants,
      boardRateId: materials.board.id,
      coverRateId: materials.cover.id,
      boardSheets: result.quantities.boardSheets,
      coverSheets: result.quantities.coverSheets,
    },
  });

  const row = await c.env.DB.prepare(`${QUOTE_SELECT} WHERE q.id = ?`).bind(id).first<QuoteFullRow>();
  return c.json({ ok: true, data: toQuoteMutationResponse(row!) });
});

/* -------------------------------- لغو ----------------------------------- */

quotes.post('/:id/cancel', async (c) => {
  guard(c, 'cancel_quotes');
  const auth = c.get('auth');
  const id = c.req.param('id');
  const existing = await c.env.DB.prepare('SELECT * FROM quotes WHERE id = ?').bind(id).first<QuoteFullRow>();
  if (!existing) throw notFound('استعلام یافت نشد.');
  if (existing.status === 'cancelled') throw conflict('این استعلام قبلاً لغو شده است.');

  await c.env.DB.prepare("UPDATE quotes SET status = 'cancelled', updated_at = ? WHERE id = ?")
    .bind(nowIso(), id)
    .run();
  await writeAudit(c.env.DB, {
    actorId: auth.user.id,
    actorName: auth.user.fullName,
    action: 'quote.cancel',
    entityType: 'quote',
    entityId: id,
    details: { number: existing.number, previousStatus: existing.status },
  });

  const row = await c.env.DB.prepare(`${QUOTE_SELECT} WHERE q.id = ?`).bind(id).first<QuoteFullRow>();
  return c.json({ ok: true, data: toQuoteMutationResponse(row!) });
});

/* -------------------------------- حذف کامل --------------------------------- */

quotes.delete('/:id', async (c) => {
  guard(c, 'delete_quotes');
  const auth = c.get('auth');
  const id = c.req.param('id');
  const existing = await c.env.DB.prepare('SELECT * FROM quotes WHERE id = ?').bind(id).first<QuoteFullRow>();
  if (!existing) throw notFound('استعلام یافت نشد.');

  // snapshot با ON DELETE CASCADE حذف می‌شود؛ ارجاع‌های revision_of با SET NULL خنثی می‌شوند
  await c.env.DB.prepare('DELETE FROM quotes WHERE id = ?').bind(id).run();
  await writeAudit(c.env.DB, {
    actorId: auth.user.id,
    actorName: auth.user.fullName,
    action: 'quote.delete',
    entityType: 'quote',
    entityId: id,
    details: {
      number: existing.number,
      previousStatus: existing.status,
      finalTotalToman: existing.final_total_toman ?? null,
    },
  });
  return c.json({ ok: true, data: { deleted: true } });
});

/* --------------------- کپی به پیش‌نویس جدید با نرخ‌های روز --------------------- */

quotes.post('/:id/duplicate', async (c) => {
  guard(c, 'create_quotes');
  const auth = c.get('auth');
  const id = c.req.param('id');
  const existing = await c.env.DB.prepare('SELECT * FROM quotes WHERE id = ?').bind(id).first<QuoteFullRow>();
  if (!existing) throw notFound('استعلام یافت نشد.');

  // نرخ‌های فعال فعلی؛ اگر نرخ قبلی هنوز فعال است از همان استفاده می‌شود
  const boardRow = await c.env.DB.prepare('SELECT * FROM board_rates WHERE id = ? AND active = 1')
    .bind(existing.board_rate_id)
    .first<BoardRateRow>();
  const fallbackBoard = await c.env.DB.prepare(
    'SELECT * FROM board_rates WHERE active = 1 ORDER BY effective_from DESC, created_at DESC LIMIT 1',
  ).first<BoardRateRow>();
  const lidBoardRow = await c.env.DB.prepare('SELECT * FROM board_rates WHERE id = ? AND active = 1')
    .bind(existing.lid_board_rate_id ?? existing.board_rate_id)
    .first<BoardRateRow>();
  const coverRow = await c.env.DB.prepare('SELECT * FROM cover_rates WHERE id = ? AND active = 1')
    .bind(existing.cover_rate_id)
    .first<CoverRateRow>();
  const fallbackCover = await c.env.DB.prepare(
    'SELECT * FROM cover_rates WHERE active = 1 ORDER BY effective_from DESC, created_at DESC LIMIT 1',
  ).first<CoverRateRow>();

  const board = boardRow ?? fallbackBoard;
  const lidBoard = lidBoardRow ?? fallbackBoard;
  const cover = coverRow ?? fallbackCover;
  if (!board || !lidBoard || !cover) {
    throw conflict('برای ساخت پیش‌نویس جدید حداقل یک نرخ فعال مقوا و یک نرخ فعال روکش لازم است.');
  }

  const settings = await loadSettings(c.env.DB);
  const input: QuoteInput = {
    customerId: existing.customer_id,
    widthMm: existing.width_mm,
    lengthMm: existing.length_mm,
    baseHeightMm: existing.base_height_mm,
    lidHeightMm: existing.lid_height_mm,
    quantity: existing.quantity,
    boardRateId: board.id,
    lidBoardRateId: lidBoard.id,
    coverRateId: cover.id,
    wastePercent: wastePercentForQuantity(existing.quantity, settings.coverWasteTiers),
    extraCoverSheets: existing.extra_cover_sheets,
    fourColorPrintEnabled: existing.four_color_print_enabled === 1,
    uvEnabled: existing.uv_enabled === 1,
    uvAreaWidthCm: existing.uv_area_width_cm,
    uvAreaHeightCm: existing.uv_area_height_cm,
    uvFilmCostToman: existing.uv_film_cost_toman,
    servicesCostToman: existing.services_cost_toman,
    printCostToman: existing.print_cost_toman,
    accessoriesCostToman: existing.accessories_cost_toman,
    otherCostToman: existing.other_cost_toman,
    discountToman: existing.discount_toman,
    profitPercent: existing.profit_percent,
    taxEnabled: existing.tax_enabled === 1,
    taxPercent: existing.tax_percent,
    pricingOverrides: parseOverridesJson(existing.pricing_overrides_json),
    // نرخ‌ها و شرایط نسخه جدید باید دوباره توسط پرسنل بررسی شوند.
    manualCostsConfirmed: false,
    internalNote: `کپی از ${existing.number}`,
    customerNote: existing.customer_note,
  };

  // استعلام‌های قدیمی بدون سایز صریح: سایز نرخ روکشِ جدید کپی می‌شود تا پیش‌نویس جدید ذخیره شود
  if (input.pricingOverrides?.cover?.sheetWidthMm === undefined || input.pricingOverrides?.cover?.sheetLengthMm === undefined) {
    input.pricingOverrides = {
      ...(input.pricingOverrides ?? {}),
      cover: {
        ...(input.pricingOverrides?.cover ?? {}),
        sheetWidthMm: cover.sheet_width_mm,
        sheetLengthMm: cover.sheet_length_mm,
      },
    };
  }

  const newId = await insertQuote(c.env.DB, {
    input,
    userId: auth.user.id,
    status: 'draft',
    revisionOf: existing.id,
  });

  await writeAudit(c.env.DB, {
    actorId: auth.user.id,
    actorName: auth.user.fullName,
    action: 'quote.duplicate',
    entityType: 'quote',
    entityId: newId,
    details: { from: existing.number, boardRateId: board.id, coverRateId: cover.id },
  });

  const row = await c.env.DB.prepare(`${QUOTE_SELECT} WHERE q.id = ?`).bind(newId).first<QuoteFullRow>();
  return c.json({ ok: true, data: toQuoteMutationResponse(row!) }, 201);
});

export default quotes;
