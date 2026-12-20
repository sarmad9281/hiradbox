/**
 * تست برابری قراردادی دو اجرا (Task-003 — بخش parity، NETAFRAZ-ARCHITECTURE §8):
 *
 *   اجرای D1 (wrangler dev :8787)  ⇔  اجرای PHP/MariaDB (php -S :8090)
 *
 * ۱) سه مسیر health: وضعیت و بدنه (به‌جز `time`) باید یکسان باشند.
 * ۲) ماتریس خطاها: وضعیت + کل بدنه (کد، پیام فارسی، fields) باید یکسان باشند — بدون scrub.
 * ۳) پیش‌نمایش استعلام با دادهٔ seed ثابت: عمیق‌مقایسه (فقط updatedAt تنظیمات scrub می‌شود
 *    چون زمان اجرای migration دو سیستم متفاوت است).
 * ۴) توالی stateful مشترک (login → create → finalize → list → … → cancel): با scrub
 *    فیلدهای متغیر (id های uuid، زمان‌ها، توکن‌ها)؛ شماره سفارش، مبالغ، خطاها و ساختار
 *    باید دقیقاً یکسان باشند.
 *
 * اجرای محلی (هر دو سرور باید بالا باشند):
 *   npm run test:parity
 * بدون HIRADBOX_PARITY=1 این تست‌ها skip می‌شوند (گزارش صادقانه؛ جزو suite پیش‌فرض حساب نمی‌شوند).
 */
import { describe, expect, it, beforeAll } from 'vitest';

const PARITY = process.env.HIRADBOX_PARITY === '1';
const D1_BASE = process.env.PARITY_D1_BASE ?? 'http://127.0.0.1:8787';
const PHP_BASE = process.env.PARITY_PHP_BASE ?? 'http://127.0.0.1:8090';

/** JSON خام پاسخ‌ها — بدون any */
type Json = string | number | boolean | null | Json[] | { [key: string]: Json };
type Res = { status: number; body: Json; headers: Headers };

async function call(
  base: string,
  method: string,
  path: string,
  opts: { body?: unknown; csrf?: string; cookie?: string; raw?: string } = {},
): Promise<Res> {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (opts.csrf) headers['x-csrf-token'] = opts.csrf;
  if (opts.cookie) headers['cookie'] = opts.cookie;
  const init: RequestInit = { method, headers };
  if (opts.body !== undefined) init.body = JSON.stringify(opts.body);
  else if (opts.raw !== undefined) init.body = opts.raw;
  const res = await fetch(base + path, init);
  const text = await res.text();
  let body: Json;
  try {
    body = JSON.parse(text) as Json;
  } catch {
    body = text;
  }
  return { status: res.status, body, headers: res.headers };
}

/** دسترسی امن به ساختار پاسخ‌های {ok,data} بدون any */
function dataOf(body: Json): Json {
  if (body !== null && typeof body === 'object' && !Array.isArray(body) && 'data' in body) {
    return (body as { data: Json }).data;
  }
  throw new Error(`پاسخ فاقد data است: ${JSON.stringify(body).slice(0, 200)}`);
}

/** حذف فیلدهای متغیر بین دو اجرا (uuid، زمان‌ها، توکن‌ها) */
function scrub(value: Json): Json {
  if (Array.isArray(value)) return value.map(scrub);
  if (value !== null && typeof value === 'object') {
    const out: { [key: string]: Json } = {};
    for (const [k, v] of Object.entries(value)) {
      if (k === 'id' || k === 'createdAt' || k === 'updatedAt' || k === 'finalizedAt'
        || k === 'csrfToken' || k === 'expiresAt' || k === 'time' || k === 'token'
        || k === 'actorId' || k === 'actorName' || k === 'userId' || k === 'revisionOf'
        || k === 'entityId') {
        continue;
      }
      out[k] = scrub(v);
    }
    return out;
  }
  return value;
}

/** لاگین و برگرداندن کوکی + csrf برای یک سرور */
async function login(base: string): Promise<{ cookie: string; csrf: string }> {
  const res = await call(base, 'POST', '/api/auth/login', {
    body: { username: 'parity_admin', password: 'ParityTest1234!' },
  });
  if (res.status !== 200) {
    throw new Error(`login failed on ${base}: ${res.status} ${JSON.stringify(res.body)}`);
  }
  const setCookie = res.headers.get('set-cookie') ?? '';
  const cookie = setCookie.split(';')[0];
  const data = dataOf(res.body);
  if (data === null || typeof data !== 'object' || Array.isArray(data) || !('csrfToken' in data)) {
    throw new Error('csrfToken در پاسخ login نیست');
  }
  const csrf = (data as { csrfToken: Json }).csrfToken;
  if (typeof csrf !== 'string') throw new Error('csrfToken رشته نیست');
  return { cookie, csrf };
}

