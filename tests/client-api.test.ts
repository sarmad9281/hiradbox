import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiRequest } from '../src/client/lib/api';
import type { ApiError } from '../src/client/lib/api';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('درخواست‌های مرورگر به API', () => {
  it('از مسیر نسبی استفاده می‌کند تا کوکی‌های همان دامنه پیش‌فرض ارسال شوند', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ ok: true, data: { status: 'ok' } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await expect(apiRequest<{ status: string }>('/health')).resolves.toEqual({ status: 'ok' });
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/health',
      expect.objectContaining({ method: 'GET' }),
    );
  });

  it('در صورت بی‌پاسخ ماندن شبکه، درخواست را پس از مهلت لغو می‌کند', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(
      (_url: unknown, init?: { signal?: AbortSignal }) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
        }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const request = apiRequest('/health');
    const assertion = expect(request).rejects.toMatchObject({
      name: 'ApiError',
      code: 'NETWORK',
      message: 'پاسخ سرور بیش از حد طول کشید. اتصال را بررسی کنید و دوباره تلاش کنید.',
    } satisfies Partial<ApiError>);

    await vi.advanceTimersByTimeAsync(20_000);
    await assertion;
  });

  it('پاسخ ۲xx بدون بدنهٔ JSON (مثلاً HTML به‌جای API) را پاسخ نامعتبر می‌نامد نه خطای داخلی', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response('<!doctype html><html><body>صفحه</body></html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html' },
        }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await expect(apiRequest('/auth/me')).rejects.toMatchObject({
      name: 'ApiError',
      code: 'INVALID_RESPONSE',
      status: 200,
    } satisfies Partial<ApiError>);
  });

  it('خطای ۵xx بدون JSON همچنان خطای سرور (INTERNAL) می‌ماند تا از پاسخ نامعتبر ۲xx جدا باشد', async () => {
    const fetchMock = vi.fn(async () => new Response('oops', { status: 503, headers: { 'Content-Type': 'text/plain' } }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(apiRequest('/auth/me')).rejects.toMatchObject({
      name: 'ApiError',
      code: 'INTERNAL',
      status: 503,
    } satisfies Partial<ApiError>);
  });
});
