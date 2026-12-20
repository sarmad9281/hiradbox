import { apiRequest } from './api';

// هر مرحلهٔ بررسی نشست مهلت مستقل دارد؛ دریافت بدنه هم در همین مهلت است.
export async function sessionRequest<T>(path: '/auth/me' | '/auth/setup/status'): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    return await apiRequest<T>(path, { signal: controller.signal });
  } catch (error) {
    if (controller.signal.aborted) throw new DOMException('Session check timed out', 'TimeoutError');
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
