/**
 * اعتبارسنجی ورودی‌ها سمت Worker (بدون وابستگی خارجی).
 * همه پاسخ‌های خطا به فارسی و قابل نمایش به کاربر هستند.
 */
import { AppError, validationError } from '../../shared/errors';

export interface FieldErrors {
  [field: string]: string;
}

export class Validator {
  private readonly errors: FieldErrors = {};

  constructor(private readonly body: Record<string, unknown>) {}

  private value(field: string): unknown {
    return this.body[field];
  }

  fail(field: string, message: string): void {
    if (!this.errors[field]) this.errors[field] = message;
  }

  hasErrors(): boolean {
    return Object.keys(this.errors).length > 0;
  }

  throwIfInvalid(): void {
    if (this.hasErrors()) {
      throw validationError('اطلاعات ارسالی معتبر نیست. موارد مشخص‌شده را اصلاح کنید.', this.errors);
    }
  }

  errors_(): FieldErrors {
    return this.errors;
  }

  string(
    field: string,
    label: string,
    opts: { required?: boolean; min?: number; max?: number; trim?: boolean } = {},
  ): string | undefined {
    const raw = this.value(field);
    if (raw === undefined || raw === null || raw === '') {
      if (opts.required) {
        this.fail(field, `${label} الزامی است.`);
        return undefined;
      }
      return undefined;
    }
    if (typeof raw !== 'string') {
      this.fail(field, `${label} باید متن باشد.`);
      return undefined;
    }
    const value = opts.trim === false ? raw : raw.trim();
    if (opts.required && value.length === 0) {
      this.fail(field, `${label} الزامی است.`);
      return undefined;
    }
    const min = opts.min ?? 0;
    const max = opts.max ?? 500;
    if (value.length < min) {
      this.fail(field, `${label} باید حداقل ${min} کاراکتر باشد.`);
      return undefined;
    }
    if (value.length > max) {
      this.fail(field, `${label} نباید بیش از ${max} کاراکتر باشد.`);
      return undefined;
    }
    return value;
  }

  /** آرایه‌ای از رشته‌ها (مثلاً فهرست مجوزها) */
  stringArray(field: string, label: string, opts: { max?: number } = {}): string[] | undefined {
    const raw = this.value(field);
    if (raw === undefined || raw === null) return undefined;
    if (!Array.isArray(raw)) {
      this.fail(field, `${label} باید فهرست باشد.`);
      return undefined;
    }
    const values: string[] = [];
    for (const item of raw) {
      if (typeof item !== 'string') {
        this.fail(field, `${label} شامل مقدار نامعتبر است.`);
        return undefined;
      }
      values.push(item);
    }
    const max = opts.max ?? 100;
    if (values.length > max) {
      this.fail(field, `${label} نباید بیش از ${max} مورد باشد.`);
      return undefined;
    }
    return values;
  }

  number(
    field: string,
    label: string,
    opts: { required?: boolean; min?: number; max?: number; integer?: boolean } = {},
  ): number | undefined {
    const raw = this.value(field);
    if (raw === undefined || raw === null || raw === '') {
      if (opts.required) {
        this.fail(field, `${label} الزامی است.`);
        return undefined;
      }
      return undefined;
    }
    const num = typeof raw === 'number' ? raw : Number(String(raw).replace(/[,٬\s]/g, ''));
    if (!Number.isFinite(num)) {
      this.fail(field, `${label} باید عدد باشد.`);
      return undefined;
    }
    if (opts.integer && !Number.isInteger(num)) {
      this.fail(field, `${label} باید عدد صحیح باشد.`);
      return undefined;
    }
    const min = opts.min ?? Number.NEGATIVE_INFINITY;
    const max = opts.max ?? Number.POSITIVE_INFINITY;
    if (num < min) {
      this.fail(field, `${label} نباید کمتر از ${min} باشد.`);
      return undefined;
    }
    if (num > max) {
      this.fail(field, `${label} نباید بیشتر از ${max} باشد.`);
      return undefined;
    }
    return num;
  }

  boolean(field: string, opts: { required?: boolean } = {}): boolean | undefined {
    const raw = this.value(field);
    if (raw === undefined || raw === null) {
      if (opts.required) {
        this.fail(field, 'این گزینه الزامی است.');
        return undefined;
      }
      return undefined;
    }
    if (typeof raw === 'boolean') return raw;
    if (raw === 1 || raw === '1' || raw === 'true') return true;
    if (raw === 0 || raw === '0' || raw === 'false') return false;
    this.fail(field, 'مقدار این گزینه معتبر نیست.');
    return undefined;
  }

  enumValue<T extends string>(
    field: string,
    label: string,
    allowed: readonly T[],
    opts: { required?: boolean } = {},
  ): T | undefined {
    const raw = this.value(field);
    if (raw === undefined || raw === null || raw === '') {
      if (opts.required) {
        this.fail(field, `${label} الزامی است.`);
        return undefined;
      }
      return undefined;
    }
    if (typeof raw !== 'string' || !(allowed as readonly string[]).includes(raw)) {
      this.fail(field, `${label} معتبر نیست.`);
      return undefined;
    }
    return raw as T;
  }

  isoDate(field: string, label: string, opts: { required?: boolean } = {}): string | undefined {
    const raw = this.string(field, label, { required: opts.required, max: 40 });
    if (raw === undefined) return undefined;
    const parsed = Date.parse(raw);
    if (Number.isNaN(parsed)) {
      this.fail(field, `${label} تاریخ معتبری نیست.`);
      return undefined;
    }
    return new Date(parsed).toISOString();
  }
}

export function parseBody(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new AppError('VALIDATION_ERROR', 'بدنه درخواست معتبر نیست.', 400);
  }
  return raw as Record<string, unknown>;
}
