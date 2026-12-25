import { useState } from 'react';
import { useApi } from '../lib/useApi';
import { api, ApiError } from '../lib/api';
import type { BoardRate, CoverRate, CoverSheetSize } from '../../shared/types';
import {
  COVER_KIND_LABELS,
  coverSheetSizeLabel,
  formatJalaliDate,
  formatNumber,
  formatToman,
  isoToJalaliInput,
  jalaliStringToIso,
  todayJalaliInput,
} from '../lib/format';
import { useAuth } from '../lib/auth-hooks';
import { hasPermission } from '../../shared/permissions';
import { useToast } from '../lib/toast-hooks';
import {
  Alert,
  CheckboxField,
  EmptyState,
  ErrorState,
  Loading,
  NumberField,
  PageHeader,
  SelectField,
  TextField,
} from '../components/ui';

type Tab = 'board' | 'cover';

interface BoardForm {
  title: string;
  thicknessMm: string;
  sheetWidthMm: number | '';
  sheetLengthMm: number | '';
  pricePerKgToman: number | '';
  sheetWeightKg: number | '';
  moldCostToman: number | '';
  effectiveFrom: string;
  active: boolean;
  note: string;
}

interface CoverForm {
  title: string;
  kind: string;
  sheetWidthMm: number | '';
  sheetLengthMm: number | '';
  pricePerSheetToman: number | '';
  effectiveFrom: string;
  active: boolean;
  note: string;
}

const emptyBoardForm = (): BoardForm => ({
  title: '',
  thicknessMm: '2',
  sheetWidthMm: 880,
  sheetLengthMm: 1200,
  pricePerKgToman: '',
  sheetWeightKg: '',
  moldCostToman: '',
  effectiveFrom: todayJalaliInput(),
  active: true,
  note: '',
});

const emptyCoverForm = (): CoverForm => ({
  title: '',
  kind: 'glossy',
  sheetWidthMm: 500,
  sheetLengthMm: 700,
  pricePerSheetToman: '',
  effectiveFrom: todayJalaliInput(),
  active: true,
  note: '',
});

export default function RatesPage() {
  const { user } = useAuth();
  // تغییر نرخ‌ها با مجوز manage_rates کنترل می‌شود، نه با نقش
  const isAdmin = user ? hasPermission(user, 'manage_rates') : false;
  const [tab, setTab] = useState<Tab>('board');
  const [includeInactive, setIncludeInactive] = useState(true);

  return (
    <>
      <PageHeader
        title="نرخ‌ها"
        subtitle="مقوا بر اساس قیمت هر کیلو و وزن؛ گلاسه از نرخ کاغذ و سلفون تنظیمات، انواع دیگر از نرخ شیت ثبت‌شده"
      />

      <div className="card" style={{ paddingBottom: '0.3rem' }}>
        <div className="row" style={{ marginBottom: '0.6rem' }}>
          <button
            type="button"
            className={`btn btn--sm${tab === 'board' ? ' btn--primary' : ''}`}
            onClick={() => setTab('board')}
            aria-pressed={tab === 'board'}
          >
            نرخ مقوا
          </button>
          <button
            type="button"
            className={`btn btn--sm${tab === 'cover' ? ' btn--primary' : ''}`}
            onClick={() => setTab('cover')}
            aria-pressed={tab === 'cover'}
          >
            نرخ روکش کاغذی
          </button>
          <span style={{ flex: 1 }} />
          <label className="tiny muted row" style={{ gap: '0.35rem' }}>
            <input
              type="checkbox"
              checked={includeInactive}
              onChange={(event) => setIncludeInactive(event.target.checked)}
            />
            نمایش نرخ‌های غیرفعال
          </label>
        </div>
      </div>

      {tab === 'board' ? (
        <BoardRatesSection isAdmin={isAdmin} includeInactive={includeInactive} />
      ) : (
        <>
          <CoverRatesSection isAdmin={isAdmin} includeInactive={includeInactive} />
          <CoverSheetSizesSection isAdmin={isAdmin} includeInactive={includeInactive} />
        </>
      )}
    </>
  );
}

/* ------------------------------- نرخ مقوا -------------------------------- */

