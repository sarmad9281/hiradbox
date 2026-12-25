/**
 * تست برابری قراردادی دو اجرا (Task-003 — بخش parity، NETAFRAZ-ARCHITECTURE §8):
 *
 *   اجرای D1 (wrangler dev :8787)  ⇔  اجرای PHP/MariaDB (php -S :8090)
 *
 * ۱) سه مسیر health: وضعیت و بدنه (به‌جز `time`) باید یکسان باشند.
 * ۲) ماتریس خطاها: وضعیت + کل بدنه (کد، پیام فارسی، fields) باید یکسان باشند — بدون scrub.
 * ۳) پیش‌نمایش استعلام با دادهٔ fixture مستقل در هر backend: عمیق‌مقایسهٔ قرارداد و نتیجه؛
 *    شناسه‌های مستقل و timestampهای ساخت/اجرای هر سرور scrub می‌شوند.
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

function dataString(body: Json, key: string): string {
  const data = dataOf(body);
  if (data === null || typeof data !== 'object' || Array.isArray(data) || !(key in data)) {
    throw new Error(`data.${key} در پاسخ نیست`);
  }
  const value = (data as Record<string, Json>)[key];
  if (typeof value !== 'string') throw new Error(`data.${key} رشته نیست`);
  return value;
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
        || k === 'entityId' || k === 'customerId' || k === 'boardRateId' || k === 'lidBoardRateId' || k === 'coverRateId'
        || k === 'createdBy' || k === 'finalizedBy' || k === 'primaryUserId' || k === 'previousId'
        || k === 'previousPrimaryId') {
        continue;
      }
      out[k] = scrub(v);
    }
    return out;
  }
  return value;
}

/** لاگین و برگرداندن کوکی + csrf برای یک سرور */
function sessionFromResponse(res: Res): { cookie: string; csrf: string; userId: string } {
  if (res.status !== 200 && res.status !== 201) {
    throw new Error(`session setup failed: ${res.status} ${JSON.stringify(res.body)}`);
  }
  const cookie = (res.headers.get('set-cookie') ?? '').split(';')[0];
  const data = dataOf(res.body);
  if (!cookie || data === null || typeof data !== 'object' || Array.isArray(data) || !('csrfToken' in data)) {
    throw new Error('cookie یا csrfToken در پاسخ احراز هویت نیست');
  }
  const csrf = (data as { csrfToken: Json }).csrfToken;
  const user = (data as { user?: Json }).user;
  if (typeof csrf !== 'string') throw new Error('csrfToken رشته نیست');
  if (user === null || typeof user !== 'object' || Array.isArray(user) || !('id' in user)) {
    throw new Error('شناسه کاربر در پاسخ احراز هویت نیست');
  }
  const userId = (user as { id: Json }).id;
  if (typeof userId !== 'string') throw new Error('شناسه کاربر رشته نیست');
  return { cookie, csrf, userId };
}

async function createTestSession(base: string): Promise<{ cookie: string; csrf: string; userId: string }> {
  const status = await call(base, 'GET', '/api/auth/setup/status');
  const statusData = dataOf(status.body);
  if (statusData === null || typeof statusData !== 'object' || Array.isArray(statusData) || !('setupRequired' in statusData)) {
    throw new Error(`setup status پاسخ نامعتبر دارد: ${JSON.stringify(status.body)}`);
  }
  if ((statusData as { setupRequired: Json }).setupRequired === true) {
    const setup = await call(base, 'POST', '/api/auth/setup', {
      body: { fullName: 'مدیر تست parity', username: 'parity_admin', password: 'ParityTest1234!' },
    });
    return sessionFromResponse(setup);
  }
  const loginRes = await call(base, 'POST', '/api/auth/login', {
    body: { username: 'parity_admin', password: 'ParityTest1234!' },
  });
  return sessionFromResponse(loginRes);
}

