import { Hono } from 'hono';
import type { Context } from 'hono';
import type { Env } from '../types';

const health = new Hono<{ Bindings: Env }>();
const REQUIRED_TABLES = 3;
const MIN_SESSION_SECRET_LENGTH = 16;

async function checkReadiness(env: Env) {
  let databaseOk = false;
  try {
    const row = await env.DB.prepare(
      `SELECT COUNT(*) AS table_count
         FROM sqlite_master
        WHERE type = 'table'
          AND name IN ('users', 'app_settings', 'quotes')`,
    ).first<{ table_count: number }>();
    databaseOk = row?.table_count === REQUIRED_TABLES;
  } catch {
    databaseOk = false;
  }

  const authenticationOk =
    typeof env.SESSION_SECRET === 'string' && env.SESSION_SECRET.length >= MIN_SESSION_SECRET_LENGTH;
  const ready = databaseOk && authenticationOk;

  return {
    ready,
    data: {
      status: ready ? 'ok' : 'degraded',
      database: databaseOk ? 'ok' : 'error',
      authentication: authenticationOk ? 'configured' : 'misconfigured',
      time: new Date().toISOString(),
      version: '1.0.0',
    },
  };
}

// Liveness only answers whether the Worker process can receive requests.
health.get('/live', (c) => c.json({ ok: true, data: { status: 'alive' } }));

// Readiness also checks the app's required D1 schema and auth secret. This catches
// successful-but-incomplete deployments before users encounter login/database errors.
const readinessHandler = async (c: Context<{ Bindings: Env }>) => {
  const readiness = await checkReadiness(c.env);
  return c.json({ ok: true, data: readiness.data }, readiness.ready ? 200 : 503);
};

health.get('/', readinessHandler);
health.get('/ready', readinessHandler);

export default health;
