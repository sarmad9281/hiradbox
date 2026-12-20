import { afterEach, expect, it, vi } from 'vitest';
import { sessionRequest } from '../src/client/lib/session-request';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('slow unauthorized response leaves a fresh deadline for setup status', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('fetch', (path: string, { signal }: RequestInit) => new Promise((resolve, reject) => {
    signal?.addEventListener('abort', () => reject(new Error('timeout')));
    const unauthorized = path.endsWith('/me');
    setTimeout(() => resolve(unauthorized
      ? Response.json({ ok: false, error: { code: 'UNAUTHORIZED' } }, { status: 401 })
      : Response.json({ ok: true, data: { setupRequired: false } })), 7000);
  }));
  const check = sessionRequest('/auth/me').catch(error => {
    expect(error.code).toBe('UNAUTHORIZED');
    return sessionRequest('/auth/setup/status');
  });
  await vi.advanceTimersByTimeAsync(14000);
  await expect(check).resolves.toEqual({ setupRequired: false });
  expect(vi.getTimerCount()).toBe(0);
});
