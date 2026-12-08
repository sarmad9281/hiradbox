import { Hono } from 'hono';
import type { Env } from '../types';

const health = new Hono<{ Bindings: Env }>();

health.get('/', async (c) => {
  let databaseOk = false;
  try {
    const row = await c.env.DB.prepare('SELECT 1 AS ok').first<{ ok: number }>();
    databaseOk = row?.ok === 1;
  } catch {
    databaseOk = false;
  }
  return c.json({
    ok: true,
    data: {
      status: databaseOk ? 'ok' : 'degraded',
      database: databaseOk ? 'ok' : 'error',
      time: new Date().toISOString(),
      version: '1.0.0',
    },
  });
});

export default health;
