import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react';
import { useId, useRef, useState } from 'react';
import { parseNumericInput, formatInputNumber } from '../lib/format';

/* ------------------------------ Field wrapper ----------------------------- */

interface FieldProps {
  label: string;
  htmlFor?: string;
  required?: boolean;
  hint?: string;
  error?: string;
  children: ReactNode;
}

export function Field({ label, htmlFor, required, hint, error, children }: FieldProps) {
  return (
    <div className="field">
      <label className="field__label" htmlFor={htmlFor}>
        {label}
        {required ? (
          <span className="required" aria-hidden="true">
            *
          </span>
        ) : null}
      </label>
      {children}
      {hint ? <span className="field__hint">{hint}</span> : null}
      {error ? (
        <span className="field__error" role="alert">
          {error}
        </span>
      ) : null}
    </div>
  );
}

/* -------------------------------- Text input ------------------------------ */

interface TextFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value'> {
  label: string;
  value: string;
  onChange: (value: string) => void;
  hint?: string;
  error?: string;
  required?: boolean;
}

export function TextField({ label, value, onChange, hint, error, required, ...rest }: TextFieldProps) {
  const autoId = useId();
  const id = rest.id ?? autoId;
  return (
    <Field label={label} htmlFor={id} required={required} hint={hint} error={error}>
      <input
        {...rest}
        id={id}
        className={`input${error ? ' input--error' : ''}`}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        required={required}
      />
    </Field>
  );
}

/* ------------------------------- Number input ----------------------------- */

interface NumberFieldProps {
  label: string;
  value: number | '';
  onChange: (value: number | '') => void;
  hint?: string;
  error?: string;
  required?: boolean;
  min?: number;
  max?: number;
  step?: number;
  integer?: boolean;
  suffix?: string;
  disabled?: boolean;
  id?: string;
  placeholder?: string;
}

/**
 * ورودی عددی که ارقام فارسی و جداکننده هزارگان را می‌پذیرد.
 * مقدار نمایش‌داده‌شده جداکننده هزارگان دارد و مقدار ذخیره‌شده خالص عددی است.
 */
export function NumberField({
  label,
  value,
  onChange,
  hint,
  error,
  required,
  min,
  max,
  step,
  integer,
  suffix,
  disabled,
  id: explicitId,
  placeholder,
}: NumberFieldProps) {
  const autoId = useId();
  const id = explicitId ?? autoId;
  // هنگام تایپ، جداکننده هزارگان زنده اعمال می‌شود و جای نشانگر حفظ می‌شود؛
  // فقط وقتی کاربر در حال تایپ قسمت اعشار است (نقطه/ممیز زده)، متن خام نگه داشته
  // می‌شود تا نقطه اعشار در لحظه تایپ پاک نشود.
  const [focused, setFocused] = useState(false);
  const [text, setText] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const shown = focused ? text : value === '' ? '' : formatInputNumber(value);
  return (
    <Field label={label} htmlFor={id} required={required} hint={hint} error={error}>
      <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
        <input
          ref={inputRef}
          id={id}
          className={`input input--numeric${error ? ' input--error' : ''}`}
          inputMode={integer ? 'numeric' : 'decimal'}
          type="text"
          value={shown}
          placeholder={placeholder}
          disabled={disabled}
          aria-invalid={error ? true : undefined}
          onFocus={() => {
            setText(value === '' ? '' : formatInputNumber(value));
            setFocused(true);
          }}
          onChange={(event) => {
            const raw = event.target.value;
            if (raw.trim() === '') {
              setText('');
              onChange('');
              return;
            }
            const parsed = parseNumericInput(raw);
            if (parsed === null) {
              setText(raw);
              return;
            }
            const nextValue = integer ? Math.trunc(parsed) : parsed;
            const typingDecimal = !integer && /[٫.]/.test(raw);
            if (typingDecimal) {
              setText(raw);
              onChange(nextValue);
              return;
            }
            const formatted = formatInputNumber(nextValue);
            const caret = event.target.selectionStart ?? raw.length;
            const digitsBefore = (raw.slice(0, caret).match(/[0-9۰-۹٠-٩]/g) ?? []).length;
            setText(formatted);
            onChange(nextValue);
            requestAnimationFrame(() => {
              const el = inputRef.current;
              if (!el) return;
              let seen = 0;
              let pos = formatted.length;
              for (let i = 0; i < formatted.length; i += 1) {
                if (/[0-9۰-۹٠-٩]/.test(formatted[i] ?? '')) {
                  seen += 1;
                  if (seen === digitsBefore) {
                    pos = i + 1;
                    break;
                  }
                }
              }
              if (digitsBefore === 0) pos = 0;
              el.setSelectionRange(pos, pos);
            });
          }}
          onBlur={() => {
            setFocused(false);
            if (value === '') return;
            let next = value;
            if (min !== undefined && next < min) next = min;
            if (max !== undefined && next > max) next = max;
            if (next !== value) onChange(next);
          }}
          step={step}
        />
        {suffix ? (
          <span
            className="tiny muted"
            style={{ position: 'absolute', insetInlineEnd: '0.6rem', pointerEvents: 'none' }}
          >
            {suffix}
          </span>
        ) : null}
      </div>
    </Field>
  );
}

