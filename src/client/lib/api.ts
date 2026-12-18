import type { ApiResponse } from '../../shared/errors';
import type { ApiErrorCode } from '../../shared/errors';

export class ApiError extends Error {
  constructor(
    readonly code: ApiErrorCode | 'NETWORK' | 'INVALID_RESPONSE',
    message: string,
    readonly status: number,
    readonly fields?: Record<string, string>,
  ) {
    super(message);
    this.name = 'ApiError';
  }

  get fieldErrors(): Record<string, string> {
    return this.fields ?? {};
  }
}

let csrfToken: string | null = null;

const REQUEST_TIMEOUT_MS = 20_000;

export function setCsrfToken(token: string | null): void {
  csrfToken = token;
}

export function getCsrfToken(): string | null {
  return csrfToken;
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  signal?: AbortSignal;
  /** در صورت 401، این کالبک فراخوانی می‌شود (برای خروج از حساب) */
  onUnauthorized?: () => void;
}

/** همه درخواست‌ها با مسیر نسبی /api انجام می‌شوند و مهلت مشخص دارند. */
export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const method = options.method ?? 'GET';
  const headers: Record<string, string> = { Accept: 'application/json' };

  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (method !== 'GET' && csrfToken) headers['x-csrf-token'] = csrfToken;

  const controller = new AbortController();
  const abortFromCaller = () => controller.abort();
  if (options.signal?.aborted) {
    controller.abort();
  } else {
    options.signal?.addEventListener('abort', abortFromCaller, { once: true });
  }

  let timedOut = false;
  const timer = globalThis.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, REQUEST_TIMEOUT_MS);

  try {
    let response: Response;
    try {
      response = await fetch(`/api${path}`, {
        method,
        headers,
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
        signal: controller.signal,
      });
    } catch {
      throw new ApiError(
        'NETWORK',
        timedOut
          ? 'پاسخ سرور بیش از حد طول کشید. اتصال را بررسی کنید و دوباره تلاش کنید.'
          : 'ارتباط با سرور برقرار نشد. اتصال اینترنت را بررسی کنید.',
        0,
      );
    }

    let payload: ApiResponse<T> | null = null;
    try {
      payload = (await response.json()) as ApiResponse<T>;
    } catch {
      if (controller.signal.aborted) {
        throw new ApiError('NETWORK', 'دریافت پاسخ سرور بیش از حد طول کشید. دوباره تلاش کنید.', 0);
      }
      payload = null;
    }

    if (!response.ok || !payload || payload.ok === false) {
      if (response.status === 401) options.onUnauthorized?.();
      const error = payload && payload.ok === false ? payload.error : null;
      // پاسخ ۲xx بدون بدنهٔ JSON (مثلاً HTML صفحهٔ دیگر) را از خطای واقعی سرور جدا می‌کنیم.
      const invalidResponse = !payload && response.ok;
      throw new ApiError(
        error?.code ?? (invalidResponse ? 'INVALID_RESPONSE' : 'INTERNAL'),
        error?.message ??
          (invalidResponse ? 'پاسخ نامعتبر از سرور دریافت شد.' : 'خطا در ارتباط با سرور رخ داد.'),
        response.status,
        error?.fields,
      );
    }

    return payload.data;
  } finally {
    globalThis.clearTimeout(timer);
    options.signal?.removeEventListener('abort', abortFromCaller);
  }
}

export const api = {
  get: <T>(path: string, options?: Omit<RequestOptions, 'method' | 'body'>) =>
    apiRequest<T>(path, { ...options, method: 'GET' }),
  post: <T>(path: string, body?: unknown, options?: Omit<RequestOptions, 'method' | 'body'>) =>
    apiRequest<T>(path, { ...options, method: 'POST', body }),
  put: <T>(path: string, body?: unknown, options?: Omit<RequestOptions, 'method' | 'body'>) =>
    apiRequest<T>(path, { ...options, method: 'PUT', body }),
  patch: <T>(path: string, body?: unknown, options?: Omit<RequestOptions, 'method' | 'body'>) =>
    apiRequest<T>(path, { ...options, method: 'PATCH', body }),
  delete: <T>(path: string, options?: Omit<RequestOptions, 'method' | 'body'>) =>
    apiRequest<T>(path, { ...options, method: 'DELETE' }),
};
