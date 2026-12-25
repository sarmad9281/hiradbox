import { Hono } from 'hono';
import type { Env, AuthContext } from '../types';
import { conflict, notFound, validationError } from '../../shared/errors';
import { nowIso, uuid } from '../lib/util';
import { Validator, parseBody } from '../lib/validation';
import { mapBoardRate, mapCoverRate, mapCoverSheetSize, writeAudit, type BoardRateRow, type CoverRateRow, type CoverSheetSizeRow } from '../lib/db';
import { requirePermission } from '../lib/access';

type AppEnv = { Bindings: Env; Variables: { auth: AuthContext } };

const rates = new Hono<AppEnv>();

/** مشاهده نرخ‌ها */
function assertViewer(c: { get: (key: 'auth') => AuthContext }): AuthContext {
  return requirePermission(c.get('auth'), 'view_rates');
}

/** تغییر نرخ‌ها */
function assertEditor(c: { get: (key: 'auth') => AuthContext }): AuthContext {
  return requirePermission(c.get('auth'), 'manage_rates');
}

/* ------------------------------- نرخ مقوا -------------------------------- */

rates.get('/board', async (c) => {
  assertViewer(c);
  const includeInactive = c.req.query('includeInactive') === '1';
  const rows = await c.env.DB.prepare(
    `SELECT * FROM board_rates ${includeInactive ? '' : 'WHERE active = 1'} ORDER BY active DESC, effective_from DESC, created_at DESC`,
  ).all<BoardRateRow>();
  return c.json({ ok: true, data: (rows.results ?? []).map(mapBoardRate) });
});

rates.get('/board/:id', async (c) => {
  assertViewer(c);
  const row = await c.env.DB.prepare('SELECT * FROM board_rates WHERE id = ?')
    .bind(c.req.param('id'))
    .first<BoardRateRow>();
  if (!row) throw notFound('نرخ مقوا یافت نشد.');
  return c.json({ ok: true, data: mapBoardRate(row) });
});

function boardFields(body: Record<string, unknown>) {
  const v = new Validator(body);
  const title = v.string('title', 'عنوان نرخ', { required: true, min: 2, max: 150 });
  const thicknessMm = v.number('thicknessMm', 'ضخامت', { required: true });
  const sheetWidthMm = v.number('sheetWidthMm', 'عرض ورق', { required: true, min: 1, max: 5000 });
  const sheetLengthMm = v.number('sheetLengthMm', 'طول ورق', { required: true, min: 1, max: 5000 });
  const pricePerKgToman = v.number('pricePerKgToman', 'قیمت هر کیلو', { required: true, min: 0, max: 1_000_000_000, integer: true });
  const sheetWeightKg = v.number('sheetWeightKg', 'وزن هر ورق', { required: true, min: 0.0001, max: 500 });
  const moldCostToman = v.number('moldCostToman', 'هزینه ساخت قالب', { min: 0, max: 1_000_000_000, integer: true });
  const effectiveFrom = v.isoDate('effectiveFrom', 'تاریخ مؤثر', { required: true });
  const active = v.boolean('active');
  const note = v.string('note', 'توضیحات', { max: 500 });
  v.throwIfInvalid();

  if (thicknessMm !== 1.5 && thicknessMm !== 2) {
    throw validationError('اطلاعات ارسالی معتبر نیست.', { thicknessMm: 'ضخامت مقوا باید ۱.۵ یا ۲ میلی‌متر باشد.' });
  }

  return {
    title: title!,
    thicknessMm: thicknessMm!,
    sheetWidthMm: Math.round(sheetWidthMm!),
    sheetLengthMm: Math.round(sheetLengthMm!),
    pricePerKgToman: Math.round(pricePerKgToman!),
    sheetWeightKg: sheetWeightKg!,
    moldCostToman: Math.round(moldCostToman ?? 0),
    effectiveFrom: effectiveFrom!,
    active: active ?? true,
    note: note ?? null,
  };
}

