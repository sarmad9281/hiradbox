import { useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { formatNumber } from '../../engine/jalali';
import { sanitizeNumericText, toNumberValue } from '../lib/numbers';

// برای سازگاری با کدهای قبلی که از همین فایل ایمپورت می‌کردند
export { sanitizeNumericText, toNumberValue } from '../lib/numbers';

/**
 * شناسه‌ها باید یکتا باشند تا هر برچسب (label) به فیلد خودش وصل شود؛
 * بدون این اتصال، کلیک روی برچسب فیلد را فعال نمی‌کند و صفحه‌خوان متن برچسب را نمی‌خواند.
 */
function useFieldIds() {
  const base = useId();
  return {
    inputId: `${base}-input`,
    errorId: `${base}-error`,
    hintId: `${base}-hint`,
  };
}

export function NumberField({
  label,
  value,
  onChange,
  error,
  hint,
  suffix,
  disabled,
  placeholder,
}: {
  label: string;
  value: number | '';
  onChange: (value: number | '') => void;
  error?: string;
  hint?: string;
  suffix?: string;
  disabled?: boolean;
  placeholder?: string;
}) {
  const { inputId, errorId, hintId } = useFieldIds();
  const describedBy = error ? errorId : hint ? hintId : undefined;

  // متن خام در همین فیلد نگه داشته می‌شود تا نقطه اعشار هنگام تایپ حذف نشود
  // («۱۰٫۵» نباید وسط تایپ به «۱۰۵» تبدیل شود). مقدار عددی همچنان به والد می‌رود.
  const [text, setText] = useState<string>(() => (value === '' ? '' : String(value)));
  const emitted = useRef<number | ''>(value);

  useEffect(() => {
    // تغییر از بیرون (مثلاً پاک کردن فرم) → همگام‌سازی متن
    if (value !== emitted.current) {
      setText(value === '' ? '' : String(value));
      emitted.current = value;
    }
  }, [value]);

  const handleChange = (raw: string) => {
    const next = sanitizeNumericText(raw);
    setText(next);
    const parsed = toNumberValue(next);
    emitted.current = parsed;
    onChange(parsed);
  };

  return (
    <div className="field">
      <label htmlFor={inputId}>
        {label}
        {suffix ? <span className="muted"> ({suffix})</span> : null}
      </label>
      <input
        id={inputId}
        type="text"
        inputMode="decimal"
        dir="ltr"
        autoComplete="off"
        value={text}
        placeholder={placeholder}
        disabled={disabled}
        aria-invalid={error ? 'true' : undefined}
        aria-describedby={describedBy}
        onChange={(event) => handleChange(event.target.value)}
        onBlur={() => {
          // خروج از فیلد: نمایش تمیز مقدار نهایی
          const parsed = toNumberValue(text);
          setText(parsed === '' ? '' : String(parsed));
          emitted.current = parsed;
          if (parsed !== value) onChange(parsed);
        }}
      />
      {error ? (
        <span className="field__error" id={errorId} role="alert">
          {error}
        </span>
      ) : null}
      {!error && hint ? (
        <span className="field__hint" id={hintId}>
          {hint}
        </span>
      ) : null}
    </div>
  );
}

export function TextField({
  label,
  value,
  onChange,
  error,
  hint,
  dir,
  placeholder,
  disabled,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  hint?: string;
  dir?: 'rtl' | 'ltr';
  placeholder?: string;
  disabled?: boolean;
}) {
  const { inputId, errorId, hintId } = useFieldIds();
  const describedBy = error ? errorId : hint ? hintId : undefined;
  return (
    <div className="field">
      <label htmlFor={inputId}>{label}</label>
      <input
        id={inputId}
        type="text"
        dir={dir}
        value={value}
        placeholder={placeholder}
        disabled={disabled}
        aria-invalid={error ? 'true' : undefined}
        aria-describedby={describedBy}
        onChange={(event) => onChange(event.target.value)}
      />
      {error ? (
        <span className="field__error" id={errorId} role="alert">
          {error}
        </span>
      ) : null}
      {!error && hint ? (
        <span className="field__hint" id={hintId}>
          {hint}
        </span>
      ) : null}
    </div>
  );
}

export function SelectField({
  label,
  value,
  onChange,
  options,
  error,
  hint,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
  error?: string;
  hint?: string;
}) {
  const { inputId, errorId, hintId } = useFieldIds();
  const describedBy = error ? errorId : hint ? hintId : undefined;
  return (
    <div className="field">
      <label htmlFor={inputId}>{label}</label>
      <select
        id={inputId}
        value={value}
        aria-invalid={error ? 'true' : undefined}
        aria-describedby={describedBy}
        onChange={(event) => onChange(event.target.value)}
      >
        {options.length === 0 ? <option value="">— گزینه‌ای ثبت نشده —</option> : null}
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      {error ? (
        <span className="field__error" id={errorId} role="alert">
          {error}
        </span>
      ) : null}
      {!error && hint ? (
        <span className="field__hint" id={hintId}>
          {hint}
        </span>
      ) : null}
    </div>
  );
}

export function CheckboxField({
  label,
  checked,
  onChange,
  hint,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  hint?: string;
}) {
  return (
    <div>
      <label className="checkbox">
        <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
        <span>{label}</span>
      </label>
      {hint ? <span className="field__hint">{hint}</span> : null}
    </div>
  );
}

export function Alert({
  kind = 'info',
  title,
  children,
}: {
  kind?: 'info' | 'error' | 'ok' | 'warn';
  title?: string;
  children: ReactNode;
}) {
  return (
    <div className={`alert alert--${kind}`} role={kind === 'error' ? 'alert' : undefined}>
      {title ? <strong>{title} </strong> : null}
      {children}
    </div>
  );
}

export function Card({ title, hint, children }: { title?: string; hint?: string; children: ReactNode }) {
  return (
    <section className="card">
      {title ? <h2 className="card__title">{title}</h2> : null}
      {hint ? <p className="card__hint">{hint}</p> : null}
      {children}
    </section>
  );
}

/** نمایش ابعاد با ارقام فارسی */
export function mm(value: number): string {
  return `${formatNumber(value)} mm`;
}