async function createParityFixtures(
  base: string,
  session: { cookie: string; csrf: string; userId: string },
): Promise<{ customerId: string; boardRateId: string; coverRateId: string }> {
  const create = async (path: string, body: unknown): Promise<string> => {
    const res = await call(base, 'POST', path, { body, cookie: session.cookie, csrf: session.csrf });
    if (res.status !== 201) throw new Error(`fixture ${path} failed: ${res.status} ${JSON.stringify(res.body)}`);
    const data = dataOf(res.body);
    if (data === null || typeof data !== 'object' || Array.isArray(data) || !('id' in data)) {
      throw new Error(`fixture ${path} response has no id`);
    }
    const id = (data as { id: Json }).id;
    if (typeof id !== 'string') throw new Error(`fixture ${path} id is not a string`);
    return id;
  };
  const [customerId, boardRateId, coverRateId] = await Promise.all([
    create('/api/customers', { name: 'مشتری آزمایشی parity', phone: '09120000000' }),
    create('/api/rates/board', {
      title: 'مقوا parity', thicknessMm: 1.5, sheetWidthMm: 1010, sheetLengthMm: 700,
      pricePerKgToman: 48000, sheetWeightKg: 3.2, effectiveFrom: '2026-01-01T00:00:00.000Z', active: true,
    }),
    create('/api/rates/cover', {
      title: 'روکش parity', kind: 'glossy', sheetWidthMm: 700, sheetLengthMm: 1000,
      pricePerSheetToman: 5000, effectiveFrom: '2026-01-01T00:00:00.000Z', active: true,
    }),
  ]);
  return { customerId, boardRateId, coverRateId };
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
  pricingOverrides: { cover: { sheetWidthMm: 700, sheetLengthMm: 1000 } },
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
  let d1: { cookie: string; csrf: string; userId: string };
  let php: { cookie: string; csrf: string; userId: string };
  let d1Payload: typeof previewPayload;
  let phpPayload: typeof previewPayload;
  let d1Ids: Awaited<ReturnType<typeof createParityFixtures>>;
  let phpIds: Awaited<ReturnType<typeof createParityFixtures>>;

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
    d1 = await createTestSession(D1_BASE);
    php = await createTestSession(PHP_BASE);
    [d1Ids, phpIds] = await Promise.all([
      createParityFixtures(D1_BASE, d1),
      createParityFixtures(PHP_BASE, php),
    ]);
    d1Payload = { ...previewPayload, customerId: d1Ids.customerId, boardRateId: d1Ids.boardRateId, coverRateId: d1Ids.coverRateId };
    phpPayload = { ...previewPayload, customerId: phpIds.customerId, boardRateId: phpIds.boardRateId, coverRateId: phpIds.coverRateId };
  });

  it('health/live/ready: status + body یکسان (به‌جز time)', async () => {
    for (const path of ['/api/health', '/api/health/', '/api/health/live', '/api/health/ready']) {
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
      ['GET', '/api/rates/cover-sizes'],
      ['POST', '/api/quotes/00000000-0000-4000-8000-000000000000/finalize', {}],
      ['POST', '/api/auth/login', { username: 'no_such_user', password: 'WrongPass123!' }],
      ['POST', '/api/auth/login', { username: 'parity_admin', password: 'WrongPass123!' }],
      ['POST', '/api/auth/setup', { fullName: 'دوباره', username: 'x', password: 'ParityTest1234!' }],
      ['POST', '/api/auth/login', { raw: '{invalid json' }],
      ['POST', '/api/auth/login', { raw: '[]' }],
      ['POST', '/api/quotes/preview', {}],
      ['GET', '/api/settings'],
      ['GET', '/api/public/site-info'],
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
      call(D1_BASE, 'POST', '/api/quotes/preview', { body: d1Payload, cookie: d1.cookie }),
      call(PHP_BASE, 'POST', '/api/quotes/preview', { body: phpPayload, cookie: php.cookie }),
    ]);
    expect(a.status).toBe(403);
    expect(b.status).toBe(403);
    expect(a.body).toEqual(b.body);
  });

  it('خواندن مسیرهای اصلی و اطلاعات دسترسی در همه خانواده‌ها یکسان است', async () => {
    const paths: Array<[string, string]> = [
      ['/api/auth/me', '/api/auth/me'],
      ['/api/users', '/api/users'],
      [`/api/users/${d1.userId}`, `/api/users/${php.userId}`],
      ['/api/customers', '/api/customers'],
      ['/api/customers?q=آزمایشی', '/api/customers?q=آزمایشی'],
      [`/api/customers/${d1Ids.customerId}`, `/api/customers/${phpIds.customerId}`],
      ['/api/rates/board', '/api/rates/board'],
      [`/api/rates/board/${d1Ids.boardRateId}`, `/api/rates/board/${phpIds.boardRateId}`],
      ['/api/rates/cover', '/api/rates/cover'],
      [`/api/rates/cover/${d1Ids.coverRateId}`, `/api/rates/cover/${phpIds.coverRateId}`],
      ['/api/settings', '/api/settings'],
      ['/api/access/managers', '/api/access/managers'],
      ['/api/access/status', '/api/access/status'],
      ['/api/access/summary', '/api/access/summary'],
      ['/api/dashboard', '/api/dashboard'],
      ['/api/project-progress', '/api/project-progress'],
      ['/api/audit', '/api/audit'],
    ];
    for (const [d1Path, phpPath] of paths) {
      const [a, b] = await Promise.all([
        call(D1_BASE, 'GET', d1Path, { cookie: d1.cookie }),
        call(PHP_BASE, 'GET', phpPath, { cookie: php.cookie }),
      ]);
      expect(a.status, d1Path).toBe(b.status);
      expect(scrub(a.body), d1Path).toEqual(scrub(b.body));
    }

    const compareWrite = async (method: string, pathA: string, pathB: string, bodyA: unknown, bodyB = bodyA) => {
      const [a, b] = await Promise.all([
        call(D1_BASE, method, pathA, { body: bodyA, cookie: d1.cookie, csrf: d1.csrf }),
        call(PHP_BASE, method, pathB, { body: bodyB, cookie: php.cookie, csrf: php.csrf }),
      ]);
      expect(a.status, `${method} ${pathA}`).toBe(b.status);
      expect(scrub(a.body), `${method} ${pathA}`).toEqual(scrub(b.body));
      return [a, b] as const;
    };

    await compareWrite('PUT', `/api/customers/${d1Ids.customerId}`, `/api/customers/${phpIds.customerId}`, {
      name: 'مشتری ویرایش‌شده parity', phone: '09121111111', address: 'تهران', note: 'تست تطبیق',
    });
    const boardFields = {
      title: 'مقوا parity', thicknessMm: 1.5, sheetWidthMm: 1010, sheetLengthMm: 700,
      pricePerKgToman: 48000, sheetWeightKg: 3.2, effectiveFrom: '2026-01-01T00:00:00.000Z',
      active: true, note: 'ویرایش parity',
    };
    await compareWrite('PUT', `/api/rates/board/${d1Ids.boardRateId}`, `/api/rates/board/${phpIds.boardRateId}`, boardFields);
    const coverFields = {
      title: 'روکش parity', kind: 'glossy', sheetWidthMm: 700, sheetLengthMm: 1000,
      pricePerSheetToman: 5000, effectiveFrom: '2026-01-01T00:00:00.000Z', active: true, note: 'ویرایش parity',
    };
    await compareWrite('PUT', `/api/rates/cover/${d1Ids.coverRateId}`, `/api/rates/cover/${phpIds.coverRateId}`, coverFields);

    const [boardVersionD1, boardVersionPhp] = await compareWrite(
      'POST', `/api/rates/board/${d1Ids.boardRateId}/version`, `/api/rates/board/${phpIds.boardRateId}/version`,
      { pricePerKgToman: 50000, sheetWeightKg: 3.25, effectiveFrom: '2026-02-01T00:00:00.000Z' },
    );
    d1Ids.boardRateId = dataString(boardVersionD1.body, 'id');
    phpIds.boardRateId = dataString(boardVersionPhp.body, 'id');
    d1Payload.boardRateId = d1Ids.boardRateId;
    phpPayload.boardRateId = phpIds.boardRateId;

    const [coverVersionD1, coverVersionPhp] = await compareWrite(
      'POST', `/api/rates/cover/${d1Ids.coverRateId}/version`, `/api/rates/cover/${phpIds.coverRateId}/version`,
      { pricePerSheetToman: 5200, effectiveFrom: '2026-02-01T00:00:00.000Z' },
    );
    d1Ids.coverRateId = dataString(coverVersionD1.body, 'id');
    phpIds.coverRateId = dataString(coverVersionPhp.body, 'id');
    d1Payload.coverRateId = d1Ids.coverRateId;
    phpPayload.coverRateId = phpIds.coverRateId;

    await compareWrite('PUT', '/api/settings', '/api/settings', {
      boardTrimMm: 15, lidClearanceMm: 5, coverTurnInMm: 31,
      coverPaperGsm: 130, coverPaperPricePerGramToman: 550,
      cellophanePricePerCm2Toman: 4,
      coverWasteTiers: [{ minQuantity: 1, percent: 15 }, { minQuantity: 2000, percent: 8 }, { minQuantity: 3000, percent: 7 }, { minQuantity: 4000, percent: 6 }],
      fourColorZincPricePerPlateToman: 1700000,
      fourColorPrintTiers: [{ minQuantity: 1, ratePerBoxToman: 0 }],
      uvPricePerBoxToman: 4500, uvMinimumQuantity: 1000, uvStencilCostToman: 1000000,
      defaultProfitPercent: 0, defaultTaxPercent: 0, quoteValidityDays: 7,
      companyName: 'هیراد باکس', companyPhone: '', companyAddress: '', companyNationalId: '', companyNote: '',
    });

    const temporaryBoard = await compareWrite('POST', '/api/rates/board', '/api/rates/board', {
      title: 'نرخ موقت parity', thicknessMm: 2, sheetWidthMm: 600, sheetLengthMm: 800,
      pricePerKgToman: 1000, sheetWeightKg: 2, effectiveFrom: '2026-01-01T00:00:00.000Z', active: true,
    });
    await compareWrite('DELETE', `/api/rates/board/${dataString(temporaryBoard[0].body, 'id')}`, `/api/rates/board/${dataString(temporaryBoard[1].body, 'id')}`, undefined);
    const temporaryCover = await compareWrite('POST', '/api/rates/cover', '/api/rates/cover', {
      title: 'روکش موقت parity', kind: 'custom', sheetWidthMm: 600, sheetLengthMm: 800,
      pricePerSheetToman: 1000, effectiveFrom: '2026-01-01T00:00:00.000Z', active: true,
    });
    await compareWrite('DELETE', `/api/rates/cover/${dataString(temporaryCover[0].body, 'id')}`, `/api/rates/cover/${dataString(temporaryCover[1].body, 'id')}`, undefined);

    const [claimD1, claimPhp] = await Promise.all([
      call(D1_BASE, 'POST', '/api/access/claim', { body: { password: 'ParityTest1234!' }, cookie: d1.cookie, csrf: d1.csrf }),
      call(PHP_BASE, 'POST', '/api/access/claim', { body: { password: 'ParityTest1234!' }, cookie: php.cookie, csrf: php.csrf }),
    ]);
    expect(claimD1.status).toBe(409);
    expect(claimPhp.status).toBe(409);
    expect(claimD1.body).toEqual(claimPhp.body);
  });

  it('ایجاد کاربر و مرز مجوزهای اپراتور در هر دو backend یکسان است', async () => {
    const body = { fullName: 'اپراتور تست parity', username: 'parity_staff', password: 'ParityStaff1234!', role: 'staff' };
    const [createdD1, createdPhp] = await Promise.all([
      call(D1_BASE, 'POST', '/api/users', { body, cookie: d1.cookie, csrf: d1.csrf }),
      call(PHP_BASE, 'POST', '/api/users', { body, cookie: php.cookie, csrf: php.csrf }),
    ]);
    expect(createdD1.status).toBe(201);
    expect(createdPhp.status).toBe(201);
    expect(scrub(createdD1.body)).toEqual(scrub(createdPhp.body));
    const staffId = (body: Json): string => {
      const data = dataOf(body);
      if (data === null || typeof data !== 'object' || Array.isArray(data) || !('id' in data)) {
        throw new Error('شناسه اپراتور در پاسخ ساخت نیست');
      }
      const id = (data as { id: Json }).id;
      if (typeof id !== 'string') throw new Error('شناسه اپراتور رشته نیست');
      return id;
    };
    const staffIdD1 = staffId(createdD1.body);
    const staffIdPhp = staffId(createdPhp.body);

    const managerBody = {
      fullName: 'مدیر محدود parity', username: 'parity_limited_admin',
      password: 'ParityManager1234!', role: 'admin',
    };
    const [managerD1, managerPhp] = await Promise.all([
      call(D1_BASE, 'POST', '/api/users', { body: managerBody, cookie: d1.cookie, csrf: d1.csrf }),
      call(PHP_BASE, 'POST', '/api/users', { body: managerBody, cookie: php.cookie, csrf: php.csrf }),
    ]);
    expect(managerD1.status).toBe(201);
    expect(managerPhp.status).toBe(201);
    expect(scrub(managerD1.body)).toEqual(scrub(managerPhp.body));
    const managerIdD1 = staffId(managerD1.body);
    const managerIdPhp = staffId(managerPhp.body);
    const permissionBody = { permissions: ['view_customers', 'view_quotes'] };
    const [permissionsD1, permissionsPhp] = await Promise.all([
      call(D1_BASE, 'PUT', `/api/access/managers/${managerIdD1}/permissions`, { body: permissionBody, cookie: d1.cookie, csrf: d1.csrf }),
      call(PHP_BASE, 'PUT', `/api/access/managers/${managerIdPhp}/permissions`, { body: permissionBody, cookie: php.cookie, csrf: php.csrf }),
    ]);
    expect(permissionsD1.status).toBe(200);
    expect(permissionsPhp.status).toBe(200);
    expect(scrub(permissionsD1.body)).toEqual(scrub(permissionsPhp.body));
    const [limitedLoginD1, limitedLoginPhp] = await Promise.all([
      call(D1_BASE, 'POST', '/api/auth/login', { body: { username: 'parity_limited_admin', password: 'ParityManager1234!' } }),
      call(PHP_BASE, 'POST', '/api/auth/login', { body: { username: 'parity_limited_admin', password: 'ParityManager1234!' } }),
    ]);
    const limitedSessionD1 = sessionFromResponse(limitedLoginD1);
    const limitedSessionPhp = sessionFromResponse(limitedLoginPhp);
    const [limitedUsersD1, limitedUsersPhp, limitedCustomersD1, limitedCustomersPhp] = await Promise.all([
      call(D1_BASE, 'GET', '/api/users', { cookie: limitedSessionD1.cookie }),
      call(PHP_BASE, 'GET', '/api/users', { cookie: limitedSessionPhp.cookie }),
      call(D1_BASE, 'GET', '/api/customers', { cookie: limitedSessionD1.cookie }),
      call(PHP_BASE, 'GET', '/api/customers', { cookie: limitedSessionPhp.cookie }),
    ]);
    expect(limitedUsersD1.status).toBe(403);
    expect(limitedUsersPhp.status).toBe(403);
    expect(limitedUsersD1.body).toEqual(limitedUsersPhp.body);
    expect(limitedCustomersD1.status).toBe(200);
    expect(limitedCustomersPhp.status).toBe(200);
    expect(scrub(limitedCustomersD1.body)).toEqual(scrub(limitedCustomersPhp.body));

    const [patchedD1, patchedPhp] = await Promise.all([
      call(D1_BASE, 'PATCH', `/api/users/${staffIdD1}`, { body: { fullName: 'اپراتور ویرایش‌شده parity' }, cookie: d1.cookie, csrf: d1.csrf }),
      call(PHP_BASE, 'PATCH', `/api/users/${staffIdPhp}`, { body: { fullName: 'اپراتور ویرایش‌شده parity' }, cookie: php.cookie, csrf: php.csrf }),
    ]);
    expect(patchedD1.status).toBe(200);
    expect(patchedPhp.status).toBe(200);
    expect(scrub(patchedD1.body)).toEqual(scrub(patchedPhp.body));

    const [staffD1, staffPhp] = await Promise.all([
      call(D1_BASE, 'POST', '/api/auth/login', { body: { username: 'parity_staff', password: 'ParityStaff1234!' } }),
      call(PHP_BASE, 'POST', '/api/auth/login', { body: { username: 'parity_staff', password: 'ParityStaff1234!' } }),
    ]);
    const sessionD1 = sessionFromResponse(staffD1);
    const sessionPhp = sessionFromResponse(staffPhp);
    const checks: Array<[string, string, string, string, string]> = [
      ['GET', '/api/users', '/api/users', '', ''],
      ['GET', `/api/users/${staffIdD1}`, `/api/users/${staffIdPhp}`, '', ''],
      ['GET', '/api/customers', '/api/customers', '', ''],
      ['POST', '/api/customers', '/api/customers', '{"name":"مشتری ممنوع"}', '{"name":"مشتری ممنوع"}'],
      ['GET', '/api/access/managers', '/api/access/managers', '', ''],
    ];
    for (const [method, d1Path, phpPath, d1Json, phpJson] of checks) {
      const opts = (cookie: string, csrf: string, json: string) => ({
        cookie, csrf, ...(json ? { body: JSON.parse(json) as Json } : {}),
      });
      const [a, b] = await Promise.all([
        call(D1_BASE, method, d1Path, opts(sessionD1.cookie, sessionD1.csrf, d1Json)),
        call(PHP_BASE, method, phpPath, opts(sessionPhp.cookie, sessionPhp.csrf, phpJson)),
      ]);
      expect(a.status, `${method} ${d1Path}`).toBe(b.status);
      expect(scrub(a.body), `${method} ${d1Path}`).toEqual(scrub(b.body));
    }
    const [changedD1, changedPhp] = await Promise.all([
      call(D1_BASE, 'POST', '/api/auth/change-password', {
        body: { currentPassword: 'ParityStaff1234!', newPassword: 'ParityStaff4567!' }, cookie: sessionD1.cookie, csrf: sessionD1.csrf,
      }),
      call(PHP_BASE, 'POST', '/api/auth/change-password', {
        body: { currentPassword: 'ParityStaff1234!', newPassword: 'ParityStaff4567!' }, cookie: sessionPhp.cookie, csrf: sessionPhp.csrf,
      }),
    ]);
    expect(changedD1.status).toBe(200);
    expect(changedPhp.status).toBe(200);
    expect(scrub(changedD1.body)).toEqual(scrub(changedPhp.body));
    const [oldLoginD1, oldLoginPhp] = await Promise.all([
      call(D1_BASE, 'POST', '/api/auth/login', { body: { username: 'parity_staff', password: 'ParityStaff1234!' } }),
      call(PHP_BASE, 'POST', '/api/auth/login', { body: { username: 'parity_staff', password: 'ParityStaff1234!' } }),
    ]);
    expect(oldLoginD1.status).toBe(401);
    expect(oldLoginPhp.status).toBe(401);
    expect(oldLoginD1.body).toEqual(oldLoginPhp.body);

    const [newLoginD1, newLoginPhp] = await Promise.all([
      call(D1_BASE, 'POST', '/api/auth/login', { body: { username: 'parity_staff', password: 'ParityStaff4567!' } }),
      call(PHP_BASE, 'POST', '/api/auth/login', { body: { username: 'parity_staff', password: 'ParityStaff4567!' } }),
    ]);
    const newSessionD1 = sessionFromResponse(newLoginD1);
    const newSessionPhp = sessionFromResponse(newLoginPhp);
    const [logoutD1, logoutPhp] = await Promise.all([
      call(D1_BASE, 'POST', '/api/auth/logout', { body: {}, cookie: newSessionD1.cookie, csrf: newSessionD1.csrf }),
      call(PHP_BASE, 'POST', '/api/auth/logout', { body: {}, cookie: newSessionPhp.cookie, csrf: newSessionPhp.csrf }),
    ]);
    expect(logoutD1.status).toBe(logoutPhp.status);
    expect(scrub(logoutD1.body)).toEqual(scrub(logoutPhp.body));
    const [afterLogoutD1, afterLogoutPhp] = await Promise.all([
      call(D1_BASE, 'GET', '/api/auth/me', { cookie: newSessionD1.cookie }),
      call(PHP_BASE, 'GET', '/api/auth/me', { cookie: newSessionPhp.cookie }),
    ]);
    expect(afterLogoutD1.status).toBe(401);
    expect(afterLogoutPhp.status).toBe(401);
    expect(afterLogoutD1.body).toEqual(afterLogoutPhp.body);

    const [revokeLoginD1, revokeLoginPhp] = await Promise.all([
      call(D1_BASE, 'POST', '/api/auth/login', { body: { username: 'parity_staff', password: 'ParityStaff4567!' } }),
      call(PHP_BASE, 'POST', '/api/auth/login', { body: { username: 'parity_staff', password: 'ParityStaff4567!' } }),
    ]);
    const revokeSessionD1 = sessionFromResponse(revokeLoginD1);
    const revokeSessionPhp = sessionFromResponse(revokeLoginPhp);
    const [revokeD1, revokePhp] = await Promise.all([
      call(D1_BASE, 'POST', `/api/users/${staffIdD1}/revoke-sessions`, { body: {}, cookie: d1.cookie, csrf: d1.csrf }),
      call(PHP_BASE, 'POST', `/api/users/${staffIdPhp}/revoke-sessions`, { body: {}, cookie: php.cookie, csrf: php.csrf }),
    ]);
    expect(revokeD1.status).toBe(revokePhp.status);
    expect(scrub(revokeD1.body)).toEqual(scrub(revokePhp.body));
    const [afterRevokeD1, afterRevokePhp] = await Promise.all([
      call(D1_BASE, 'GET', '/api/customers', { cookie: revokeSessionD1.cookie }),
      call(PHP_BASE, 'GET', '/api/customers', { cookie: revokeSessionPhp.cookie }),
    ]);
    expect(afterRevokeD1.status).toBe(401);
    expect(afterRevokePhp.status).toBe(401);
    expect(afterRevokeD1.body).toEqual(afterRevokePhp.body);
  });

  it('پیش‌نمایش استعلام با seed ثابت: عمیق‌مقایسهٔ نتیجهٔ قیمت‌گذاری', async () => {
    const [a, b] = await Promise.all([
      call(D1_BASE, 'POST', '/api/quotes/preview', { body: d1Payload, csrf: d1.csrf, cookie: d1.cookie }),
      call(PHP_BASE, 'POST', '/api/quotes/preview', { body: phpPayload, csrf: php.csrf, cookie: php.cookie }),
    ]);
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    // هر backend شناسه و زمان ساخت fixture متفاوت دارد؛ قرارداد و مقادیر محاسبه باید برابر بمانند.
    expect(scrub(a.body)).toEqual(scrub(b.body));
  });

  it('توالی stateful: خطاها، شماره‌ها و مبالغ یکسان (id هر سرور جدا، scrub متغیرها)', async () => {
    const pair = (method: string, pathA: string, pathB: string, bodyA?: unknown, bodyB: unknown = bodyA) =>
      Promise.all([
        call(D1_BASE, method, pathA, { body: bodyA, csrf: d1.csrf, cookie: d1.cookie }),
        call(PHP_BASE, method, pathB, { body: bodyB, csrf: php.csrf, cookie: php.cookie }),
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
    const [cA, cB] = await pair('POST', '/api/quotes', '/api/quotes', d1Payload, phpPayload);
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
    await expectPair('put cancelled', ...(await pair('PUT', `/api/quotes/${dupA}`, `/api/quotes/${dupB}`, d1Payload, phpPayload)));

    // ۷) چاپ مشتری + پرینت بعد از نهایی + audit (اسکراب actor/id)
    await expectPair('customer-print', ...(await pair('GET', `/api/quotes/${idA}/customer-print`, `/api/quotes/${idB}/customer-print`)));
    await expectPair('audit', ...(await pair('GET', '/api/audit', '/api/audit')));
  });

  it('انتقال حساب اصلی و وضعیت دسترسی پس از انتقال در هر دو backend یکسان است', async () => {
    const userBody = {
      fullName: 'مدیر جدید parity', username: 'parity_next_primary',
      password: 'ParityNext1234!', role: 'admin',
    };
    const [createdD1, createdPhp] = await Promise.all([
      call(D1_BASE, 'POST', '/api/users', { body: userBody, cookie: d1.cookie, csrf: d1.csrf }),
      call(PHP_BASE, 'POST', '/api/users', { body: userBody, cookie: php.cookie, csrf: php.csrf }),
    ]);
    expect(createdD1.status).toBe(201);
    expect(createdPhp.status).toBe(201);
    expect(scrub(createdD1.body)).toEqual(scrub(createdPhp.body));
    const targetD1 = dataString(createdD1.body, 'id');
    const targetPhp = dataString(createdPhp.body, 'id');
    const transferBody = { userId: targetD1, password: 'ParityTest1234!', acknowledged: true };
    const transferBodyPhp = { userId: targetPhp, password: 'ParityTest1234!', acknowledged: true };
    const [transferD1, transferPhp] = await Promise.all([
      call(D1_BASE, 'POST', '/api/access/primary', { body: transferBody, cookie: d1.cookie, csrf: d1.csrf }),
      call(PHP_BASE, 'POST', '/api/access/primary', { body: transferBodyPhp, cookie: php.cookie, csrf: php.csrf }),
    ]);
    expect(transferD1.status).toBe(200);
    expect(transferPhp.status).toBe(200);
    expect(scrub(transferD1.body)).toEqual(scrub(transferPhp.body));

    const [newLoginD1, newLoginPhp] = await Promise.all([
      call(D1_BASE, 'POST', '/api/auth/login', { body: { username: 'parity_next_primary', password: 'ParityNext1234!' } }),
      call(PHP_BASE, 'POST', '/api/auth/login', { body: { username: 'parity_next_primary', password: 'ParityNext1234!' } }),
    ]);
    const newSessionD1 = sessionFromResponse(newLoginD1);
    const newSessionPhp = sessionFromResponse(newLoginPhp);
    const [oldStatusD1, oldStatusPhp, newStatusD1, newStatusPhp] = await Promise.all([
      call(D1_BASE, 'GET', '/api/access/status', { cookie: d1.cookie }),
      call(PHP_BASE, 'GET', '/api/access/status', { cookie: php.cookie }),
      call(D1_BASE, 'GET', '/api/access/status', { cookie: newSessionD1.cookie }),
      call(PHP_BASE, 'GET', '/api/access/status', { cookie: newSessionPhp.cookie }),
    ]);
    expect(oldStatusD1.status).toBe(200);
    expect(oldStatusPhp.status).toBe(200);
    expect(scrub(oldStatusD1.body)).toEqual(scrub(oldStatusPhp.body));
    expect(scrub(newStatusD1.body)).toEqual(scrub(newStatusPhp.body));
    const oldStatus = dataOf(oldStatusD1.body) as { isPrimary?: Json };
    const newStatus = dataOf(newStatusD1.body) as { isPrimary?: Json };
    expect(oldStatus.isPrimary).toBe(false);
    expect(newStatus.isPrimary).toBe(true);
  });
});
