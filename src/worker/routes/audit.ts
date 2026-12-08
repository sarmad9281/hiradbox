import { Hono } from 'hono';
import type { Env, AuthContext } from '../types';
import { forbidden } from '../../shared/errors';
import { clampInt } from '../lib/util';

type AppEnv = { Bindings: Env; Variables: { auth: AuthContext } };

const audit = new Hono<AppEnv>();

audit.get('/', async (c) => {
  const auth = c.get('auth');
  if (auth.user.role !== 'admin') throw forbidden('مشاهده گزارش رویدادها فقط برای مدیر مجاز است.');
  const page = clampInt(c.req.query('page'), 1, 10000, 1);
  const pageSize = clampInt(c.req.query('pageSize'), 1, 100, 50);
  const offset = (page - 1) * pageSize;

  const total = await c.env.DB.prepare('SELECT COUNT(*) AS count FROM audit_logs').first<{ count: number }>();
  const rows = await c.env.DB.prepare(
    'SELECT id, actor_name, action, entity_type, entity_id, details_json, created_at FROM audit_logs ORDER BY created_at DESC LIMIT ? OFFSET ?',
  )
    .bind(pageSize, offset)
    .all<{
      id: string;
      actor_name: string | null;
      action: string;
      entity_type: string;
      entity_id: string | null;
      details_json: string | null;
      created_at: string;
    }>();

  return c.json({
    ok: true,
    data: {
      items: (rows.results ?? []).map((row) => ({
        id: row.id,
        actorName: row.actor_name,
        action: row.action,
        entityType: row.entity_type,
        entityId: row.entity_id,
        details: row.details_json ? (JSON.parse(row.details_json) as unknown) : null,
        createdAt: row.created_at,
      })),
      total: total?.count ?? 0,
      page,
      pageSize,
    },
  });
});

export default audit;
