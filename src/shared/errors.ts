export type ApiErrorCode =
  | 'VALIDATION_ERROR'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'RATE_LIMITED'
  | 'SETUP_LOCKED'
  | 'INTERNAL';

export interface ApiSuccess<T> {
  ok: true;
  data: T;
}

export interface ApiFailure {
  ok: false;
  error: {
    code: ApiErrorCode;
    message: string;
    fields?: Record<string, string>;
  };
}

export type ApiResponse<T> = ApiSuccess<T> | ApiFailure;

export class AppError extends Error {
  constructor(
    readonly code: ApiErrorCode,
    message: string,
    readonly status: number = 400,
    readonly fields?: Record<string, string>,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export const validationError = (message: string, fields?: Record<string, string>) =>
  new AppError('VALIDATION_ERROR', message, 422, fields);

export const unauthorized = (message = 'برای دسترسی به این بخش باید وارد شوید.') =>
  new AppError('UNAUTHORIZED', message, 401);

export const forbidden = (message = 'شما اجازه انجام این عملیات را ندارید.') =>
  new AppError('FORBIDDEN', message, 403);

export const notFound = (message = 'مورد درخواستی یافت نشد.') =>
  new AppError('NOT_FOUND', message, 404);

export const conflict = (message: string) => new AppError('CONFLICT', message, 409);

export const rateLimited = (message: string) => new AppError('RATE_LIMITED', message, 429);