rates.post('/board', async (c) => {
  const auth = assertEditor(c);
  const body = parseBody(await c.req.json().catch(() => null));
  const fields = boardFields(body);
  const id = uuid();
  const timestamp = nowIso();

  await c.env.DB.prepare(
    `INSERT INTO board_rates (id, title, thickness_mm, sheet_width_mm, sheet_length_mm, price_per_kg_toman, sheet_weight_kg, mold_cost_toman, effective_from, active, note, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      id,
      fields.title,
      fields.thicknessMm,
      fields.sheetWidthMm,
      fields.sheetLengthMm,
      fields.pricePerKgToman,
      fields.sheetWeightKg,
      fields.moldCostToman,
      fields.effectiveFrom,
      fields.active ? 1 : 0,
      fields.note,
      timestamp,
      timestamp,
    )
    .run();

  await writeAudit(c.env.DB, {
    actorId: auth.user.id,
    actorName: auth.user.fullName,
    action: 'board_rate.create',
    entityType: 'board_rate',
    entityId: id,
    details: fields,
  });

  const row = await c.env.DB.prepare('SELECT * FROM board_rates WHERE id = ?').bind(id).first<BoardRateRow>();
  return c.json({ ok: true, data: mapBoardRate(row!) }, 201);
});

rates.put('/board/:id', async (c) => {
  const auth = assertEditor(c);
  const id = c.req.param('id');
  const existing = await c.env.DB.prepare('SELECT * FROM board_rates WHERE id = ?').bind(id).first<BoardRateRow>();
  if (!existing) throw notFound('نرخ مقوا یافت نشد.');

  const body = parseBody(await c.req.json().catch(() => null));
  const fields = boardFields(body);

  const used = await c.env.DB.prepare('SELECT COUNT(*) AS count FROM quotes WHERE board_rate_id = ?')
    .bind(id)
    .first<{ count: number }>();
  const immutableFieldsChanged =
    existing.title !== fields.title ||
    existing.thickness_mm !== fields.thicknessMm ||
    existing.sheet_width_mm !== fields.sheetWidthMm ||
    existing.sheet_length_mm !== fields.sheetLengthMm ||
    existing.price_per_kg_toman !== fields.pricePerKgToman ||
    existing.sheet_weight_kg !== fields.sheetWeightKg ||
    (existing.mold_cost_toman ?? 0) !== fields.moldCostToman ||
    existing.effective_from !== fields.effectiveFrom ||
    (existing.note ?? '') !== (fields.note ?? '');
  if ((used?.count ?? 0) > 0 && immutableFieldsChanged) {
    throw conflict('این نرخ در استعلام استفاده شده و سابقه آن قابل تغییر نیست. نسخه جدید نرخ بسازید.');
  }

  await c.env.DB.prepare(
    `UPDATE board_rates SET title = ?, thickness_mm = ?, sheet_width_mm = ?, sheet_length_mm = ?, price_per_kg_toman = ?,
       sheet_weight_kg = ?, mold_cost_toman = ?, effective_from = ?, active = ?, note = ?, updated_at = ? WHERE id = ?`,
  )
    .bind(
      fields.title,
      fields.thicknessMm,
      fields.sheetWidthMm,
      fields.sheetLengthMm,
      fields.pricePerKgToman,
      fields.sheetWeightKg,
      fields.moldCostToman,
      fields.effectiveFrom,
      fields.active ? 1 : 0,
      fields.note,
      nowIso(),
      id,
    )
    .run();

  const changes: Record<string, unknown> = {};
  if (existing.price_per_kg_toman !== fields.pricePerKgToman) {
    changes.pricePerKgToman = { from: existing.price_per_kg_toman, to: fields.pricePerKgToman };
  }
  if (existing.sheet_weight_kg !== fields.sheetWeightKg) {
    changes.sheetWeightKg = { from: existing.sheet_weight_kg, to: fields.sheetWeightKg };
  }
  if ((existing.mold_cost_toman ?? 0) !== fields.moldCostToman) {
    changes.moldCostToman = { from: existing.mold_cost_toman ?? 0, to: fields.moldCostToman };
  }
  if ((existing.active === 1) !== fields.active) changes.active = fields.active;
  if (existing.effective_from !== fields.effectiveFrom) {
    changes.effectiveFrom = { from: existing.effective_from, to: fields.effectiveFrom };
  }

  await writeAudit(c.env.DB, {
    actorId: auth.user.id,
    actorName: auth.user.fullName,
    action: 'board_rate.update',
    entityType: 'board_rate',
    entityId: id,
    details: changes,
  });

  const row = await c.env.DB.prepare('SELECT * FROM board_rates WHERE id = ?').bind(id).first<BoardRateRow>();
  return c.json({ ok: true, data: mapBoardRate(row!) });
});

/** ساخت نسخه جدید از یک نرخ (تاریخچه حفظ می‌شود) */
rates.post('/board/:id/version', async (c) => {
  const auth = assertEditor(c);
  const id = c.req.param('id');
  const existing = await c.env.DB.prepare('SELECT * FROM board_rates WHERE id = ?').bind(id).first<BoardRateRow>();
  if (!existing) throw notFound('نرخ مقوا یافت نشد.');

  const body = parseBody(await c.req.json().catch(() => null));
  const v = new Validator(body);
  const pricePerKgToman = v.number('pricePerKgToman', 'قیمت هر کیلو', { required: true, min: 0, max: 1_000_000_000, integer: true });
  const sheetWeightKg = v.number('sheetWeightKg', 'وزن هر ورق', { min: 0.0001, max: 500 });
  const moldCostToman = v.number('moldCostToman', 'هزینه ساخت قالب', { min: 0, max: 1_000_000_000, integer: true });
  const effectiveFrom = v.isoDate('effectiveFrom', 'تاریخ مؤثر', { required: true });
  v.throwIfInvalid();

  const newId = uuid();
  const timestamp = nowIso();
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE board_rates SET active = 0, updated_at = ? WHERE id = ? AND active = 1').bind(
      timestamp,
      existing.id,
    ),
    c.env.DB
      .prepare(
        `INSERT INTO board_rates (id, title, thickness_mm, sheet_width_mm, sheet_length_mm, price_per_kg_toman, sheet_weight_kg, mold_cost_toman, effective_from, active, note, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
      )
      .bind(
        newId,
        existing.title,
        existing.thickness_mm,
        existing.sheet_width_mm,
        existing.sheet_length_mm,
        Math.round(pricePerKgToman!),
        sheetWeightKg ?? existing.sheet_weight_kg,
        Math.round(moldCostToman ?? existing.mold_cost_toman ?? 0),
        effectiveFrom!,
        existing.note,
        timestamp,
        timestamp,
      ),
  ]);

  await writeAudit(c.env.DB, {
    actorId: auth.user.id,
    actorName: auth.user.fullName,
    action: 'board_rate.new_version',
    entityType: 'board_rate',
    entityId: newId,
    details: {
      previousId: existing.id,
      pricePerKgToman: { from: existing.price_per_kg_toman, to: Math.round(pricePerKgToman!) },
      moldCostToman: { from: existing.mold_cost_toman ?? 0, to: Math.round(moldCostToman ?? existing.mold_cost_toman ?? 0) },
      effectiveFrom,
    },
  });

  const row = await c.env.DB.prepare('SELECT * FROM board_rates WHERE id = ?').bind(newId).first<BoardRateRow>();
  return c.json({ ok: true, data: mapBoardRate(row!) }, 201);
});

