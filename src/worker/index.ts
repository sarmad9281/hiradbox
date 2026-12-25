import { Hono } from 'hono';
import type { Context } from 'hono';
import type { Env, AuthContext } from './types';
import { AppError, forbidden, unauthorized } from '../shared/errors';
import { resolveSession, verifyCsrf } from './lib/auth';
import { loadUserAccess, requirePermission, withAccess } from './lib/access';
import authRoutes from './routes/auth';
import userRoutes from './routes/users';
import customerRoutes from './routes/customers';
import rateRoutes from './routes/rates';
import settingsRoutes from './routes/settings';
import quoteRoutes from './routes/quotes';
import dashboardRoutes from './routes/dashboard';
import auditRoutes from './routes/audit';
import accessRoutes from './routes/access';
import projectProgressRoutes from './routes/project-progress';
import healthRoutes from './routes/health';
import { loadSettings } from './lib/settings';

type AppEnv = { Bindings: Env; Variables: { auth: AuthContext } };

const app = new Hono<AppEnv>();

const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
};

app.use('*', async (c, next) => {
  const requestUrl = new URL(c.req.url);
  const method = c.req.method.toUpperCase();

  // این بررسی در سطح app و پیش از ثبت routeهاست تا login و setup را هم پوشش دهد.
  if (
    requestUrl.pathname.startsWith('/api/') &&
    method !== 'GET' &&
    method !== 'HEAD' &&
    method !== 'OPTIONS'
  ) {
    const origin = c.req.header('origin');
    if (origin) {
      const forwardedHost = c.req.header('x-forwarded-host');
      const allowedHosts = new Set<string>([requestUrl.host]);
      if (forwardedHost) allowedHosts.add(forwardedHost.split(',')[0]!.trim());
      let originHost: string;
      try {
        originHost = new URL(origin).host;
      } catch {
        throw forbidden('درخواست از منبع نامعتبر رد شد.');
      }
      if (!allowedHosts.has(originHost)) {
        throw forbidden('درخواست از منبع نامعتبر رد شد.');
      }
    }
  }

  await next();
  for (const [key, value] of Object.entries(SECURITY_HEADERS)) {
    c.header(key, value);
  }
  if (requestUrl.pathname === '/api' || requestUrl.pathname.startsWith('/api/')) {
    // Session-bound business data must never be stored by a browser or intermediary cache.
    c.header('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    c.header('Pragma', 'no-cache');
    c.header('Expires', '0');
  }
});

/** پاک‌سازی هدرهای حساس از لاگ‌های خطا */
function safeErrorLog(error: unknown): string {
  if (error instanceof AppError) return `${error.code}: ${error.message}`;
  if (error instanceof Error) return `${error.name}: ${error.message}`;
  return 'Unknown error';
}

const api = new Hono<AppEnv>();

/* ------------------------- مسیرهای عمومی (بدون ورود) ------------------------ */

api.get('/', (c) =>
  c.json({ ok: true, data: { name: 'HiradBox API', version: '1.0.0' } }),
);

api.route('/health', healthRoutes);
api.route('/auth', authRoutes);

// اطلاعات صفحه اول عمومی (متن معرفی، جمله بالای راه‌های ارتباطی و خود راه‌های ارتباطی)
// بدون ورود خوانده می‌شود؛ فقط همین فیلدهای عمومی برمی‌گردند و هیچ داده داخلی دیگری فاش نمی‌شود.
api.get('/public/site-info', async (c) => {
  const settings = await loadSettings(c.env.DB);
  return c.json({
    ok: true,
    data: {
      footerText: settings.contactFooterText,
      introText: settings.landingIntroText,
      makerCreditText: settings.makerCreditText,
      makerTelegramUrl: settings.makerTelegramUrl,
      makerWhatsappUrl: settings.makerWhatsappUrl,
      makerInstagramUrl: settings.makerInstagramUrl,
      makerWebsiteUrl: settings.makerWebsiteUrl,
      address: settings.contactAddress,
      phone1: settings.contactPhone1,
      phone2: settings.contactPhone2,
      phone3: settings.contactPhone3,
      whatsappUrl: settings.contactWhatsappUrl,
      instagramUrl: settings.contactInstagramUrl,
      telegramUrl: settings.contactTelegramUrl,
      websiteUrl: settings.contactWebsiteUrl,
    },
  });
});

/* ---------------------------- احراز هویت برای بقیه --------------------------- */

const PROTECTED_PREFIXES = [
  '/api/users',
  '/api/access',
  '/api/customers',
  '/api/rates',
  '/api/settings',
  '/api/quotes',
  '/api/dashboard',
  '/api/project-progress',
  '/api/audit',
  '/api/auth/me',
  '/api/auth/logout',
  '/api/auth/change-password',
];

api.use('*', async (c, next) => {
  const path = new URL(c.req.url).pathname;
  const requiresAuth = PROTECTED_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
  if (!requiresAuth) return next();

  const resolved = await resolveSession(c);
  if (!resolved) throw unauthorized();

  const base: AuthContext = {
    user: resolved.user,
    sessionId: resolved.session.id,
    csrfToken: resolved.csrfToken,
  };

  // مجوزها در هر درخواست از دیتابیس خوانده می‌شوند تا تغییر دسترسی فوراً اثر کند
  const access = await loadUserAccess(c.env.DB, resolved.user.id);
  const auth = access ? withAccess(base, access) : base;
  if (!access) throw unauthorized();

  // سیاست دسترسی: تنظیمات فقط با مجوز، گزارش فعالیت‌ها فقط با مجوز
  const requestPath = new URL(c.req.url).pathname;
  if (requestPath === '/api/settings' || requestPath.startsWith('/api/settings/')) {
    if (c.req.method !== 'GET') requirePermission(auth, 'manage_settings');
  }
  if (requestPath === '/api/audit' || requestPath.startsWith('/api/audit/')) {
    requirePermission(auth, 'view_audit');
  }

  c.set('auth', auth);

  verifyCsrf(c, resolved.csrfToken);
  return next();
});

api.route('/users', userRoutes);
api.route('/customers', customerRoutes);
api.route('/rates', rateRoutes);
api.route('/settings', settingsRoutes);
api.route('/quotes', quoteRoutes);
api.route('/dashboard', dashboardRoutes);
api.route('/project-progress', projectProgressRoutes);
api.route('/audit', auditRoutes);
api.route('/access', accessRoutes);

app.route('/api', api);

/* --------- سرو فایل‌های ثابت SPA در محیط توسعه (Vite middleware) ------------ */

app.get('*', async (c) => {
  const path = new URL(c.req.url).pathname;
  if (path.startsWith('/api/')) {
    return c.json({ ok: false, error: { code: 'NOT_FOUND', message: 'مسیر درخواستی یافت نشد.' } }, 404);
  }
  if (c.env.ASSETS) return c.env.ASSETS.fetch(c.req.raw);
  return c.text('Not found', 404);
});

/* -------------------------- صفحه‌های غیر API ------------------------------ */

app.notFound((c) => {
  const path = new URL(c.req.url).pathname;
  if (path.startsWith('/api/')) {
    return c.json({ ok: false, error: { code: 'NOT_FOUND', message: 'مسیر درخواستی یافت نشد.' } }, 404);
  }
  // فایل‌های ثابت (SPA) توسط binding ASSETS ارائه می‌شوند
  if (c.env.ASSETS) return c.env.ASSETS.fetch(c.req.raw);
  return c.text('Not found', 404);
});

app.onError((error, c: Context<AppEnv>) => {
  if (error instanceof AppError) {
    return c.json(
      {
        ok: false,
        error: {
          code: error.code,
          message: error.message,
          ...(error.fields ? { fields: error.fields } : {}),
        },
      },
      error.status as 400,
    );
  }

  // خطاهای پیش‌بینی‌نشده: جزئیات فقط در لاگ سرور، بدون داده حساس
  console.error('[hiradbox] unhandled error', safeErrorLog(error));
  return c.json(
    {
      ok: false,
      error: {
        code: 'INTERNAL',
        message: 'خطای غیرمنتظره‌ای رخ داد. لطفاً دوباره تلاش کنید.',
      },
    },
    500,
  );
});

export default app;
