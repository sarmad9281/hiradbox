/**
 * اجرای اپلیکیشن Worker در محیط تست (بدون workerd).
 */
import app from '../../src/worker/index';
import { createTestDatabase, type ShimDatabase } from './d1';

export const SESSION_SECRET = 'test-session-secret-with-enough-entropy-123456';

/** پاسخ JSON استاندارد API در تست‌ها (ساختار envelope پروژه) */
export interface TestResponseError {
  code: string;
  message: string;
  fields: Record<string, string>;
}

export interface TestResponse {
  ok: boolean;
  meta?: Record<string, unknown>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  data: any;
  error: TestResponseError;
}

export interface TestClient {
  db: ShimDatabase;
  request: (
    path: string,
    options?: { method?: string; body?: unknown; cookie?: string; csrf?: string; origin?: string },
  ) => Promise<{ status: number; data: TestResponse; cookie: string | null; raw: Response }>;
  setupAdmin: (username?: string, password?: string) => Promise<{ cookie: string; csrfToken: string; userId: string }>;

  createAdminWith: (
    primary: { cookie: string; csrfToken: string },
    username: string,
    permissions: string[],
  ) => Promise<{ id: string; cookie: string; csrfToken: string; userId: string }>;
  login: (
    username: string,
    password: string,
  ) => Promise<{ status: number; cookie: string | null; csrfToken: string | null; data: TestResponse }>;
  close: () => void;
}

export function createClient(sessionSecret: string | null = SESSION_SECRET): TestClient {
  const db = createTestDatabase();
  const env = {
    DB: db,
    ...(sessionSecret === null ? {} : { SESSION_SECRET: sessionSecret }),
  } as never;

  const request: TestClient['request'] = async (path, options = {}) => {
    const headers: Record<string, string> = { Origin: options.origin ?? 'http://localhost' };
    if (options.body !== undefined) headers['Content-Type'] = 'application/json';
    if (options.cookie) headers.Cookie = options.cookie;
    if (options.csrf) headers['x-csrf-token'] = options.csrf;

    const response = await app.request(
      `http://localhost${path}`,
      {
        method: options.method ?? 'GET',
        headers,
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
      },
      env,
    );

    const setCookie = response.headers.get('set-cookie');
    const cookie = setCookie ? setCookie.split(';')[0]! : null;
    let data: TestResponse;
    try {
      data = (await response.json()) as TestResponse;
    } catch {
      data = { ok: false, data: null, error: { code: '', message: '', fields: {} } };
    }
    return { status: response.status, data, cookie, raw: response };
  };

  const setupAdmin = async (username = 'admin', password = 'Admin1234') => {
    const response = await request('/api/auth/setup', {
      method: 'POST',
      body: { fullName: 'مدیر سیستم', username, password },
    });
    if (response.status !== 201) throw new Error(`setup failed: ${JSON.stringify(response.data)}`);
    return {
      cookie: response.cookie!,
      csrfToken: response.data.data.csrfToken as string,
      userId: response.data.data.user.id as string,
    };
  };

  const login = async (username: string, password: string) => {
    const response = await request('/api/auth/login', { method: 'POST', body: { username, password } });
    return {
      status: response.status,
      cookie: response.cookie,
      csrfToken: (response.data?.data?.csrfToken as string | undefined) ?? null,
      data: response.data,
    };
  };

  const createAdminWith: TestClient['createAdminWith'] = async (primary, username, permissions) => {
    const created = await request('/api/users', {
      method: 'POST',
      cookie: primary.cookie,
      csrf: primary.csrfToken,
      body: { fullName: `مدیر ${username}`, username, password: 'Admin1234', role: 'admin' },
    });
    if (created.status !== 201) throw new Error(`create admin failed: ${JSON.stringify(created.data)}`);
    const id = created.data.data.id as string;

    const granted = await request(`/api/access/managers/${id}/permissions`, {
      method: 'PUT',
      cookie: primary.cookie,
      csrf: primary.csrfToken,
      body: { permissions },
    });
    if (granted.status !== 200) throw new Error(`grant failed: ${JSON.stringify(granted.data)}`);

    const session = await login(username, 'Admin1234');
    if (session.status !== 200) throw new Error(`login failed: ${JSON.stringify(session.data)}`);
    return { id, cookie: session.cookie!, csrfToken: session.csrfToken!, userId: id };
  };

  return { db, request, setupAdmin, login, createAdminWith, close: () => db.close() };
}

/** داده‌های پایه مشترک برای تست‌های سفارش */
export async function seedRates(client: TestClient, cookie: string, csrf: string) {
  const board = await client.request('/api/rates/board', {
    method: 'POST',
    cookie,
    csrf,
    body: {
      title: 'مقوا تست ۲ میلی‌متر',
      thicknessMm: 2,
      sheetWidthMm: 1200,
      sheetLengthMm: 880,
      pricePerKgToman: 50000,
      sheetWeightKg: 3.2,
      effectiveFrom: new Date().toISOString(),
    },
  });
  const cover = await client.request('/api/rates/cover', {
    method: 'POST',
    cookie,
    csrf,
    body: {
      title: 'گلاسه تست',
      kind: 'glossy',
      sheetWidthMm: 500,
      sheetLengthMm: 700,
      effectiveFrom: new Date().toISOString(),
    },
  });
  const customer = await client.request('/api/customers', {
    method: 'POST',
    cookie,
    csrf,
    body: { name: 'شرکت آزمون', phone: '09120000000' },
  });
  if (board.status !== 201 || cover.status !== 201 || customer.status !== 201) {
    throw new Error(`seed failed: ${JSON.stringify([board.data, cover.data, customer.data])}`);
  }
  return {
    boardRateId: board.data.data.id as string,
    coverRateId: cover.data.data.id as string,
    customerId: customer.data.data.id as string,
  };
}

export function referenceQuoteBody(customerId: string, boardRateId: string, coverRateId: string) {
  return {
    customerId,
    widthMm: 200,
    lengthMm: 300,
    baseHeightMm: 50,
    lidHeightMm: 30,
    quantity: 1000,
    boardRateId,
    coverRateId,
    wastePercent: 0,
    extraCoverSheets: 0,
    fourColorPrintEnabled: false,
    uvEnabled: false,
    uvAreaWidthCm: 0,
    uvAreaHeightCm: 0,
    uvFilmCostToman: 0,
    servicesCostToman: 0,
    printCostToman: 0,
    accessoriesCostToman: 0,
    otherCostToman: 0,
    discountToman: 0,
    profitPercent: 0,
    taxEnabled: false,
    taxPercent: 0,
    manualCostsConfirmed: true,
    internalNote: null,
    customerNote: null,
    pricingOverrides: { cover: { sheetWidthMm: 500, sheetLengthMm: 700 } },
  };
}
