import { Hono } from 'hono';
import type { Env, AuthContext } from '../types';
import { QUOTE_SELECT, type QuoteFullRow } from '../lib/db';

type AppEnv = { Bindings: Env; Variables: { auth: AuthContext } };

const dashboard = new Hono<AppEnv>();

dashboard.get('/', async (c) => {
  const now = new Date();
  const startOfToday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())).toISOString();
  const startOfMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();

  const [todayRow, monthRow, customersRow, boardRow, coverRow, recentRows] = await Promise.all([
    c.env.DB.prepare("SELECT COUNT(*) AS count FROM quotes WHERE created_at >= ? AND status <> 'cancelled'")
      .bind(startOfToday)
      .first<{ count: number }>(),
    c.env.DB.prepare("SELECT COUNT(*) AS count FROM quotes WHERE created_at >= ? AND status <> 'cancelled'")
      .bind(startOfMonth)
      .first<{ count: number }>(),
    c.env.DB.prepare('SELECT COUNT(*) AS count FROM customers').first<{ count: number }>(),
    c.env.DB.prepare('SELECT COUNT(*) AS count FROM board_rates WHERE active = 1').first<{ count: number }>(),
    c.env.DB.prepare('SELECT COUNT(*) AS count FROM cover_rates WHERE active = 1').first<{ count: number }>(),
    c.env.DB.prepare(`${QUOTE_SELECT} ORDER BY q.created_at DESC LIMIT 6`).all<QuoteFullRow>(),
  ]);

  const warnings: string[] = [];
  if ((boardRow?.count ?? 0) === 0) {
    warnings.push('هیچ نرخ مقوای فعالی ثبت نشده است. برای ثبت استعلام ابتدا نرخ مقوا ثبت کنید.');
  }
  if ((coverRow?.count ?? 0) === 0) {
    warnings.push('هیچ نرخ روکش فعالی ثبت نشده است. برای ثبت استعلام ابتدا نرخ روکش ثبت کنید.');
  }

  return c.json({
    ok: true,
    data: {
      todayQuotes: todayRow?.count ?? 0,
      monthQuotes: monthRow?.count ?? 0,
      totalCustomers: customersRow?.count ?? 0,
      activeBoardRates: boardRow?.count ?? 0,
      activeCoverRates: coverRow?.count ?? 0,
      recentQuotes: (recentRows.results ?? []).map((row) => ({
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
      })),
      warnings,
    },
  });
});

export default dashboard;