rates.delete('/board/:id', async (c) => {
  const auth = assertEditor(c);
  const id = c.req.param('id');
  const existing = await c.env.DB.prepare('SELECT * FROM board_rates WHERE id = ?').bind(id).first<BoardRateRow>();
  if (!existing) throw notFound('نرخ مقوا یافت نشد.');

  const used = await c.env.DB.prepare('SELECT COUNT(*) AS count FROM quotes WHERE board_rate_id = ?')
    .bind(id)
    .first<{ count: number }>();
  if ((used?.count ?? 0) > 0) {
    throw conflict('این نرخ در استعلام‌ها استفاده شده و قابل حذف نیست. آن را غیرفعال کنید.');
  }

  await c.env.DB.prepare('DELETE FROM board_rates WHERE id = ?').bind(id).run();
  await writeAudit(c.env.DB, {
    actorId: auth.user.id,
    actorName: auth.user.fullName,
    action: 'board_rate.delete',
    entityType: 'board_rate',
    entityId: id,
    details: { title: existing.title },
  });
  return c.json({ ok: true, data: { deleted: true } });
});

/* ------------------------------- نرخ روکش -------------------------------- */

rates.get('/cover', async (c) => {
  assertViewer(c);
  const includeInactive = c.req.query('includeInactive') === '1';
  const rows = await c.env.DB.prepare(
    `SELECT * FROM cover_rates ${includeInactive ? '' : 'WHERE active = 1'} ORDER BY active DESC, effective_from DESC, created_at DESC`,
  ).all<CoverRateRow>();
  return c.json({ ok: true, data: (rows.results ?? []).map(mapCoverRate) });
});

rates.get('/cover/:id', async (c) => {
  assertViewer(c);
  const row = await c.env.DB.prepare('SELECT * FROM cover_rates WHERE id = ?')
    .bind(c.req.param('id'))
    .first<CoverRateRow>();
  if (!row) throw notFound('نرخ روکش یافت نشد.');
  return c.json({ ok: true, data: mapCoverRate(row) });
});

