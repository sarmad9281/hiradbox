import { Hono } from 'hono';
import type { Env, AuthContext } from '../types';
import { QUOTE_SELECT, type QuoteFullRow } from '../lib/db';
import { hasPermission } from '../../shared/permissions';

type AppEnv = { Bindings: Env; Variables: { auth: AuthContext } };

const dashboard = new Hono<AppEnv>();

/**
 * داشبورد — مجوزمحور.
 *
 * هر بخش فقط با مجوز حوزه خودش پر می‌شود؛ بقیه یا `null` هستند یا آرایه خالی.
 * هیچ عدد صفر «ساختگی» برگردانده نمی‌شود، چون صفر خودش یک اطلاعات است
 * (مثلاً «هیچ استعلامی امروز ثبت نشده»).
 *
 * - `view_quotes`: todayQuotes، monthQuotes، recentQuotes
 * - `view_customers`: totalCustomers
 * - `view_rates`: activeBoardRates، activeCoverRates و هشدارهای نرخ
 */
dashboard.get('/', async (c) => {
  const auth = c.get('auth');
  const user = auth.user;
  const canViewQuotes = hasPermission(user, 'view_quotes');
  const canViewCustomers = hasPermission(user, 'view_customers');
  const canViewRates = hasPermission(user, 'view_rates');

  const now = new Date();
  const startOfToday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())).toISOString();
  const startOfMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();

  // فقط پرس‌وجوهای مجاز اجرا می‌شوند؛ بخش غیرمجاز حتی از دیتابیس خوانده نمی‌شود.
  const [todayRow, monthRow, customersRow, boardRow, coverRow, recentRows] = await Promise.all([
    canViewQuotes
      ? c.env.DB.prepare("SELECT COUNT(*) AS count FROM quotes WHERE created_at >= ? AND status <> 'cancelled'")
          .bind(startOfToday)
          .first<{ count: number }>()
      : Promise.resolve(null),
    canViewQuotes
      ? c.env.DB.prepare("SELECT COUNT(*) AS count FROM quotes WHERE created_at >= ? AND status <> 'cancelled'")
          .bind(startOfMonth)
          .first<{ count: number }>()
      : Promise.resolve(null),
    canViewCustomers
      ? c.env.DB.prepare('SELECT COUNT(*) AS count FROM customers').first<{ count: number }>()
      : Promise.resolve(null),
    canViewRates
      ? c.env.DB.prepare('SELECT COUNT(*) AS count FROM board_rates WHERE active = 1').first<{ count: number }>()
      : Promise.resolve(null),
    canViewRates
      ? c.env.DB.prepare('SELECT COUNT(*) AS count FROM cover_rates WHERE active = 1').first<{ count: number }>()
      : Promise.resolve(null),
    canViewQuotes
      ? c.env.DB.prepare(`${QUOTE_SELECT} ORDER BY q.created_at DESC LIMIT 6`).all<QuoteFullRow>()
      : Promise.resolve(null),
  ]);

  const warnings: string[] = [];
  if (canViewRates) {
    if ((boardRow?.count ?? 0) === 0) {
      warnings.push('هیچ نرخ مقوای فعالی ثبت نشده است. برای ثبت استعلام ابتدا نرخ مقوا ثبت کنید.');
    }
    if ((coverRow?.count ?? 0) === 0) {
      warnings.push('هیچ نرخ روکش فعالی ثبت نشده است. برای ثبت استعلام ابتدا نرخ روکش ثبت کنید.');
    }
  }

  return c.json({
    ok: true,
    data: {
      todayQuotes: canViewQuotes ? (todayRow?.count ?? 0) : null,
      monthQuotes: canViewQuotes ? (monthRow?.count ?? 0) : null,
      totalCustomers: canViewCustomers ? (customersRow?.count ?? 0) : null,
      activeBoardRates: canViewRates ? (boardRow?.count ?? 0) : null,
      activeCoverRates: canViewRates ? (coverRow?.count ?? 0) : null,
      recentQuotes: canViewQuotes
        ? (recentRows?.results ?? []).map((row) => ({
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
          }))
        : [],
      warnings,
    },
  });
});

export default dashboard;
