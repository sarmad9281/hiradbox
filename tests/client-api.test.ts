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
});