function coverFields(body: Record<string, unknown>) {
  const v = new Validator(body);
  const title = v.string('title', 'عنوان روکش', { required: true, min: 2, max: 150 });
  const kind = v.enumValue('kind', 'نوع روکش', ['glossy', 'fantasy', 'printed', 'custom'] as const, { required: true });
  const sheetWidthMm = v.number('sheetWidthMm', 'عرض شیت', { required: true, min: 1, max: 5000 });
  const sheetLengthMm = v.number('sheetLengthMm', 'طول شیت', { required: true, min: 1, max: 5000 });
  const pricePerSheetToman = v.number('pricePerSheetToman', 'قیمت هر شیت', {
    required: kind !== 'glossy',
    min: kind === 'glossy' ? 0 : 1,
    max: 1_000_000_000,
    integer: true,
  });
  const effectiveFrom = v.isoDate('effectiveFrom', 'تاریخ مؤثر', { required: true });
  const active = v.boolean('active');
  const note = v.string('note', 'توضیحات', { max: 500 });
  v.throwIfInvalid();
  return {
    title: title!,
    kind: kind!,
    sheetWidthMm: Math.round(sheetWidthMm!),
    sheetLengthMm: Math.round(sheetLengthMm!),
    pricePerSheetToman: Math.round(pricePerSheetToman ?? 0),
    effectiveFrom: effectiveFrom!,
    active: active ?? true,
    note: note ?? null,
  };
}

rates.post('/cover', async (c) => {
  const auth = assertEditor(c);
  const body = parseBody(await c.req.json().catch(() => null));
  const fields = coverFields(body);
  const id = uuid();
  const timestamp = nowIso();
  await c.env.DB.prepare(
    `INSERT INTO cover_rates (id, title, kind, sheet_width_mm, sheet_length_mm, price_per_sheet_toman, effective_from, active, note, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      id,
      fields.title,
      fields.kind,
      fields.sheetWidthMm,
      fields.sheetLengthMm,
      fields.pricePerSheetToman,
      fields.effectiveFrom,
      fields.active ? 1 : 0,
      fields.note,
      timestamp,
      timestamp,
    )
    .run();

  await writeAudit(c.env.DB, {
    actorId: auth.user.id,
    actorName: auth.user.fullName,
    action: 'cover_rate.create',
    entityType: 'cover_rate',
    entityId: id,
    details: fields,
  });

  const row = await c.env.DB.prepare('SELECT * FROM cover_rates WHERE id = ?').bind(id).first<CoverRateRow>();
  return c.json({ ok: true, data: mapCoverRate(row!) }, 201);
});

rates.put('/cover/:id', async (c) => {
  const auth = assertEditor(c);
  const id = c.req.param('id');
  const existing = await c.env.DB.prepare('SELECT * FROM cover_rates WHERE id = ?').bind(id).first<CoverRateRow>();
  if (!existing) throw notFound('نرخ روکش یافت نشد.');

  const body = parseBody(await c.req.json().catch(() => null));
  const fields = coverFields(body);

  const used = await c.env.DB.prepare('SELECT COUNT(*) AS count FROM quotes WHERE cover_rate_id = ?')
    .bind(id)
    .first<{ count: number }>();
  const immutableFieldsChanged =
    existing.title !== fields.title ||
    existing.kind !== fields.kind ||
    existing.sheet_width_mm !== fields.sheetWidthMm ||
    existing.sheet_length_mm !== fields.sheetLengthMm ||
    existing.price_per_sheet_toman !== fields.pricePerSheetToman ||
    existing.effective_from !== fields.effectiveFrom ||
    (existing.note ?? '') !== (fields.note ?? '');
  if ((used?.count ?? 0) > 0 && immutableFieldsChanged) {
    throw conflict('این نرخ در استعلام استفاده شده و سابقه آن قابل تغییر نیست. نسخه جدید نرخ بسازید.');
  }

  await c.env.DB.prepare(
    `UPDATE cover_rates SET title = ?, kind = ?, sheet_width_mm = ?, sheet_length_mm = ?, price_per_sheet_toman = ?,
       effective_from = ?, active = ?, note = ?, updated_at = ? WHERE id = ?`,
  )
    .bind(
      fields.title,
      fields.kind,
      fields.sheetWidthMm,
      fields.sheetLengthMm,
      fields.pricePerSheetToman,
      fields.effectiveFrom,
      fields.active ? 1 : 0,
      fields.note,
      nowIso(),
      id,
    )
    .run();

  const changes: Record<string, unknown> = {};
  if (existing.price_per_sheet_toman !== fields.pricePerSheetToman) {
    changes.pricePerSheetToman = { from: existing.price_per_sheet_toman, to: fields.pricePerSheetToman };
  }
  if ((existing.active === 1) !== fields.active) changes.active = fields.active;

  await writeAudit(c.env.DB, {
    actorId: auth.user.id,
    actorName: auth.user.fullName,
    action: 'cover_rate.update',
    entityType: 'cover_rate',
    entityId: id,
    details: changes,
  });

  const row = await c.env.DB.prepare('SELECT * FROM cover_rates WHERE id = ?').bind(id).first<CoverRateRow>();
  return c.json({ ok: true, data: mapCoverRate(row!) });
});

rates.post('/cover/:id/version', async (c) => {
  const auth = assertEditor(c);
  const id = c.req.param('id');
  const existing = await c.env.DB.prepare('SELECT * FROM cover_rates WHERE id = ?').bind(id).first<CoverRateRow>();
  if (!existing) throw notFound('نرخ روکش یافت نشد.');

  const body = parseBody(await c.req.json().catch(() => null));
  const v = new Validator(body);
  const pricePerSheetToman = v.number('pricePerSheetToman', 'قیمت هر شیت', {
    required: true,
    min: 0,
    max: 1_000_000_000,
    integer: true,
  });
  const effectiveFrom = v.isoDate('effectiveFrom', 'تاریخ مؤثر', { required: true });
  v.throwIfInvalid();

  const newId = uuid();
  const timestamp = nowIso();
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE cover_rates SET active = 0, updated_at = ? WHERE id = ? AND active = 1').bind(
      timestamp,
      existing.id,
    ),
    c.env.DB
      .prepare(
        `INSERT INTO cover_rates (id, title, kind, sheet_width_mm, sheet_length_mm, price_per_sheet_toman, effective_from, active, note, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
      )
      .bind(
        newId,
        existing.title,
        existing.kind,
        existing.sheet_width_mm,
        existing.sheet_length_mm,
        Math.round(pricePerSheetToman!),
        effectiveFrom!,
        existing.note,
        timestamp,
        timestamp,
      ),
  ]);

  await writeAudit(c.env.DB, {
    actorId: auth.user.id,
    actorName: auth.user.fullName,
    action: 'cover_rate.new_version',
    entityType: 'cover_rate',
    entityId: newId,
    details: { previousId: existing.id, pricePerSheetToman: Math.round(pricePerSheetToman!), effectiveFrom },
  });

  const row = await c.env.DB.prepare('SELECT * FROM cover_rates WHERE id = ?').bind(newId).first<CoverRateRow>();
  return c.json({ ok: true, data: mapCoverRate(row!) }, 201);
});