const previewPayload = {
  customerId: 'parity-cust-1',
  widthMm: 200,
  lengthMm: 300,
  baseHeightMm: 50,
  lidHeightMm: 30,
  quantity: 500,
  boardRateId: 'parity-board-1',
  coverRateId: 'parity-cover-1',
  extraCoverSheets: 0,
  fourColorPrintEnabled: false,
  uvEnabled: false,
  manualCostsConfirmed: true,
  profitPercent: 20,
  taxEnabled: true,
  taxPercent: 9,
};

/** بدنهٔ caseهای ماتریس: JSON ساده یا بدنهٔ خام (JSON خراب) */
type RawCase = { raw: string };
type JsonCase = Record<string, string>;
type CaseExtra = RawCase | JsonCase | undefined;
function caseOpts(extra: CaseExtra): { body?: JsonCase; raw?: string } {
  if (extra === undefined) return {};
  if ('raw' in extra && typeof extra.raw === 'string') return { raw: extra.raw };
  return { body: extra };
}

const d = PARITY ? describe : describe.skip;

d('parity: D1 (wrangler) vs PHP (MariaDB)', () => {
  let d1: { cookie: string; csrf: string };
  let php: { cookie: string; csrf: string };

  beforeAll(async () => {
    // بررسی صادقانه: بدون دو سرور بالا، تست‌ها fail می‌شوند نه skip بی‌صدا
    const [a, b] = await Promise.all([
      call(D1_BASE, 'GET', '/api/health').catch(() => null),
      call(PHP_BASE, 'GET', '/api/health').catch(() => null),
    ]);
    if (!a || !b) {
      throw new Error(
        'هر دو سرور parity لازم است: wrangler dev (:8787) و php -S (:8090) — HIRADBOX_PARITY=1 بدون آن‌ها اجرا نشود.',
      );
    }
    d1 = await login(D1_BASE);
    php = await login(PHP_BASE);
  });

  it('health/live/ready: status + body یکسان (به‌جز time)', async () => {
    for (const path of ['/api/health', '/api/health/live', '/api/health/ready']) {
      const [a, b] = await Promise.all([
        call(D1_BASE, 'GET', path),
        call(PHP_BASE, 'GET', path),
      ]);
      expect(a.status, path).toBe(b.status);
      expect(scrub(a.body), path).toEqual(scrub(b.body));
    }
  });

  it('ماتریس خطاها: وضعیت و کامل بدنه یکسان (بدون scrub)', async () => {
    const cases: Array<[string, string, CaseExtra?]> = [
      ['GET', '/api/quotes'],
      ['GET', '/api/quotes/00000000-0000-4000-8000-000000000000'],
      ['GET', '/api/quotes/00000000-0000-4000-8000-000000000000/customer-print'],
      ['GET', '/api/quotes/00000000-0000-4000-8000-000000000000/workshop-analysis'],
      ['POST', '/api/quotes/00000000-0000-4000-8000-000000000000/finalize', {}],
      ['POST', '/api/auth/login', { username: 'no_such_user', password: 'WrongPass123!' }],
      ['POST', '/api/auth/login', { username: 'parity_admin', password: 'WrongPass123!' }],
      ['POST', '/api/auth/setup', { fullName: 'دوباره', username: 'x', password: 'ParityTest1234!' }],
      ['POST', '/api/auth/login', { raw: '{invalid json' }],
      ['POST', '/api/auth/login', { raw: '[]' }],
      ['POST', '/api/quotes/preview', {}],
      ['GET', '/api/settings'],
      ['GET', '/api/audit'],
      ['GET', '/api/users'],
      ['GET', '/api/access/summary'],
      ['GET', '/api/dashboard'],
      ['GET', '/api/project-progress'],
      ['POST', '/api/customers', { name: '' }],
      ['POST', '/api/rates/board', { title: 'x' }],
    ];
    for (const [method, path, extra] of cases) {
      // حالت بدون احراز هویت
      const opts = caseOpts(extra);
      const [a, b] = await Promise.all([
        call(D1_BASE, method, path, opts),
        call(PHP_BASE, method, path, opts),
      ]);
      const label = `${method} ${path} ${JSON.stringify(extra ?? '')}`;
      expect(a.status, `${label} [status]`).toBe(b.status);
      expect(a.body, `${label} [body]`).toEqual(b.body);
    }
  });

  it('بدون CSRF: 403 با پیام یکسان', async () => {
    const [a, b] = await Promise.all([
      call(D1_BASE, 'POST', '/api/quotes/preview', { body: previewPayload, cookie: d1.cookie }),
      call(PHP_BASE, 'POST', '/api/quotes/preview', { body: previewPayload, cookie: php.cookie }),
    ]);
    expect(a.status).toBe(403);
    expect(b.status).toBe(403);
    expect(a.body).toEqual(b.body);
  });

  it('پیش‌نمایش استعلام با seed ثابت: عمیق‌مقایسه (فقط settings.updatedAt)', async () => {
    const [a, b] = await Promise.all([
      call(D1_BASE, 'POST', '/api/quotes/preview', { body: previewPayload, csrf: d1.csrf, cookie: d1.cookie }),
      call(PHP_BASE, 'POST', '/api/quotes/preview', { body: previewPayload, csrf: php.csrf, cookie: php.cookie }),
    ]);
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    type PreviewShape = { data?: { analysis?: { settings?: { updatedAt?: Json } } } };
    const strip = (x: Json): Json => {
      const clone = structuredClone(x) as unknown as PreviewShape;
      if (clone.data?.analysis?.settings) clone.data.analysis.settings.updatedAt = null;
      return clone as Json;
    };
    expect(strip(a.body)).toEqual(strip(b.body));
  });

  it('توالی stateful: خطاها، شماره‌ها و مبالغ یکسان (id هر سرور جدا، scrub متغیرها)', async () => {
    const pair = (method: string, pathA: string, pathB: string, body?: unknown) =>
      Promise.all([
        call(D1_BASE, method, pathA, { body, csrf: d1.csrf, cookie: d1.cookie }),
        call(PHP_BASE, method, pathB, { body, csrf: php.csrf, cookie: php.cookie }),
      ]);
    const expectPair = async (label: string, a: Res, b: Res) => {
      expect(a.status, `${label} [status]`).toBe(b.status);
      expect(scrub(a.body), `${label} [body]`).toEqual(scrub(b.body));
    };
    const quoteField = (body: Json, field: 'id' | 'number'): string => {
      const q = dataOf(body);
      if (q === null || typeof q !== 'object' || Array.isArray(q) || !('quote' in q)) {
        throw new Error('quote در پاسخ نیست');
      }
      const quote = (q as { quote: Json }).quote;
      if (quote === null || typeof quote !== 'object' || Array.isArray(quote) || !(field in quote)) {
        throw new Error(`quote.${field} در پاسخ نیست`);
      }
      const v = (quote as Record<string, Json>)[field];
      if (typeof v !== 'string') throw new Error(`quote.${field} رشته نیست`);
      return v;
    };

    // ۱) ایجاد پیش‌نویس (شماره باید از صفر — هر دو seed — یکسان HB-1405-0001 باشد)
    const [cA, cB] = await pair('POST', '/api/quotes', '/api/quotes', previewPayload);
    await expectPair('create draft', cA, cB);
    const idA = quoteField(cA.body, 'id');
    const idB = quoteField(cB.body, 'id');
    // شماره باید بین دو اجرا یکسان باشد (مطلق نیست — بدون reset هم درست است)
    const numA = quoteField(cA.body, 'number');
    const numB = quoteField(cB.body, 'number');
    expect(numA).toBe(numB);
    expect(numA).toMatch(/^HB-\d{4}-\d{4}$/);

    // ۲) جزئیات با id مخصوص هر سرور
    await expectPair('get draft', ...(await pair('GET', `/api/quotes/${idA}`, `/api/quotes/${idB}`)));

    // ۳) تحلیل کارگاه پیش‌نویس (محاسبهٔ زنده — نرخ‌های seed یکسان)
    await expectPair('workshop draft', ...(await pair('GET', `/api/quotes/${idA}/workshop-analysis`, `/api/quotes/${idB}/workshop-analysis`)));

    // ۴) نهایی‌سازی + conflict تکرار
    await expectPair('finalize', ...(await pair('POST', `/api/quotes/${idA}/finalize`, `/api/quotes/${idB}/finalize`, {})));
    await expectPair('finalize conflict', ...(await pair('POST', `/api/quotes/${idA}/finalize`, `/api/quotes/${idB}/finalize`, {})));

    // ۵) لیست با فیلترها (شماره و مبلغ برابر)
    await expectPair('list all', ...(await pair('GET', '/api/quotes', '/api/quotes')));
    await expectPair('list q', ...(await pair('GET', '/api/quotes?q=HB-1405', '/api/quotes?q=HB-1405')));
    await expectPair('list final', ...(await pair('GET', '/api/quotes?status=final', '/api/quotes?status=final')));

    // ۶) کپی → لغو → ویرایش لغوشده (conflict)
    const [dA, dB] = await pair('POST', `/api/quotes/${idA}/duplicate`, `/api/quotes/${idB}/duplicate`, {});
    await expectPair('duplicate', dA, dB);
    const dupA = quoteField(dA.body, 'id');
    const dupB = quoteField(dB.body, 'id');
    await expectPair('cancel dup', ...(await pair('POST', `/api/quotes/${dupA}/cancel`, `/api/quotes/${dupB}/cancel`, {})));
    await expectPair('put cancelled', ...(await pair('PUT', `/api/quotes/${dupA}`, `/api/quotes/${dupB}`, previewPayload)));

    // ۷) چاپ مشتری + پرینت بعد از نهایی + audit (اسکراب actor/id)
    await expectPair('customer-print', ...(await pair('GET', `/api/quotes/${idA}/customer-print`, `/api/quotes/${idB}/customer-print`)));
    await expectPair('audit', ...(await pair('GET', '/api/audit', '/api/audit')));
  });
});