/* ------------------------------- Select input ----------------------------- */

interface SelectFieldProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'onChange' | 'value'> {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
  placeholder?: string;
  hint?: string;
  error?: string;
  required?: boolean;
}

export function SelectField({
  label,
  value,
  onChange,
  options,
  placeholder,
  hint,
  error,
  required,
  ...rest
}: SelectFieldProps) {
  const autoId = useId();
  const id = rest.id ?? autoId;
  return (
    <Field label={label} htmlFor={id} required={required} hint={hint} error={error}>
      <select
        {...rest}
        id={id}
        className={`select${error ? ' input--error' : ''}`}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-invalid={error ? true : undefined}
      >
        {placeholder ? <option value="">{placeholder}</option> : null}
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </Field>
  );
}

/* ------------------------------ Textarea input ---------------------------- */

interface TextareaFieldProps extends Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'onChange' | 'value'> {
  label: string;
  value: string;
  onChange: (value: string) => void;
  hint?: string;
  error?: string;
  required?: boolean;
}

export function TextareaField({ label, value, onChange, hint, error, required, ...rest }: TextareaFieldProps) {
  const autoId = useId();
  const id = rest.id ?? autoId;
  return (
    <Field label={label} htmlFor={id} required={required} hint={hint} error={error}>
      <textarea
        {...rest}
        id={id}
        className={`textarea${error ? ' input--error' : ''}`}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </Field>
  );
}

/* -------------------------------- Checkbox -------------------------------- */

export function CheckboxField({
  label,
  checked,
  onChange,
  hint,
  id: explicitId,
  disabled,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  hint?: string;
  id?: string;
  disabled?: boolean;
}) {
  const autoId = useId();
  const id = explicitId ?? autoId;
  return (
    <div className="checkbox-row">
      <input id={id} type="checkbox" checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} />
      <div>
        <label htmlFor={id} style={{ fontWeight: 600, cursor: 'pointer' }}>
          {label}
        </label>
        {hint ? <div className="field__hint">{hint}</div> : null}
      </div>
    </div>
  );
}

/* -------------------------------- Feedback -------------------------------- */

export function Alert({
  kind = 'info',
  title,
  children,
}: {
  kind?: 'info' | 'success' | 'warning' | 'error';
  title?: string;
  children?: ReactNode;
}) {
  const icon = kind === 'error' ? '⛔' : kind === 'warning' ? '⚠️' : kind === 'success' ? '✔️' : 'ℹ️';
  return (
    <div className={`alert alert--${kind}`} role={kind === 'error' ? 'alert' : 'status'}>
      <span className="alert__icon" aria-hidden="true">
        {icon}
      </span>
      <div>
        {title ? <strong style={{ display: 'block', marginBottom: '0.15rem' }}>{title}</strong> : null}
        {children}
      </div>
    </div>
  );
}

export function Spinner({ light }: { light?: boolean }) {
  return <span className={`spinner${light ? ' spinner--light' : ''}`} aria-hidden="true" />;
}

export function Loading({ label = 'در حال بارگذاری…' }: { label?: string }) {
  return (
    <div className="loading-block" role="status" aria-live="polite">
      <Spinner />
      <span>{label}</span>
    </div>
  );
}

export function EmptyState({
  title,
  text,
  action,
  icon = '📄',
}: {
  title: string;
  text?: string;
  action?: ReactNode;
  icon?: string;
}) {
  return (
    <div className="state">
      <div className="state__icon" aria-hidden="true">
        {icon}
      </div>
      <div className="state__title">{title}</div>
      {text ? <p className="state__text">{text}</p> : null}
      {action}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="state" role="alert">
      <div className="state__icon" aria-hidden="true">
        ⛔
      </div>
      <div className="state__title">دریافت اطلاعات انجام نشد</div>
      <p className="state__text">{message}</p>
      {onRetry ? (
        <button type="button" className="btn" onClick={onRetry}>
          تلاش دوباره
        </button>
      ) : null}
    </div>
  );
}

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="card__header" style={{ marginBottom: '1rem' }}>
      <div>
        <h1 style={{ margin: 0, fontSize: '1.25rem' }}>{title}</h1>
        {subtitle ? <p className="card__subtitle">{subtitle}</p> : null}
      </div>
      {actions ? <div className="row">{actions}</div> : null}
    </div>
  );
}

export function StatusBadge({ status }: { status: string }) {
  const labels: Record<string, string> = { draft: 'پیش‌نویس', final: 'نهایی', cancelled: 'لغو شده' };
  return <span className={`badge badge--${status}`}>{labels[status] ?? status}</span>;
}

/* --------------------------------- Button -------------------------------- */

interface ButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'className'> {
  variant?: 'default' | 'primary' | 'danger' | 'ghost';
  size?: 'sm' | 'md';
  block?: boolean;
}

export function Button({ variant = 'default', size = 'md', block, children, ...rest }: ButtonProps) {
  const classes = [
    'btn',
    variant !== 'default' ? `btn--${variant}` : '',
    size === 'sm' ? 'btn--sm' : '',
    block ? 'btn--block' : '',
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <button type="button" {...rest} className={classes}>
      {children}
    </button>
  );
}