rates.delete('/cover/:id', async (c) => {
  const auth = assertEditor(c);
  const id = c.req.param('id');
  const existing = await c.env.DB.prepare('SELECT * FROM cover_rates WHERE id = ?').bind(id).first<CoverRateRow>();
  if (!existing) throw notFound('نرخ روکش یافت نشد.');

  const used = await c.env.DB.prepare('SELECT COUNT(*) AS count FROM quotes WHERE cover_rate_id = ?')
    .bind(id)
    .first<{ count: number }>();
  if ((used?.count ?? 0) > 0) {
    throw conflict('این نرخ در استعلام‌ها استفاده شده و قابل حذف نیست. آن را غیرفعال کنید.');
  }
  await c.env.DB.prepare('DELETE FROM cover_rates WHERE id = ?').bind(id).run();
  await writeAudit(c.env.DB, {
    actorId: auth.user.id,
    actorName: auth.user.fullName,
    action: 'cover_rate.delete',
    entityType: 'cover_rate',
    entityId: id,
    details: { title: existing.title },
  });
  return c.json({ ok: true, data: { deleted: true } });
});

/* ------------------------- سایزهای شیت روکش ------------------------ */

function parseCoverSheetSizeFields(
  body: Record<string, unknown>,
  previous?: CoverSheetSizeRow,
): { widthMm: number; heightMm: number; pricePerSheetToman: number | null; active: boolean } {
  const v = new Validator(body);
  const widthMm = v.number('widthMm', 'عرض شیت روکش', { required: true, min: 1, max: 5000, integer: true });
  const heightMm = v.number('heightMm', 'طول شیت روکش', { required: true, min: 1, max: 5000, integer: true });
  const priceRaw = body.pricePerSheetToman;
  const pricePerSheetToman =
    priceRaw === undefined
      ? previous
        ? (previous.price_per_sheet_toman ?? null)
        : null
      : priceRaw === null || priceRaw === ''
        ? null
        : v.number('pricePerSheetToman', 'قیمت هر شیت روکش', { min: 0, max: 1_000_000_000, integer: true }) ?? null;
  const active = v.boolean('active') ?? (previous ? previous.active === 1 : true);
  v.throwIfInvalid();
  return { widthMm: widthMm!, heightMm: heightMm!, pricePerSheetToman, active };
}