function BoardRatesSection({ isAdmin, includeInactive }: { isAdmin: boolean; includeInactive: boolean }) {
  const path = `/rates/board${includeInactive ? '?includeInactive=1' : ''}`;
  const { data, loading, error, reload } = useApi<BoardRate[]>(path);
  const [form, setForm] = useState<BoardForm>(emptyBoardForm);
  const [editing, setEditing] = useState<BoardRate | null>(null);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const toast = useToast();

  const startCreate = () => {
    setEditing(null);
    setForm(emptyBoardForm());
    setFieldErrors({});
    setFormError(null);
    setOpen(true);
  };

  const startEdit = (rate: BoardRate) => {
    setEditing(rate);
    setForm({
      title: rate.title,
      thicknessMm: String(rate.thicknessMm),
      sheetWidthMm: rate.sheetWidthMm,
      sheetLengthMm: rate.sheetLengthMm,
      pricePerKgToman: rate.pricePerKgToman,
      sheetWeightKg: rate.sheetWeightKg,
      moldCostToman: rate.moldCostToman || '',
      effectiveFrom: isoToJalaliInput(rate.effectiveFrom),
      active: rate.active,
      note: rate.note ?? '',
    });
    setFieldErrors({});
    setFormError(null);
    setOpen(true);
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setFormError(null);
    setFieldErrors({});
    const effectiveFrom = jalaliStringToIso(form.effectiveFrom);
    if (!effectiveFrom) {
      setFieldErrors({ effectiveFrom: 'تاریخ مؤثر معتبر نیست. قالب: ۱۴۰۵/۰۱/۰۱' });
      setSaving(false);
      return;
    }
    const body = {
      title: form.title.trim(),
      thicknessMm: Number(form.thicknessMm),
      sheetWidthMm: form.sheetWidthMm === '' ? 0 : form.sheetWidthMm,
      sheetLengthMm: form.sheetLengthMm === '' ? 0 : form.sheetLengthMm,
      pricePerKgToman: form.pricePerKgToman === '' ? 0 : form.pricePerKgToman,
      sheetWeightKg: form.sheetWeightKg === '' ? 0 : form.sheetWeightKg,
      moldCostToman: form.moldCostToman === '' ? 0 : form.moldCostToman,
      effectiveFrom,
      active: form.active,
      note: form.note.trim() || null,
    };
    try {
      if (editing) {
        await api.put(`/rates/board/${editing.id}`, body);
        toast.success('نرخ مقوا به‌روزرسانی شد.');
      } else {
        await api.post('/rates/board', body);
        toast.success('نرخ مقوا ثبت شد.');
      }
      setOpen(false);
      reload();
    } catch (err) {
      if (err instanceof ApiError) {
        setFormError(err.message);
        setFieldErrors(err.fieldErrors);
      } else {
        setFormError('ذخیره نرخ مقوا ناموفق بود.');
      }
    } finally {
      setSaving(false);
    }
  };

  const newVersion = async (rate: BoardRate) => {
    const price = window.prompt(
      `قیمت جدید هر کیلو (تومان) برای «${rate.title}» را وارد کنید.\nنرخ فعلی: ${rate.pricePerKgToman}`,
      String(rate.pricePerKgToman),
    );
    if (price === null) return;
    const value = Number(price.replace(/[^\d.]/g, ''));
    if (!Number.isFinite(value) || value <= 0) {
      toast.error('مبلغ واردشده معتبر نیست.');
      return;
    }
    const dateInput = window.prompt('تاریخ مؤثر نسخه جدید (شمسی):', todayJalaliInput());
    if (dateInput === null) return;
    const effectiveFrom = jalaliStringToIso(dateInput);
    if (!effectiveFrom) {
      toast.error('تاریخ واردشده معتبر نیست.');
      return;
    }
    try {
      await api.post(`/rates/board/${rate.id}/version`, { pricePerKgToman: value, effectiveFrom });
      toast.success('نسخه جدید نرخ مقوا ساخته شد و نرخ قبلی غیرفعال شد.');
      reload();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'ساخت نسخه جدید ناموفق بود.');
    }
  };

  const toggleActive = async (rate: BoardRate) => {
    try {
      await api.put(`/rates/board/${rate.id}`, {
        title: rate.title,
        thicknessMm: rate.thicknessMm,
        sheetWidthMm: rate.sheetWidthMm,
        sheetLengthMm: rate.sheetLengthMm,
        pricePerKgToman: rate.pricePerKgToman,
        sheetWeightKg: rate.sheetWeightKg,
      moldCostToman: rate.moldCostToman || '',
        effectiveFrom: rate.effectiveFrom,
        active: !rate.active,
        note: rate.note,
      });
      toast.success(rate.active ? 'نرخ غیرفعال شد.' : 'نرخ فعال شد.');
      reload();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'تغییر وضعیت نرخ ناموفق بود.');
    }
  };

  const remove = async (rate: BoardRate) => {
    if (!window.confirm(`حذف نرخ «${rate.title}»؟ اگر در استعلامی استفاده شده باشد حذف انجام نمی‌شود.`)) return;
    try {
      await api.delete(`/rates/board/${rate.id}`);
      toast.success('نرخ حذف شد.');
      reload();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'حذف ناموفق بود.');
    }
  };

  const sheetCost =
    form.pricePerKgToman !== '' && form.sheetWeightKg !== ''
      ? Math.round(form.pricePerKgToman * form.sheetWeightKg)
      : null;

  return (
    <>
      {isAdmin ? (
        <div className="card">
          <div className="card__header">
            <h2 className="card__title">{editing ? 'ویرایش نرخ مقوا' : 'نرخ مقوای جدید'}</h2>
            {!open ? (
              <button type="button" className="btn btn--primary btn--sm" onClick={startCreate}>
                ＋ نرخ جدید
              </button>
            ) : (
              <button type="button" className="btn btn--sm btn--ghost" onClick={() => setOpen(false)}>
                بستن
              </button>
            )}
          </div>

          {open ? (
            <>
              {formError ? <Alert kind="error">{formError}</Alert> : null}
              <form onSubmit={submit} noValidate>
                <TextField
                  label="عنوان نرخ"
                  value={form.title}
                  onChange={(value) => setForm((prev) => ({ ...prev, title: value }))}
                  required
                  error={fieldErrors.title}
                  hint="مثلاً: مقوا دوتکه ۲ میلی‌متر — کارخانه الف"
                />
                <div className="grid grid--3">
                  <SelectField
                    label="ضخامت"
                    value={form.thicknessMm}
                    onChange={(value) => setForm((prev) => ({ ...prev, thicknessMm: value }))}
                    options={[
                      { value: '1.5', label: '۱.۵ میلی‌متر' },
                      { value: '2', label: '۲ میلی‌متر' },
                    ]}
                    required
                    error={fieldErrors.thicknessMm}
                  />
                  <NumberField
                    label="عرض ورق"
                    value={form.sheetWidthMm}
                    onChange={(value) => setForm((prev) => ({ ...prev, sheetWidthMm: value }))}
                    suffix="mm"
                    integer
                    required
                    error={fieldErrors.sheetWidthMm}
                  />
                  <NumberField
                    label="طول ورق"
                    value={form.sheetLengthMm}
                    onChange={(value) => setForm((prev) => ({ ...prev, sheetLengthMm: value }))}
                    suffix="mm"
                    integer
                    required
                    error={fieldErrors.sheetLengthMm}
                  />
                </div>
                <div className="grid grid--3">
                  <NumberField
                    label="قیمت هر کیلو"
                    value={form.pricePerKgToman}
                    onChange={(value) => setForm((prev) => ({ ...prev, pricePerKgToman: value }))}
                    suffix="تومان"
                    integer
                    required
                    error={fieldErrors.pricePerKgToman}
                  />
                  <NumberField
                    label="وزن یک ورق"
                    value={form.sheetWeightKg}
                    onChange={(value) => setForm((prev) => ({ ...prev, sheetWeightKg: value }))}
                    suffix="kg"
                    step={0.01}
                    required
                    error={fieldErrors.sheetWeightKg}
                  />
                  <NumberField
                    label="هزینه ساخت قالب (این مدل)"
                    value={form.moldCostToman}
                    onChange={(value) => setForm((prev) => ({ ...prev, moldCostToman: value }))}
                    suffix="تومان"
                    integer
                    hint="برای هر سفارش ثابت است؛ در استعلام خودکار می‌آید و قابل ویرایش است. خالی/۰ یعنی قالب ندارد"
                    error={fieldErrors.moldCostToman}
                  />
                  <TextField
                    label="تاریخ مؤثر (شمسی)"
                    value={form.effectiveFrom}
                    onChange={(value) => setForm((prev) => ({ ...prev, effectiveFrom: value }))}
                    hint="قالب: ۱۴۰۵/۰۱/۰۱"
                    error={fieldErrors.effectiveFrom}
                    required
                    dir="ltr"
                  />
                </div>
                <Alert kind="info">
                  هزینه یک ورق = قیمت هر کیلو × وزن ورق ={' '}
                  {sheetCost === null ? '—' : formatToman(sheetCost)}
                </Alert>
                <TextField
                  label="توضیحات"
                  value={form.note}
                  onChange={(value) => setForm((prev) => ({ ...prev, note: value }))}
                  error={fieldErrors.note}
                />
                <CheckboxField
                  label="نرخ فعال است"
                  checked={form.active}
                  onChange={(checked) => setForm((prev) => ({ ...prev, active: checked }))}
                />
                <div className="row mt-1">
                  <button type="submit" className="btn btn--primary" disabled={saving}>
                    {saving ? 'در حال ذخیره…' : editing ? 'ذخیره تغییرات' : 'ثبت نرخ'}
                  </button>
                  <button type="button" className="btn" onClick={() => setOpen(false)}>
                    انصراف
                  </button>
                </div>
              </form>
            </>
          ) : (
            <p className="tiny muted mb-0">
              هیچ قیمت یا وزن حدسی در سامانه ثبت نمی‌شود؛ نرخ‌ها باید توسط مدیر و بر اساس فاکتور واقعی وارد شوند.
            </p>
          )}
        </div>
      ) : (
        <Alert kind="info">ثبت و تغییر نرخ‌ها فقط توسط مدیر انجام می‌شود.</Alert>
      )}

      <div className="card card--flush">
        {loading ? (
          <Loading />
        ) : error ? (
          <ErrorState message={error} onRetry={reload} />
        ) : !data || data.length === 0 ? (
          <EmptyState
            icon="💰"
            title="هیچ نرخ مقوایی ثبت نشده است"
            text="برای محاسبه استعلام، حداقل یک نرخ مقوای فعال لازم است."
          />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>عنوان</th>
                  <th>ضخامت</th>
                  <th>ورق</th>
                  <th>قیمت کیلو</th>
                  <th>وزن ورق</th>
                  <th>هزینه ورق</th>
                  <th>مؤثر از</th>
                  <th>وضعیت</th>
                  {isAdmin ? <th /> : null}
                </tr>
              </thead>
              <tbody>
                {data.map((rate) => (
                  <tr key={rate.id}>
                    <td>{rate.title}</td>
                    <td className="num">{formatNumber(rate.thicknessMm, rate.thicknessMm === 1.5 ? 1 : 0)}</td>
                    <td className="num">
                      {formatNumber(rate.sheetWidthMm)}×{formatNumber(rate.sheetLengthMm)}
                    </td>
                    <td className="num">{formatToman(rate.pricePerKgToman)}</td>
                    <td className="num">{formatNumber(rate.sheetWeightKg, 2)} kg</td>
                    <td className="num">
                      {formatToman(Math.round(rate.pricePerKgToman * rate.sheetWeightKg))}
                      {rate.moldCostToman > 0 ? <div className="field__hint">قالب: {formatToman(rate.moldCostToman)}</div> : null}
                    </td>
                    <td className="tiny">{formatJalaliDate(rate.effectiveFrom)}</td>
                    <td>
                      <span className={`badge badge--${rate.active ? 'active' : 'inactive'}`}>
                        {rate.active ? 'فعال' : 'غیرفعال'}
                      </span>
                    </td>
                    {isAdmin ? (
                      <td className="actions">
                        <button type="button" className="btn btn--sm" onClick={() => startEdit(rate)}>
                          ویرایش
                        </button>{' '}
                        <button type="button" className="btn btn--sm" onClick={() => void newVersion(rate)}>
                          نسخه جدید
                        </button>{' '}
                        <button type="button" className="btn btn--sm" onClick={() => void toggleActive(rate)}>
                          {rate.active ? 'غیرفعال' : 'فعال'}
                        </button>{' '}
                        <button type="button" className="btn btn--sm btn--danger" onClick={() => void remove(rate)}>
                          حذف
                        </button>
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <Alert kind="info" title="تاریخچه نرخ">
        تغییر نرخ، استعلام‌های نهایی‌شده قبلی را تغییر نمی‌دهد. نرخ و مشخصات ورق در لحظه نهایی‌سازی داخل سفارش
        ذخیره (snapshot) می‌شود. برای گران‌شدن نرخ، از «نسخه جدید» استفاده کنید تا نرخ قبلی در تاریخچه بماند.
      </Alert>
    </>
  );
}

/* ------------------------------- نرخ روکش -------------------------------- */

function CoverRatesSection({ isAdmin, includeInactive }: { isAdmin: boolean; includeInactive: boolean }) {
  const path = `/rates/cover${includeInactive ? '?includeInactive=1' : ''}`;
  const { data, loading, error, reload } = useApi<CoverRate[]>(path);
  const [form, setForm] = useState<CoverForm>(emptyCoverForm);
  const [editing, setEditing] = useState<CoverRate | null>(null);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const toast = useToast();

  const startCreate = () => {
    setEditing(null);
    setForm(emptyCoverForm());
    setFieldErrors({});
    setFormError(null);
    setOpen(true);
  };

  const startEdit = (rate: CoverRate) => {
    setEditing(rate);
    setForm({
      title: rate.title,
      kind: rate.kind,
      sheetWidthMm: rate.sheetWidthMm,
      sheetLengthMm: rate.sheetLengthMm,
      pricePerSheetToman: rate.pricePerSheetToman,
      effectiveFrom: isoToJalaliInput(rate.effectiveFrom),
      active: rate.active,
      note: rate.note ?? '',
    });
    setFieldErrors({});
    setFormError(null);
    setOpen(true);
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setFormError(null);
    setFieldErrors({});
    const effectiveFrom = jalaliStringToIso(form.effectiveFrom);
    if (!effectiveFrom) {
      setFieldErrors({ effectiveFrom: 'تاریخ مؤثر معتبر نیست. قالب: ۱۴۰۵/۰۱/۰۱' });
      setSaving(false);
      return;
    }
    const body = {
      title: form.title.trim(),
      kind: form.kind,
      sheetWidthMm: form.sheetWidthMm === '' ? 0 : form.sheetWidthMm,
      sheetLengthMm: form.sheetLengthMm === '' ? 0 : form.sheetLengthMm,
      pricePerSheetToman: form.pricePerSheetToman === '' ? 0 : form.pricePerSheetToman,
      effectiveFrom,
      active: form.active,
      note: form.note.trim() || null,
    };
    try {
      if (editing) {
        await api.put(`/rates/cover/${editing.id}`, body);
        toast.success('نرخ روکش به‌روزرسانی شد.');
      } else {
        await api.post('/rates/cover', body);
        toast.success('نرخ روکش ثبت شد.');
      }
      setOpen(false);
      reload();
    } catch (err) {
      if (err instanceof ApiError) {
        setFormError(err.message);
        setFieldErrors(err.fieldErrors);
      } else {
        setFormError('ذخیره نرخ روکش ناموفق بود.');
      }
    } finally {
      setSaving(false);
    }
  };

  const newVersion = async (rate: CoverRate) => {
    const price = window.prompt(
      `قیمت جدید هر شیت (تومان) برای «${rate.title}»:\nقیمت فعلی: ${rate.pricePerSheetToman}`,
      String(rate.pricePerSheetToman),
    );
    if (price === null) return;
    const value = Number(price.replace(/[^\d.]/g, ''));
    if (!Number.isFinite(value) || value <= 0) {
      toast.error('مبلغ واردشده معتبر نیست.');
      return;
    }
    const dateInput = window.prompt('تاریخ مؤثر نسخه جدید (شمسی):', todayJalaliInput());
    if (dateInput === null) return;
    const effectiveFrom = jalaliStringToIso(dateInput);
    if (!effectiveFrom) {
      toast.error('تاریخ واردشده معتبر نیست.');
      return;
    }
    try {
      await api.post(`/rates/cover/${rate.id}/version`, { pricePerSheetToman: value, effectiveFrom });
      toast.success('نسخه جدید نرخ روکش ساخته شد و نرخ قبلی غیرفعال شد.');
      reload();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'ساخت نسخه جدید ناموفق بود.');
    }
  };

  const toggleActive = async (rate: CoverRate) => {
    try {
      await api.put(`/rates/cover/${rate.id}`, {
        title: rate.title,
        kind: rate.kind,
        sheetWidthMm: rate.sheetWidthMm,
        sheetLengthMm: rate.sheetLengthMm,
        pricePerSheetToman: rate.pricePerSheetToman,
        effectiveFrom: rate.effectiveFrom,
        active: !rate.active,
        note: rate.note,
      });
      toast.success(rate.active ? 'نرخ غیرفعال شد.' : 'نرخ فعال شد.');
      reload();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'تغییر وضعیت ناموفق بود.');
    }
  };

  const remove = async (rate: CoverRate) => {
    if (!window.confirm(`حذف نرخ روکش «${rate.title}»؟`)) return;
    try {
      await api.delete(`/rates/cover/${rate.id}`);
      toast.success('نرخ حذف شد.');
      reload();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'حذف ناموفق بود.');
    }
  };

  return (
    <>
      {isAdmin ? (
        <div className="card">
          <div className="card__header">
            <h2 className="card__title">{editing ? 'ویرایش نرخ روکش' : 'نرخ روکش کاغذی جدید'}</h2>
            {!open ? (
              <button type="button" className="btn btn--primary btn--sm" onClick={startCreate}>
                ＋ نرخ جدید
              </button>
            ) : (
              <button type="button" className="btn btn--sm btn--ghost" onClick={() => setOpen(false)}>
                بستن
              </button>
            )}
          </div>

          {open ? (
            <>
              {formError ? <Alert kind="error">{formError}</Alert> : null}
              <form onSubmit={submit} noValidate>
                <div className="grid grid--2">
                  <TextField
                    label="عنوان یا نوع روکش"
                    value={form.title}
                    onChange={(value) => setForm((prev) => ({ ...prev, title: value }))}
                    required
                    error={fieldErrors.title}
                  />
                  <SelectField
                    label="نوع"
                    value={form.kind}
                    onChange={(value) => setForm((prev) => ({ ...prev, kind: value }))}
                    options={Object.entries(COVER_KIND_LABELS).map(([value, label]) => ({ value, label }))}
                    required
                    error={fieldErrors.kind}
                  />
                </div>
                <div className="grid grid--3">
                  <NumberField
                    label="عرض شیت"
                    value={form.sheetWidthMm}
                    onChange={(value) => setForm((prev) => ({ ...prev, sheetWidthMm: value }))}
                    suffix="mm"
                    integer
                    required
                    error={fieldErrors.sheetWidthMm}
                    hint="سایز رایج: ۳۰×۴۵، ۳۵×۵۰، ۴۵×۶۰، ۵۰×۷۰، ۳۵×۷۰، ۳۰×۶۰ سانتی‌متر (سایز دیگر هم آزادانه ثبت می‌شود)"
                  />
                  <NumberField
                    label="طول شیت"
                    value={form.sheetLengthMm}
                    onChange={(value) => setForm((prev) => ({ ...prev, sheetLengthMm: value }))}
                    suffix="mm"
                    integer
                    required
                    error={fieldErrors.sheetLengthMm}
                  />
                  {form.kind === 'glossy' ? (
                    <div className="field">
                      <span className="field__label">قیمت شیت گلاسه</span>
                      <strong>محاسبه خودکار از تنظیمات</strong>
                      <span className="field__hint">گرماژ و نرخ کاغذ/سلفون در تنظیمات مدیر و همین استعلام قابل ویرایش است.</span>
                    </div>
                  ) : (
                    <NumberField
                      label="قیمت هر شیت"
                      value={form.pricePerSheetToman}
                      onChange={(value) => setForm((prev) => ({ ...prev, pricePerSheetToman: value }))}
                      suffix="تومان"
                      integer
                      min={1}
                      required
                      error={fieldErrors.pricePerSheetToman}
                      hint="برای روکش‌های غیرگلاسه، این قیمت در محاسبه استفاده می‌شود."
                    />
                  )}
                </div>
                <div className="grid grid--2">
                  <TextField
                    label="تاریخ مؤثر (شمسی)"
                    value={form.effectiveFrom}
                    onChange={(value) => setForm((prev) => ({ ...prev, effectiveFrom: value }))}
                    hint="قالب: ۱۴۰۵/۰۱/۰۱"
                    error={fieldErrors.effectiveFrom}
                    required
                    dir="ltr"
                  />
                  <TextField
                    label="توضیحات"
                    value={form.note}
                    onChange={(value) => setForm((prev) => ({ ...prev, note: value }))}
                    error={fieldErrors.note}
                  />
                </div>
                <CheckboxField
                  label="نرخ فعال است"
                  checked={form.active}
                  onChange={(checked) => setForm((prev) => ({ ...prev, active: checked }))}
                />
                <div className="row mt-1">
                  <button type="submit" className="btn btn--primary" disabled={saving}>
                    {saving ? 'در حال ذخیره…' : editing ? 'ذخیره تغییرات' : 'ثبت نرخ'}
                  </button>
                  <button type="button" className="btn" onClick={() => setOpen(false)}>
                    انصراف
                  </button>
                </div>
              </form>
            </>
          ) : (
            <p className="tiny muted mb-0">
              چرم و گالینگور در فاز اول محاسبه نمی‌شوند. گلاسه با گرماژ و نرخ‌های کاغذ/سلفون در تنظیمات محاسبه می‌شود؛ برای فانتزی، چاپی و
              سفارشی نرخ شیت همین فهرست استفاده خواهد شد.
            </p>
          )}
        </div>
      ) : (
        <Alert kind="info">ثبت و تغییر نرخ‌ها فقط توسط مدیر انجام می‌شود.</Alert>
      )}

      <div className="card card--flush">
        {loading ? (
          <Loading />
        ) : error ? (
          <ErrorState message={error} onRetry={reload} />
        ) : !data || data.length === 0 ? (
          <EmptyState
            icon="🧻"
            title="هیچ نرخ روکشی ثبت نشده است"
            text="برای محاسبه استعلام، حداقل یک نرخ روکش فعال لازم است."
          />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>عنوان</th>
                  <th>نوع</th>
                  <th>شیت</th>
                  <th>قیمت ثبت‌شده شیت</th>
                  <th>مؤثر از</th>
                  <th>وضعیت</th>
                  {isAdmin ? <th /> : null}
                </tr>
              </thead>
              <tbody>
                {data.map((rate) => (
                  <tr key={rate.id}>
                    <td>{rate.title}</td>
                    <td>{COVER_KIND_LABELS[rate.kind] ?? rate.kind}</td>
                    <td className="num">
                      {formatNumber(rate.sheetWidthMm)}×{formatNumber(rate.sheetLengthMm)}
                    </td>
                    <td className="num">
                      {rate.kind === 'glossy' ? 'محاسبه از تنظیمات' : formatToman(rate.pricePerSheetToman)}
                    </td>
                    <td className="tiny">{formatJalaliDate(rate.effectiveFrom)}</td>
                    <td>
                      <span className={`badge badge--${rate.active ? 'active' : 'inactive'}`}>
                        {rate.active ? 'فعال' : 'غیرفعال'}
                      </span>
                    </td>
                    {isAdmin ? (
                      <td className="actions">
                        <button type="button" className="btn btn--sm" onClick={() => startEdit(rate)}>
                          ویرایش
                        </button>{' '}
                        {rate.kind !== 'glossy' ? (
                          <button type="button" className="btn btn--sm" onClick={() => void newVersion(rate)}>
                            نسخه جدید
                          </button>
                        ) : null}{' '}
                        <button type="button" className="btn btn--sm" onClick={() => void toggleActive(rate)}>
                          {rate.active ? 'غیرفعال' : 'فعال'}
                        </button>{' '}
                        <button type="button" className="btn btn--sm btn--danger" onClick={() => void remove(rate)}>
                          حذف
                        </button>
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}

/* ------------------------- سایزهای شیت روکش ------------------------- */

interface CoverSheetSizeForm {
  widthMm: number | '';
  heightMm: number | '';
  pricePerSheetToman: number | '';
  active: boolean;
}

const emptyCoverSheetSizeForm: CoverSheetSizeForm = {
  widthMm: '',
  heightMm: '',
  pricePerSheetToman: '',
  active: true,
};

function CoverSheetSizesSection({ isAdmin, includeInactive }: { isAdmin: boolean; includeInactive: boolean }) {
  const path = `/rates/cover-sizes${includeInactive ? '?includeInactive=1' : ''}`;
  const { data, loading, error, reload } = useApi<CoverSheetSize[]>(path);
  const [form, setForm] = useState<CoverSheetSizeForm>(emptyCoverSheetSizeForm);
  const [editing, setEditing] = useState<CoverSheetSize | null>(null);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const toast = useToast();

  const startCreate = () => {
    setEditing(null);
    setForm(emptyCoverSheetSizeForm);
    setFieldErrors({});
    setFormError(null);
    setOpen(true);
  };

  const startEdit = (size: CoverSheetSize) => {
    setEditing(size);
    setForm({
      widthMm: size.widthMm,
      heightMm: size.heightMm,
      pricePerSheetToman: size.pricePerSheetToman ?? '',
      active: size.active,
    });
    setFieldErrors({});
    setFormError(null);
    setOpen(true);
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const errs: Record<string, string> = {};
    if (form.widthMm === '' || form.widthMm <= 0) errs.widthMm = 'عرض شیت را وارد کنید.';
    if (form.heightMm === '' || form.heightMm <= 0) errs.heightMm = 'طول شیت را وارد کنید.';
    setFieldErrors(errs);
    if (Object.keys(errs).length > 0) return;
    setSaving(true);
    setFormError(null);
    const body = {
      widthMm: form.widthMm,
      heightMm: form.heightMm,
      pricePerSheetToman: form.pricePerSheetToman === '' ? null : form.pricePerSheetToman,
      active: form.active,
    };
    try {
      if (editing) {
        await api.put(`/rates/cover-sizes/${editing.id}`, body);
        toast.success('سایز شیت به‌روز شد.');
      } else {
        await api.post('/rates/cover-sizes', body);
        toast.success('سایز شیت ثبت شد.');
      }
      setOpen(false);
      reload();
    } catch (err) {
      if (err instanceof ApiError) {
        setFormError(err.message);
        setFieldErrors(err.fieldErrors);
      } else {
        setFormError('ثبت سایز شیت ناموفق بود.');
      }
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (size: CoverSheetSize) => {
    try {
      await api.put(`/rates/cover-sizes/${size.id}`, {
        widthMm: size.widthMm,
        heightMm: size.heightMm,
        pricePerSheetToman: size.pricePerSheetToman,
        active: !size.active,
      });
      toast.success(size.active ? 'سایز غیرفعال شد.' : 'سایز فعال شد.');
      reload();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'تغییر وضعیت سایز ناموفق بود.');
    }
  };

  const remove = async (size: CoverSheetSize) => {
    if (!window.confirm(`حذف سایز شیت «${coverSheetSizeLabel(size.widthMm, size.heightMm)}»؟ استعلام‌های قبلی تغییری نمی‌کنند.`)) return;
    try {
      await api.delete(`/rates/cover-sizes/${size.id}`);
      toast.success('سایز شیت حذف شد.');
      reload();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'حذف سایز شیت ناموفق بود.');
    }
  };

  return (
    <>
      {isAdmin ? (
        <div className="card">
          <div className="card__header">
            <h2 className="card__title">{editing ? 'ویرایش سایز شیت روکش' : 'سایزهای شیت روکش'}</h2>
            {!open ? (
              <button type="button" className="btn btn--primary btn--sm" onClick={startCreate}>
                ＋ سایز جدید
              </button>
            ) : (
              <button type="button" className="btn btn--sm btn--ghost" onClick={() => setOpen(false)}>
                بستن
              </button>
            )}
          </div>
          <p className="tiny muted">
            این سایزها در فرم استعلام برای انتخاب «سایز شیت روکش همین سفارش» استفاده می‌شوند؛ پیش‌فرض خودکار وجود ندارد.
            قیمت هر شیت اختیاری است: اگر برای یک سایز قیمت بنویسید، همان سایز با همان قیمت حساب می‌شود؛ اگر خالی باشد، قیمت نرخ روکش ملاک است.
          </p>
          {open ? (
            <>
              {formError ? <Alert kind="error">{formError}</Alert> : null}
              <form onSubmit={submit} noValidate>
                <div className="grid grid--3">
                  <NumberField
                    label="عرض شیت"
                    value={form.widthMm}
                    onChange={(value) => setForm((prev) => ({ ...prev, widthMm: value }))}
                    suffix="mm"
                    integer
                    required
                    error={fieldErrors.widthMm}
                    hint="سایز رایج: ۳۰×۴۵، ۳۵×۵۰، ۴۵×۶۰، ۵۰×۷۰، ۳۵×۷۰، ۳۰×۶۰ سانتی‌متر"
                  />
                  <NumberField
                    label="طول شیت"
                    value={form.heightMm}
                    onChange={(value) => setForm((prev) => ({ ...prev, heightMm: value }))}
                    suffix="mm"
                    integer
                    required
                    error={fieldErrors.heightMm}
                  />
                  <NumberField
                    label="قیمت هر شیت (اختیاری)"
                    value={form.pricePerSheetToman}
                    onChange={(value) => setForm((prev) => ({ ...prev, pricePerSheetToman: value }))}
                    suffix="تومان"
                    integer
                    error={fieldErrors.pricePerSheetToman}
                    hint="خالی یعنی قیمت نرخ روکش استفاده شود."
                  />
                </div>
                <CheckboxField
                  label="سایز فعال است"
                  checked={form.active}
                  onChange={(checked) => setForm((prev) => ({ ...prev, active: checked }))}
                />
                <div className="row mt-1">
                  <button type="submit" className="btn btn--primary" disabled={saving}>
                    {saving ? 'در حال ذخیره…' : editing ? 'ذخیره تغییرات' : 'ثبت سایز'}
                  </button>
                  <button type="button" className="btn" onClick={() => setOpen(false)}>
                    انصراف
                  </button>
                </div>
              </form>
            </>
          ) : null}
        </div>
      ) : (
        <Alert kind="info">ثبت و تغییر سایزهای شیت روکش فقط توسط مدیر انجام می‌شود.</Alert>
      )}

      <div className="card card--flush">
        {loading ? (
          <Loading />
        ) : error ? (
          <ErrorState message={error} onRetry={reload} />
        ) : !data || data.length === 0 ? (
          <EmptyState
            icon="📏"
            title="هیچ سایز شیت روکشی ثبت نشده است"
            text="برای انتخاب سایز شیت در استعلام، سایزهای رایج (مثل ۳۵×۵۰ سانتی‌متر) را همین‌جا ثبت کنید."
          />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>سایز شیت</th>
                  <th>ابعاد (mm)</th>
                  <th>قیمت هر شیت این سایز</th>
                  <th>وضعیت</th>
                  {isAdmin ? <th /> : null}
                </tr>
              </thead>
              <tbody>
                {data.map((size) => (
                  <tr key={size.id}>
                    <td className="num">{coverSheetSizeLabel(size.widthMm, size.heightMm)}</td>
                    <td className="num">
                      {formatNumber(size.widthMm)}×{formatNumber(size.heightMm)}
                    </td>
                    <td className="num">
                      {size.pricePerSheetToman === null ? 'قیمت نرخ روکش' : formatToman(size.pricePerSheetToman)}
                    </td>
                    <td>
                      <span className={`badge badge--${size.active ? 'active' : 'inactive'}`}>
                        {size.active ? 'فعال' : 'غیرفعال'}
                      </span>
                    </td>
                    {isAdmin ? (
                      <td className="actions">
                        <button type="button" className="btn btn--sm" onClick={() => startEdit(size)}>
                          ویرایش
                        </button>{' '}
                        <button type="button" className="btn btn--sm" onClick={() => void toggleActive(size)}>
                          {size.active ? 'غیرفعال' : 'فعال'}
                        </button>{' '}
                        <button type="button" className="btn btn--sm btn--danger" onClick={() => void remove(size)}>
                          حذف
                        </button>
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
