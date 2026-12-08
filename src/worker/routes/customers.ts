import { Hono } from 'hono';
import type { Env, AuthContext } from '../types';
import { notFound } from '../../shared/errors';
import { nowIso, uuid } from '../lib/util';
import { Validator, parseBody } from '../lib/validation';
import { mapCustomer, writeAudit, type CustomerRow } from '../lib/db';
import { clampInt } from '../lib/util';
import { requirePermission } from '../lib/access';

type AppEnv = { Bindings: Env; Variables: { auth: AuthContext } };

const customers = new Hono<AppEnv>();

customers.get('/', async (c) => {
  const auth = requirePermission(c.get('auth'), 'view_customers');
  const q = (c.req.query('q') ?? '').trim();
  const page = clampInt(c.req.query('page'), 1, 1000, 1);
  const pageSize = clampInt(c.req.query('pageSize'), 1, 100, 20);
  const offset = (page - 1) * pageSize;

  const like = `%${q.replace(/[%_]/g, (m) => `\\${m}`)}%`;
  const where = q ? `WHERE name LIKE ? ESCAPE '\\' OR phone LIKE ? ESCAPE '\\'` : '';
  const params = q ? [like, like] : [];

  const totalRow = await c.env.DB.prepare(`SELECT COUNT(*) AS count FROM customers ${where}`)
    .bind(...params)
    .first<{ count: number }>();
  const rows = await c.env.DB.prepare(
    `SELECT * FROM customers ${where} ORDER BY updated_at DESC LIMIT ? OFFSET ?`,
  )
    .bind(...params, pageSize, offset)
    .all<CustomerRow>();

  await Promise.resolve(auth);
  return c.json({
    ok: true,
    data: {
      items: (rows.results ?? []).map(mapCustomer),
      total: totalRow?.count ?? 0,
      page,
      pageSize,
    },
  });
});

customers.get('/:id', async (c) => {
  requirePermission(c.get('auth'), 'view_customers');
  const row = await c.env.DB.prepare('SELECT * FROM customers WHERE id = ?')
    .bind(c.req.param('id'))
    .first<CustomerRow>();
  if (!row) throw notFound('مشتری یافت نشد.');
  return c.json({ ok: true, data: mapCustomer(row) });
});

function customerFields(body: Record<string, unknown>, required: boolean) {
  const v = new Validator(body);
  const name = v.string('name', 'نام شخص یا شرکت', { required, min: 2, max: 200 });
  const phone = v.string('phone', 'شماره تماس', { max: 40 });
  const address = v.string('address', 'آدرس', { max: 500 });
  const note = v.string('note', 'توضیحات', { max: 1000 });
  v.throwIfInvalid();
  return { name, phone, address, note };
}

customers.post('/', async (c) => {
  const auth = requirePermission(c.get('auth'), 'manage_customers');
  const body = parseBody(await c.req.json().catch(() => null));
  const fields = customerFields(body, true);
  const id = uuid();
  const timestamp = nowIso();
  await c.env.DB.prepare(
    'INSERT INTO customers (id, name, phone, address, note, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
  )
    .bind(id, fields.name!, fields.phone ?? null, fields.address ?? null, fields.note ?? null, timestamp, timestamp)
    .run();

  await writeAudit(c.env.DB, {
    actorId: auth.user.id,
    actorName: auth.user.fullName,
    action: 'customer.create',
    entityType: 'customer',
    entityId: id,
    details: { name: fields.name },
  });

  const row = await c.env.DB.prepare('SELECT * FROM customers WHERE id = ?').bind(id).first<CustomerRow>();
  return c.json({ ok: true, data: mapCustomer(row!) }, 201);
});

customers.put('/:id', async (c) => {
  const auth = requirePermission(c.get('auth'), 'manage_customers');
  const id = c.req.param('id');
  const existing = await c.env.DB.prepare('SELECT * FROM customers WHERE id = ?').bind(id).first<CustomerRow>();
  if (!existing) throw notFound('مشتری یافت نشد.');

  const body = parseBody(await c.req.json().catch(() => null));
  const fields = customerFields(body, true);

  await c.env.DB.prepare('UPDATE customers SET name = ?, phone = ?, address = ?, note = ?, updated_at = ? WHERE id = ?')
    .bind(fields.name!, fields.phone ?? null, fields.address ?? null, fields.note ?? null, nowIso(), id)
    .run();

  await writeAudit(c.env.DB, {
    actorId: auth.user.id,
    actorName: auth.user.fullName,
    action: 'customer.update',
    entityType: 'customer',
    entityId: id,
    details: { name: fields.name },
  });

  const row = await c.env.DB.prepare('SELECT * FROM customers WHERE id = ?').bind(id).first<CustomerRow>();
  return c.json({ ok: true, data: mapCustomer(row!) });
});

export default customers;