rates.get('/cover-sizes', async (c) => {
  assertViewer(c);
  const includeInactive = c.req.query('includeInactive') === '1';
  const rows = await c.env.DB.prepare(
    `SELECT * FROM cover_sheet_sizes ${includeInactive ? '' : 'WHERE active = 1'} ORDER BY active DESC, width_mm ASC, height_mm ASC`,
  ).all<CoverSheetSizeRow>();
  return c.json({ ok: true, data: (rows.results ?? []).map(mapCoverSheetSize) });
});

rates.post('/cover-sizes', async (c) => {
  const auth = assertEditor(c);
  const body = parseBody(await c.req.json().catch(() => null));
  const fields = parseCoverSheetSizeFields(body);
  const id = uuid();
  const timestamp = nowIso();
  await c.env.DB.prepare(
    `INSERT INTO cover_sheet_sizes (id, width_mm, height_mm, price_per_sheet_toman, active, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(id, fields.widthMm, fields.heightMm, fields.pricePerSheetToman, fields.active ? 1 : 0, timestamp, timestamp)
    .run();
  await writeAudit(c.env.DB, {
    actorId: auth.user.id,
    actorName: auth.user.fullName,
    action: 'cover_sheet_size.create',
    entityType: 'cover_sheet_size',
    entityId: id,
    details: fields,
  });
  const row = await c.env.DB.prepare('SELECT * FROM cover_sheet_sizes WHERE id = ?').bind(id).first<CoverSheetSizeRow>();
  return c.json({ ok: true, data: mapCoverSheetSize(row!) }, 201);
});

rates.put('/cover-sizes/:id', async (c) => {
  const auth = assertEditor(c);
  const id = c.req.param('id');
  const existing = await c.env.DB.prepare('SELECT * FROM cover_sheet_sizes WHERE id = ?').bind(id).first<CoverSheetSizeRow>();
  if (!existing) throw notFound('سایز شیت روکش یافت نشد.');
  const body = parseBody(await c.req.json().catch(() => null));
  const fields = parseCoverSheetSizeFields(body, existing);
  await c.env.DB.prepare(
    `UPDATE cover_sheet_sizes SET width_mm = ?, height_mm = ?, price_per_sheet_toman = ?, active = ?, updated_at = ? WHERE id = ?`,
  )
    .bind(fields.widthMm, fields.heightMm, fields.pricePerSheetToman, fields.active ? 1 : 0, nowIso(), id)
    .run();
  await writeAudit(c.env.DB, {
    actorId: auth.user.id,
    actorName: auth.user.fullName,
    action: 'cover_sheet_size.update',
    entityType: 'cover_sheet_size',
    entityId: id,
    details: fields,
  });
  const row = await c.env.DB.prepare('SELECT * FROM cover_sheet_sizes WHERE id = ?').bind(id).first<CoverSheetSizeRow>();
  return c.json({ ok: true, data: mapCoverSheetSize(row!) });
});

rates.delete('/cover-sizes/:id', async (c) => {
  const auth = assertEditor(c);
  const id = c.req.param('id');
  const existing = await c.env.DB.prepare('SELECT * FROM cover_sheet_sizes WHERE id = ?').bind(id).first<CoverSheetSizeRow>();
  if (!existing) throw notFound('سایز شیت روکش یافت نشد.');
  await c.env.DB.prepare('DELETE FROM cover_sheet_sizes WHERE id = ?').bind(id).run();
  await writeAudit(c.env.DB, {
    actorId: auth.user.id,
    actorName: auth.user.fullName,
    action: 'cover_sheet_size.delete',
    entityType: 'cover_sheet_size',
    entityId: id,
    details: { widthMm: existing.width_mm, heightMm: existing.height_mm },
  });
  return c.json({ ok: true, data: { deleted: true } });
});

export default rates;
