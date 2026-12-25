import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, ApiError } from '../lib/api';
import { useApi } from '../lib/useApi';
import { useToast } from '../lib/toast-hooks';
import { useAuth } from '../lib/auth-hooks';
import { hasPermission } from '../../shared/permissions';
import { tierForQuantity } from '../../shared/pricing';
import type { AppSettings, BoardRate, CoverRate, CoverSheetSize, Customer, Paginated } from '../../shared/types';
import type {
  QuoteMutationResponse,
  QuotePreviewResponse,
  QuoteWorkshopResponse,
} from '../../shared/api-types';
import {
  COVER_KIND_LABELS,
  coverSheetSizeLabel,
  formatNumber,
  formatToman,
} from '../lib/format';
import { emptyQuoteForm, formFromQuoteInput, toApiQuoteInput, type QuoteFormState } from '../lib/quote-defaults';
import {
  Alert,
  CheckboxField,
  ErrorState,
  Loading,
  NumberField,
  PageHeader,
  SelectField,
  TextField,
} from '../components/ui';
import { QuoteSummaryPanel } from '../components/QuoteSummaryPanel';

interface CustomerOption {
  value: string;
  label: string;
}

export default function QuoteFormPage() {
  const { id } = useParams<{ id: string }>();
  const isEdit = Boolean(id);
  const navigate = useNavigate();
  const toast = useToast();
  const { user, packages } = useAuth();

  const [form, setForm] = useState<QuoteFormState>(() => emptyQuoteForm(null));
  const [initialized, setInitialized] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [preview, setPreview] = useState<QuotePreviewResponse | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [finalizing, setFinalizing] = useState(false);

  const customersApi = useApi<Paginated<Customer>>('/customers?page=1&pageSize=100');
  const boardApi = useApi<BoardRate[]>('/rates/board');
  const coverApi = useApi<CoverRate[]>('/rates/cover');
  const coverSizesApi = useApi<CoverSheetSize[]>('/rates/cover-sizes');
  const settingsApi = useApi<AppSettings>('/settings');
  const selectedWasteTier = tierForQuantity(
    form.quantity === '' ? 1 : form.quantity,
    settingsApi.data?.coverWasteTiers ?? [],
  );
  const selectedWastePercent = selectedWasteTier?.percent ?? 0;
  const selectedBoardWasteTier = tierForQuantity(
    form.quantity === '' ? 1 : form.quantity,
    settingsApi.data?.boardWasteTiers ?? [],
  );
  const selectedBoardWastePercent = selectedBoardWasteTier?.percent ?? 0;
  // ویرایش پیش‌نویس به ورودی کامل نیاز دارد، پس از مسیر محافظت‌شده تحلیل کارگاه می‌خوانیم
  const canAnalyze = user ? hasPermission(user, 'view_workshop_analysis') : false;
  const quoteApi = useApi<QuoteWorkshopResponse>(
    isEdit && id && canAnalyze ? `/quotes/${id}/workshop-analysis` : null,
  );

  // مقدار پایه فرم از داده‌های بارگذاری‌شده مشتق می‌شود (بدون setState داخل effect)
  const baseForm = useMemo<QuoteFormState | null>(() => {
    if (isEdit) {
      if (!quoteApi.data || quoteApi.data.quote.status !== 'draft') return null;
      return formFromQuoteInput(quoteApi.data.quote.input);
    }
    if (!settingsApi.data) return null;
    return emptyQuoteForm(settingsApi.data);
  }, [isEdit, quoteApi.data, settingsApi.data]);

  useEffect(() => {
    if (initialized || !baseForm) return;
    const run = async () => {
      setForm(baseForm);
      setInitialized(true);
    };
    void run();
  }, [initialized, baseForm]);

  const notDraftMessage =
    isEdit && quoteApi.data && initialized && quoteApi.data.quote.status !== 'draft'
      ? 'فقط پیش‌نویس‌ها قابل ویرایش هستند. برای اصلاح سفارش نهایی از «کپی» استفاده کنید.'
      : null;

  const boardRates = useMemo(() => boardApi.data ?? [], [boardApi.data]);
  const selectedBaseBoardRate = boardRates.find((rate) => rate.id === form.boardRateId);
  const coverRates = useMemo(() => coverApi.data ?? [], [coverApi.data]);

  // انتخاب خودکار اولین نرخ فعال
  useEffect(() => {
    if (!initialized || isEdit) return;
    const firstBoard = boardRates[0]?.id;
    const firstCover = coverRates[0]?.id;
    if (!firstBoard && !firstCover) return;
    const run = async () => {
      setForm((prev) => {
        const next = { ...prev };
        let changed = false;
        if (!next.boardRateId && firstBoard) {
          next.boardRateId = firstBoard;
          changed = true;
        }
        if (!next.lidBoardRateId && firstBoard) {
          next.lidBoardRateId = firstBoard;
          changed = true;
        }
        if (!next.coverRateId && firstCover) {
          next.coverRateId = firstCover;
          changed = true;
        }
        return changed ? next : prev;
      });
    };
    void run();
  }, [initialized, isEdit, boardRates, coverRates]);

  const customerOptions = useMemo<CustomerOption[]>(
    () => (customersApi.data?.items ?? []).map((customer) => ({
      value: customer.id,
      label: customer.phone ? `${customer.name} — ${customer.phone}` : customer.name,
    })),
    [customersApi.data],
  );

  const boardOptions = useMemo(
    () =>
      boardRates.map((rate) => ({
        value: rate.id,
        label: `${rate.title} — ${formatNumber(rate.sheetWidthMm)}×${formatNumber(rate.sheetLengthMm)} mm — ${formatToman(
          rate.pricePerKgToman,
        )}/kg`,
      })),
    [boardRates],
  );

  const coverSheetSizes = useMemo(() => coverSizesApi.data ?? [], [coverSizesApi.data]);

  // سایز انتخاب‌شده از روی ابعاد ذخیره‌شده در همین استعلام مشتق می‌شود (بدون پیش‌فرض پنهان)
  const selectedCoverSizeId = useMemo(() => {
    const w = form.ovCoverSheetWidthMm;
    const h = form.ovCoverSheetLengthMm;
    if (w === '' && h === '') return '';
    const match = coverSheetSizes.find((s) => s.widthMm === w && s.heightMm === h);
    return match ? match.id : 'custom';
  }, [form.ovCoverSheetWidthMm, form.ovCoverSheetLengthMm, coverSheetSizes]);

  const coverSizeOptions = useMemo(
    () => [
      ...coverSheetSizes.map((s) => ({
        value: s.id,
        label: `${coverSheetSizeLabel(s.widthMm, s.heightMm)} (${formatNumber(s.widthMm)}×${formatNumber(s.heightMm)} mm)${
          s.pricePerSheetToman !== null ? ` — هر شیت ${formatToman(s.pricePerSheetToman)}` : ''
        }`,
      })),
      { value: 'custom', label: 'سایز دلخواه (وارد کردن میلی‌متر)' },
    ],
    [coverSheetSizes],
  );

  const onCoverSizeSelect = (value: string) => {
    if (value === '') {
      update('ovCoverSheetWidthMm', '');
      update('ovCoverSheetLengthMm', '');
      update('ovCoverPricePerSheetToman', '');
      return;
    }
    if (value === 'custom') return;
    const size = coverSheetSizes.find((s) => s.id === value);
    if (!size) return;
    update('ovCoverSheetWidthMm', size.widthMm);
    update('ovCoverSheetLengthMm', size.heightMm);
    update('ovCoverPricePerSheetToman', size.pricePerSheetToman ?? '');
  };

  const coverOptions = useMemo(
    () =>
      coverRates.map((rate) => ({
        value: rate.id,
        label: `${rate.title} (${COVER_KIND_LABELS[rate.kind] ?? rate.kind}) — ${formatNumber(
          rate.sheetWidthMm,
        )}×${formatNumber(rate.sheetLengthMm)} mm — ${
          rate.kind === 'glossy' ? 'کاغذ/سلفون قابل ویرایش در فرم' : `نرخ ${formatToman(rate.pricePerSheetToman)}/شیت`
        }`,
      })),
    [coverRates],
  );

  const update = useCallback(<K extends keyof QuoteFormState>(key: K, value: QuoteFormState[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  }, []);

  // پیش‌نمایش فقط برای دارنده مجوز تحلیل کارگاه معنا دارد (وگرنه Worker داده داخلی نمی‌فرستد)
  const previewReady = useMemo(() => {
    return Boolean(
      form.customerId &&
        form.boardRateId &&
        form.lidBoardRateId &&
        form.coverRateId &&
        form.widthMm !== '' &&
        form.lengthMm !== '' &&
        form.baseHeightMm !== '' &&
        form.lidHeightMm !== '' &&
        form.quantity !== '',
    );
  }, [form]);

  // پیش‌نمایش زنده محاسبه (با تأخیر کوتاه)
  const previewSeq = useRef(0);
  const effectivePreview = initialized && previewReady && canAnalyze ? preview : null;
  useEffect(() => {
    if (!initialized || !previewReady || !canAnalyze) {
      previewSeq.current += 1;
      return;
    }
    const seq = (previewSeq.current += 1);
    const timer = window.setTimeout(() => {
      setPreviewLoading(true);
      api
        .post<QuotePreviewResponse>('/quotes/preview', toApiQuoteInput(form))
        .then((data) => {
          if (previewSeq.current !== seq) return;
          setPreview(data);
          setPreviewError(null);
        })
        .catch((err: unknown) => {
          if (previewSeq.current !== seq) return;
          setPreview(null);
          setPreviewError(err instanceof ApiError ? err.message : 'محاسبه انجام نشد.');
        })
        .finally(() => {
          if (previewSeq.current === seq) setPreviewLoading(false);
        });
    }, 450);
    return () => window.clearTimeout(timer);
  }, [form, initialized, previewReady, canAnalyze]);

  const validateBeforeSave = (): boolean => {
    const errors: Record<string, string> = {};
    if (!form.customerId) errors.customerId = 'مشتری را انتخاب کنید.';
    if (!form.boardRateId) errors.boardRateId = 'نرخ مقوای کفی را انتخاب کنید.';
    if (!form.lidBoardRateId) errors.lidBoardRateId = 'نرخ مقوای در را انتخاب کنید.';
    if (!form.coverRateId) errors.coverRateId = 'نرخ روکش را انتخاب کنید.';
    if (form.ovCoverSheetWidthMm === '' || form.ovCoverSheetLengthMm === '') {
      errors['pricingOverrides.cover.sheetWidthMm'] = 'سایز شیت روکش را انتخاب کنید.';
    }
    if (form.widthMm === '' || form.widthMm <= 0) errors.widthMm = 'عرض داخلی باید مثبت باشد.';
    if (form.lengthMm === '' || form.lengthMm <= 0) errors.lengthMm = 'طول داخلی باید مثبت باشد.';
    if (form.baseHeightMm === '' || form.baseHeightMm <= 0) errors.baseHeightMm = 'ارتفاع کفی باید مثبت باشد.';
    if (form.lidHeightMm === '' || form.lidHeightMm <= 0) errors.lidHeightMm = 'ارتفاع درب باید مثبت باشد.';
    if (form.quantity === '' || !Number.isInteger(form.quantity) || form.quantity <= 0) {
      errors.quantity = 'تیراژ باید عدد صحیح مثبت باشد.';
    }
    if (form.uvEnabled) {
      if (form.uvAreaWidthCm === '' || form.uvAreaWidthCm <= 0) errors.uvAreaWidthCm = 'عرض سطح UV باید مثبت باشد.';
      if (form.uvAreaHeightCm === '' || form.uvAreaHeightCm <= 0) errors.uvAreaHeightCm = 'طول سطح UV باید مثبت باشد.';
      if (form.uvFilmCostToman === '') {
        errors.uvFilmCostToman = 'مبلغ واقعی فیلم UV را وارد کنید.';
      }
    }
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      setFormError('موارد مشخص‌شده را اصلاح کنید.');
      return false;
    }
    return true;
  };

  const saveDraft = async (): Promise<string | null> => {
    if (!validateBeforeSave()) return null;
    setSaving(true);
    setFormError(null);
    try {
      const body = toApiQuoteInput(form);
      if (isEdit && id) {
        await api.put<QuoteMutationResponse>(`/quotes/${id}`, body);
        toast.success('پیش‌نویس ذخیره شد.');
        return id;
      }
      const created = await api.post<QuoteMutationResponse>('/quotes', body);
      toast.success(`پیش‌نویس ${created.quote.number} ذخیره شد.`);
      navigate(`/quotes/${created.quote.id}`, { replace: true });
      return created.quote.id;
    } catch (err) {
      if (err instanceof ApiError) {
        setFormError(err.message);
        setFieldErrors(err.fieldErrors);
      } else {
        setFormError('ذخیره استعلام ناموفق بود.');
      }
      return null;
    } finally {
      setSaving(false);
    }
  };

  const saveAndFinalize = async () => {
    if (!validateBeforeSave()) return;
    if (!form.manualCostsConfirmed) {
      setFormError('برای نهایی‌سازی باید تأیید کنید که هزینه‌های دستی، خدمات و مبلغ فیلم UV بررسی شده است.');
      return;
    }
    if (preview && (!preview.totals.ok || preview.totals.errors.length > 0)) {
      setFormError('محاسبه معتبر نیست؛ خطاهای نمایش‌داده‌شده را برطرف کنید.');
      return;
    }
    setFinalizing(true);
    setFormError(null);
    try {
      const body = toApiQuoteInput(form);
      let quoteId = id ?? null;
      if (isEdit && id) {
        await api.put<QuoteMutationResponse>(`/quotes/${id}`, body);
      } else {
        const created = await api.post<QuoteMutationResponse>('/quotes', body);
        quoteId = created.quote.id;
      }
      if (!quoteId) throw new Error('شناسه استعلام نامشخص است.');
      await api.post<QuoteMutationResponse>(`/quotes/${quoteId}/finalize`);
      toast.success('استعلام نهایی شد.');
      navigate(`/quotes/${quoteId}`, { replace: true });
    } catch (err) {
      if (err instanceof ApiError) {
        setFormError(err.message);
        setFieldErrors(err.fieldErrors);
      } else {
        setFormError('نهایی‌سازی استعلام ناموفق بود.');
      }
    } finally {
      setFinalizing(false);
    }
  };

  if (isEdit && !canAnalyze) {
    return (
      <Alert kind="info" title="دسترسی کافی نیست">
        برای ویرایش پیش‌نویس، علاوه بر مجوز «ویرایش پیش‌نویس»، مجوز «مشاهده تحلیل کارگاه» لازم است؛ چون فرم ویرایش
        ورودی‌های کامل (نرخ‌ها، هزینه‌های دستی و یادداشت داخلی) را نمایش می‌دهد.
      </Alert>
    );
  }
  if (isEdit && quoteApi.loading && !initialized) return <Loading label="در حال دریافت استعلام…" />;
  if (isEdit && quoteApi.error) return <ErrorState message={quoteApi.error} onRetry={quoteApi.reload} />;
  if (!isEdit && (customersApi.loading || boardApi.loading || coverApi.loading || settingsApi.loading) && !initialized) {
    return <Loading label="در حال دریافت اطلاعات پایه…" />;
  }

  const noActiveBoard = boardRates.length === 0;
  const noActiveCover = coverRates.length === 0;

  return (
    <>
      <PageHeader
        title={isEdit ? 'ویرایش پیش‌نویس استعلام' : 'استعلام جدید — جعبه دوتکه'}
        subtitle="محاسبه ابعاد، شیت‌بندی و قیمت جعبه دوتکه معمولی"
        actions={
          <Link to={isEdit && id ? `/quotes/${id}` : '/quotes'} className="btn btn--sm">
            بازگشت
          </Link>
        }
      />

      {noActiveBoard || noActiveCover ? (
        <Alert kind="warning" title="نرخ فعال لازم است">
          {noActiveBoard ? (
            <div>
              هیچ نرخ مقوای فعالی ثبت نشده است. <Link to="/rates">ثبت نرخ مقوا</Link>
            </div>
          ) : null}
          {noActiveCover ? (
            <div>
              هیچ نرخ روکش فعالی ثبت نشده است. <Link to="/rates">ثبت نرخ روکش</Link>
            </div>
          ) : null}
        </Alert>
      ) : null}

      {notDraftMessage ? (
        <Alert kind="error">
          {notDraftMessage} <Link to={`/quotes/${id ?? ''}`}>بازگشت به استعلام</Link>
        </Alert>
      ) : null}
      {formError ? <Alert kind="error">{formError}</Alert> : null}

      <div className="split split--form-aside">
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void saveDraft();
          }}
          noValidate
        >
          <div className="card">
            <h2 className="card__title">مشتری و ورودی‌ها</h2>
            <SelectField
              label="مشتری"
              value={form.customerId}
              onChange={(value) => update('customerId', value)}
              options={customerOptions}
              placeholder={customersApi.loading ? 'در حال دریافت…' : 'انتخاب مشتری'}
              required
              error={fieldErrors.customerId}
            />
            {packages.customer ? (
              <div className="row" style={{ marginTop: '-0.5rem', marginBottom: '0.8rem' }}>
                <Link to="/customers" className="btn btn--sm btn--ghost" target="_blank" rel="noreferrer">
                  مشتری جدید ثبت کنید
                </Link>
              </div>
            ) : null}

            <div className="grid grid--4">
              <NumberField
                label="عرض داخلی (W)"
                value={form.widthMm}
                onChange={(value) => update('widthMm', value)}
                suffix="mm"
                required
                error={fieldErrors.widthMm}
              />
              <NumberField
                label="طول داخلی (L)"
                value={form.lengthMm}
                onChange={(value) => update('lengthMm', value)}
                suffix="mm"
                required
                error={fieldErrors.lengthMm}
              />
              <NumberField
                label="ارتفاع کفی"
                value={form.baseHeightMm}
                onChange={(value) => update('baseHeightMm', value)}
                suffix="mm"
                required
                error={fieldErrors.baseHeightMm}
              />
              <NumberField
                label="ارتفاع درب"
                value={form.lidHeightMm}
                onChange={(value) => update('lidHeightMm', value)}
                suffix="mm"
                required
                error={fieldErrors.lidHeightMm}
              />
            </div>
            <div className="grid grid--2">
              <NumberField
                label="تیراژ"
                value={form.quantity}
                onChange={(value) => update('quantity', value)}
                suffix="عدد"
                integer
                required
                error={fieldErrors.quantity}
              />
              <div className="field">
                <span className="field__label">پرت مقوا / روکش</span>
                <strong className="mono">{formatNumber(selectedBoardWastePercent)}٪ / {formatNumber(selectedWastePercent)}٪</strong>
                <span className="field__hint">پلکان‌های مستقل مدیر؛ به‌ترتیب مقوا و روکش</span>
              </div>
            </div>
          </div>

          <div className="card">
            <h2 className="card__title">مواد</h2>
            <SelectField
              label="نرخ مقوای کفی"
              value={form.boardRateId}
              onChange={(value) => update('boardRateId', value)}
              options={boardOptions}
              placeholder={boardApi.loading ? 'در حال دریافت…' : 'انتخاب نرخ مقوا'}
              required
              error={fieldErrors.boardRateId}
            />
            <SelectField
              label="نرخ مقوای در"
              value={form.lidBoardRateId}
              onChange={(value) => update('lidBoardRateId', value)}
              options={boardOptions}
              placeholder={boardApi.loading ? 'در حال دریافت…' : 'انتخاب نرخ مقوای در'}
              required
              error={fieldErrors.lidBoardRateId}
            />
            <SelectField
              label="نرخ روکش کاغذی"
              value={form.coverRateId}
              onChange={(value) => update('coverRateId', value)}
              options={coverOptions}
              placeholder={coverApi.loading ? 'در حال دریافت…' : 'انتخاب نرخ روکش'}
              required
              error={fieldErrors.coverRateId}
            />
            <NumberField
              label="تعداد شیت اضافه روکش"
              value={form.extraCoverSheets}
              onChange={(value) => update('extraCoverSheets', value)}
              suffix="شیت"
              integer
              hint="برای دورریز/آزمون؛ پیش‌فرض صفر"
              error={fieldErrors.extraCoverSheets}
            />
            <Alert kind="info">
              مقوا و روکش از بخش «نرخ‌ها» ثبت می‌شوند؛ ابعاد شیت و قیمت آن‌ها در همین فرم هم برای همین استعلام قابل تغییر است (بخش
              «قیمت‌ها و مقادیر این استعلام»). برای روکش گلاسه، کاغذ و سلفون از ابعاد شیت نرخ انتخابی محاسبه می‌شوند.
            </Alert>
          </div>


          <div className="card">
            <h2 className="card__title">قیمت‌ها و مقادیر این استعلام (قابل ویرایش)</h2>
            <p className="tiny muted">
              این مقادیر فقط برای همین استعلام‌اند و در snapshot نهایی تثبیت می‌شوند. خالی گذاشتن هر فیلد یعنی استفاده از
              پیش‌فرض تنظیمات یا نرخ ثبت‌شده در بخش «نرخ‌ها».
            </p>
            <fieldset>
              <legend>ثابت‌های فرمول و پرت</legend>
              <div className="grid grid--3">
                <NumberField
                  label="حاشیه برش مقوا (BOARD_TRIM)"
                  value={form.ovBoardTrimMm}
                  onChange={(value) => update('ovBoardTrimMm', value)}
                  suffix="mm"
                  error={fieldErrors['pricingOverrides.boardTrimMm']}
                  hint="پیش‌فرض ثابت کارفرما: ۱۵"
                />
                <NumberField
                  label="لقی درب (LID_CLEARANCE)"
                  value={form.ovLidClearanceMm}
                  onChange={(value) => update('ovLidClearanceMm', value)}
                  suffix="mm"
                  error={fieldErrors['pricingOverrides.lidClearanceMm']}
                  hint="پیش‌فرض ثابت کارفرما: ۵"
                />
                <NumberField
                  label="تا خوردگی روکش (COVER_TURN_IN)"
                  value={form.ovCoverTurnInMm}
                  onChange={(value) => update('ovCoverTurnInMm', value)}
                  suffix="mm"
                  error={fieldErrors['pricingOverrides.coverTurnInMm']}
                  hint="پیش‌فرض ثابت کارفرما: ۳۱"
                />
              </div>
              <div className="grid grid--2">
                <NumberField
                  label="درصد پرت مقوا"
                  value={form.ovBoardWastePercent}
                  onChange={(value) => update('ovBoardWastePercent', value)}
                  suffix="٪"
                  error={fieldErrors['pricingOverrides.boardWastePercent']}
                  hint={`خالی یعنی پلکان تنظیمات (فعلاً ${formatNumber(selectedBoardWastePercent)}٪)`}
                />
                <NumberField
                  label="درصد پرت روکش"
                  value={form.ovCoverWastePercent}
                  onChange={(value) => update('ovCoverWastePercent', value)}
                  suffix="٪"
                  error={fieldErrors['pricingOverrides.coverWastePercent']}
                  hint={`خالی یعنی پلکان تنظیمات (فعلاً ${formatNumber(selectedWastePercent)}٪)`}
                />
              </div>
            </fieldset>

            <fieldset>
              <legend>ورق مقوا و شیت روکش انتخابی (سایز و قیمت همین استعلام)</legend>
              <p className="tiny muted">خالی یعنی همان مشخصات نرخ انتخاب‌شده از بخش «نرخ‌ها».</p>
              <div className="grid grid--3">
                <NumberField label="عرض ورق کفی" value={form.ovBaseBoardSheetWidthMm} onChange={(value) => update('ovBaseBoardSheetWidthMm', value)} suffix="mm" integer error={fieldErrors['pricingOverrides.baseBoard.sheetWidthMm']} />
                <NumberField label="طول ورق کفی" value={form.ovBaseBoardSheetLengthMm} onChange={(value) => update('ovBaseBoardSheetLengthMm', value)} suffix="mm" integer error={fieldErrors['pricingOverrides.baseBoard.sheetLengthMm']} />
                <NumberField label="وزن ورق کفی" value={form.ovBaseBoardSheetWeightKg} onChange={(value) => update('ovBaseBoardSheetWeightKg', value)} suffix="kg" error={fieldErrors['pricingOverrides.baseBoard.sheetWeightKg']} />
                <NumberField label="قیمت هر کیلو کفی" value={form.ovBaseBoardPricePerKgToman} onChange={(value) => update('ovBaseBoardPricePerKgToman', value)} suffix="تومان" integer error={fieldErrors['pricingOverrides.baseBoard.pricePerKgToman']} />
                <NumberField label="ضخامت مقوای کفی" value={form.ovBaseBoardThicknessMm} onChange={(value) => update('ovBaseBoardThicknessMm', value)} suffix="mm" error={fieldErrors['pricingOverrides.baseBoard.thicknessMm']} />
              </div>
              <div className="grid grid--3">
                <NumberField label="عرض ورق در" value={form.ovLidBoardSheetWidthMm} onChange={(value) => update('ovLidBoardSheetWidthMm', value)} suffix="mm" integer error={fieldErrors['pricingOverrides.lidBoard.sheetWidthMm']} />
                <NumberField label="طول ورق در" value={form.ovLidBoardSheetLengthMm} onChange={(value) => update('ovLidBoardSheetLengthMm', value)} suffix="mm" integer error={fieldErrors['pricingOverrides.lidBoard.sheetLengthMm']} />
                <NumberField label="وزن ورق در" value={form.ovLidBoardSheetWeightKg} onChange={(value) => update('ovLidBoardSheetWeightKg', value)} suffix="kg" error={fieldErrors['pricingOverrides.lidBoard.sheetWeightKg']} />
                <NumberField label="قیمت هر کیلو در" value={form.ovLidBoardPricePerKgToman} onChange={(value) => update('ovLidBoardPricePerKgToman', value)} suffix="تومان" integer error={fieldErrors['pricingOverrides.lidBoard.pricePerKgToman']} />
                <NumberField label="ضخامت مقوای در" value={form.ovLidBoardThicknessMm} onChange={(value) => update('ovLidBoardThicknessMm', value)} suffix="mm" error={fieldErrors['pricingOverrides.lidBoard.thicknessMm']} />
              </div>
              <div className="grid grid--3">
                <SelectField
                  label="سایز شیت روکش"
                  value={selectedCoverSizeId}
                  onChange={onCoverSizeSelect}
                  options={coverSizeOptions}
                  placeholder={coverSizesApi.loading ? 'در حال دریافت…' : 'انتخاب سایز شیت روکش'}
                  required
                  error={fieldErrors['pricingOverrides.cover.sheetWidthMm']}
                  hint="سایز شیت همین سفارش را انتخاب کنید؛ پیش‌فرض خودکار وجود ندارد. سایزها در بخش «نرخ‌ها» ثبت می‌شوند."
                />
                {selectedCoverSizeId === 'custom' ? (
                  <>
                    <NumberField label="عرض شیت روکش" value={form.ovCoverSheetWidthMm} onChange={(value) => update('ovCoverSheetWidthMm', value)} suffix="mm" integer error={fieldErrors['pricingOverrides.cover.sheetWidthMm']} />
                    <NumberField label="طول شیت روکش" value={form.ovCoverSheetLengthMm} onChange={(value) => update('ovCoverSheetLengthMm', value)} suffix="mm" integer error={fieldErrors['pricingOverrides.cover.sheetLengthMm']} />
                  </>
                ) : null}
                <NumberField label="قیمت هر شیت روکش" value={form.ovCoverPricePerSheetToman} onChange={(value) => update('ovCoverPricePerSheetToman', value)} suffix="تومان" integer error={fieldErrors['pricingOverrides.cover.pricePerSheetToman']} hint="برای روکش غیرگلاسه؛ اگر سایز انتخابی قیمت مخصوص خودش را داشت خودکار پر می‌شود. خالی یعنی قیمت نرخ روکش." />
              </div>
            </fieldset>

            <fieldset>
              <legend>روکش گلاسه (کاغذ و سلفون)</legend>
              <div className="grid grid--3">
                <NumberField label="گرماژ کاغذ روکش" value={form.ovCoverPaperGsm} onChange={(value) => update('ovCoverPaperGsm', value)} suffix="g/m²" error={fieldErrors['pricingOverrides.coverPaperGsm']} />
                <NumberField label="نرخ هر گرم کاغذ" value={form.ovCoverPaperPricePerGramToman} onChange={(value) => update('ovCoverPaperPricePerGramToman', value)} suffix="تومان" error={fieldErrors['pricingOverrides.coverPaperPricePerGramToman']} />
                <NumberField label="نرخ سلفون هر سانتی‌متر مربع" value={form.ovCellophanePricePerCm2Toman} onChange={(value) => update('ovCellophanePricePerCm2Toman', value)} suffix="تومان" error={fieldErrors['pricingOverrides.cellophanePricePerCm2Toman']} />
              </div>
            </fieldset>

            <fieldset>
              <legend>چاپ چهاررنگ و UV</legend>
              <div className="grid grid--3">
                <NumberField label="قیمت هر زینک" value={form.ovFourColorZincPricePerPlateToman} onChange={(value) => update('ovFourColorZincPricePerPlateToman', value)} suffix="تومان" integer error={fieldErrors['pricingOverrides.fourColorZincPricePerPlateToman']} hint="× چهار زینک؛ بسته به سایز شیت" />
                <NumberField label="نرخ چاپ هر جعبه" value={form.ovFourColorPrintRatePerBoxToman} onChange={(value) => update('ovFourColorPrintRatePerBoxToman', value)} suffix="تومان" integer error={fieldErrors['pricingOverrides.fourColorPrintRatePerBoxToman']} hint="خالی یعنی پلکان تنظیمات" />
                <NumberField label="نرخ UV هر جعبه" value={form.ovUvPricePerBoxToman} onChange={(value) => update('ovUvPricePerBoxToman', value)} suffix="تومان" integer error={fieldErrors['pricingOverrides.uvPricePerBoxToman']} />
                <NumberField label="هزینه شابلون UV" value={form.ovUvStencilCostToman} onChange={(value) => update('ovUvStencilCostToman', value)} suffix="تومان" integer error={fieldErrors['pricingOverrides.uvStencilCostToman']} />
                <NumberField label="هزینه ساخت قالب" value={form.ovMoldCostToman} onChange={(value) => update('ovMoldCostToman', value)} suffix="تومان" integer error={fieldErrors['pricingOverrides.moldCostToman']} hint={selectedBaseBoardRate && selectedBaseBoardRate.moldCostToman > 0 ? `خالی یعنی از نرخ مقوای کفی: ${formatNumber(selectedBaseBoardRate.moldCostToman)} تومان` : 'خالی یعنی مبلغ قالب نرخ مقوای کفی (ثبت در نرخ‌ها)؛ اگر نباشد صفر است'} />
              </div>
            </fieldset>
          </div>

          <div className="card">
            <h2 className="card__title">چاپ چهاررنگ و UV</h2>
            <CheckboxField
              label="چاپ چهاررنگ انجام شود"
              checked={form.fourColorPrintEnabled}
              onChange={(checked) => update('fourColorPrintEnabled', checked)}
              hint="هزینه چاپ و زینک از بخش «قیمت‌های این استعلام» می‌آید؛ اگر خالی باشد از پلکان و تنظیمات مدیر استفاده می‌شود."
            />
            <CheckboxField
              label="UV موضعی انجام شود"
              checked={form.uvEnabled}
              onChange={(checked) => update('uvEnabled', checked)}
              hint={`نرخ هر جعبه و حداقل تیراژ از تنظیمات مدیر می‌آید؛ حداقل فعلی ${formatNumber(
                settingsApi.data?.uvMinimumQuantity ?? 1000,
              )} عدد است.`}
            />
            {form.uvEnabled ? (
              <>
                <div className="grid grid--3">
                  <NumberField
                    label="عرض سطح UV"
                    value={form.uvAreaWidthCm}
                    onChange={(value) => update('uvAreaWidthCm', value)}
                    suffix="cm"
                    required
                    error={fieldErrors.uvAreaWidthCm}
                  />
                  <NumberField
                    label="طول سطح UV"
                    value={form.uvAreaHeightCm}
                    onChange={(value) => update('uvAreaHeightCm', value)}
                    suffix="cm"
                    required
                    error={fieldErrors.uvAreaHeightCm}
                  />
                  <NumberField
                    label="مبلغ واقعی فیلم UV"
                    value={form.uvFilmCostToman}
                    onChange={(value) => update('uvFilmCostToman', value)}
                    suffix="تومان"
                    integer
                    required
                    error={fieldErrors.uvFilmCostToman}
                    hint="برای هر سفارش جداگانه وارد شود."
                  />
                </div>
                <Alert kind="info">
                  هزینه شابلون یک‌بار برای سفارش و نرخ UV برای هر جعبه محاسبه می‌شود. اندازه سطح UV ثبت می‌شود و قیمت فیلم از روی آن حدس
                  زده نمی‌شود؛ مبلغ واقعی را دستی وارد کنید.
                </Alert>
              </>
            ) : null}
          </div>

          <fieldset>
            <legend>هزینه‌های دستی (تومان)</legend>
            <div className="grid grid--2">
              <NumberField
                label="خدمات و اجرت دستی"
                value={form.servicesCostToman}
                onChange={(value) => update('servicesCostToman', value)}
                suffix="تومان"
                integer
                error={fieldErrors.servicesCostToman}
              />
              <NumberField
                label="چاپ/سلفون دستی اضافی"
                value={form.printCostToman}
                onChange={(value) => update('printCostToman', value)}
                suffix="تومان"
                integer
                error={fieldErrors.printCostToman}
              />
              <NumberField
                label="متعلقات دستی"
                value={form.accessoriesCostToman}
                onChange={(value) => update('accessoriesCostToman', value)}
                suffix="تومان"
                integer
                error={fieldErrors.accessoriesCostToman}
              />
              <NumberField
                label="سایر هزینه‌ها"
                value={form.otherCostToman}
                onChange={(value) => update('otherCostToman', value)}
                suffix="تومان"
                integer
                error={fieldErrors.otherCostToman}
              />
            </div>
            <p className="tiny muted">
              مبلغ بالا فقط هزینه‌های چاپ یا سلفون اضافیِ خارج از نرخ‌های خودکار است. خدمات، متعلقات و سایر هزینه‌های هر سفارش هم در همین
              بخش وارد می‌شوند و در قیمت واحد سرشکن خواهند شد.
            </p>
          </fieldset>

          <fieldset>
            <legend>سود، تخفیف و مالیات</legend>
            <div className="grid grid--3">
              <NumberField
                label="درصد سود"
                value={form.profitPercent}
                onChange={(value) => update('profitPercent', value)}
                suffix="٪"
                error={fieldErrors.profitPercent}
                hint={`پیش‌فرض تنظیمات: ${formatNumber(settingsApi.data?.defaultProfitPercent ?? 0)}٪`}
              />
              <NumberField
                label="تخفیف (مبلغ)"
                value={form.discountToman}
                onChange={(value) => update('discountToman', value)}
                suffix="تومان"
                integer
                error={fieldErrors.discountToman}
              />
              <NumberField
                label="درصد مالیات"
                value={form.taxPercent}
                onChange={(value) => update('taxPercent', value)}
                suffix="٪"
                error={fieldErrors.taxPercent}
                disabled={!form.taxEnabled}
              />
            </div>
            <CheckboxField
              label="اعمال مالیات"
              checked={form.taxEnabled}
              onChange={(checked) => update('taxEnabled', checked)}
              hint={`پیش‌فرض تنظیمات: ${formatNumber(settingsApi.data?.defaultTaxPercent ?? 0)}٪`}
            />
            <p className="tiny muted mt-1">
              ترتیب محاسبه: جمع پایه ← افزودن سود ← کسر تخفیف ← افزودن مالیات ← مبلغ نهایی
            </p>
          </fieldset>

          <div className="card">
            <h2 className="card__title">توضیحات</h2>
            <TextField
              label="توضیحات داخلی"
              value={form.internalNote}
              onChange={(value) => update('internalNote', value)}
              error={fieldErrors.internalNote}
              hint="در برگه تحلیل کارگاه نمایش داده می‌شود، نه در پیش‌فاکتور مشتری."
            />
            <TextField
              label="توضیحات قابل نمایش به مشتری"
              value={form.customerNote}
              onChange={(value) => update('customerNote', value)}
              error={fieldErrors.customerNote}
            />
          </div>

          <div className="card">
            <CheckboxField
              label="هزینه‌های دستی، خدمات و مبلغ فیلم UV بررسی شد."
              checked={form.manualCostsConfirmed}
              onChange={(checked) => update('manualCostsConfirmed', checked)}
              hint="بدون این تأیید، استعلام فقط به‌صورت پیش‌نویس ذخیره می‌شود و قابل نهایی‌سازی نیست."
            />
            <div className="row mt-2">
              <button type="button" className="btn btn--primary" onClick={() => void saveDraft()} disabled={saving}>
                {saving ? 'در حال ذخیره…' : isEdit ? 'ذخیره پیش‌نویس' : 'ذخیره پیش‌نویس'}
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => void saveAndFinalize()}
                disabled={finalizing || saving || !form.manualCostsConfirmed || !previewReady}
              >
                {finalizing ? 'در حال نهایی‌سازی…' : 'ذخیره و نهایی‌سازی'}
              </button>
              <span style={{ flex: 1 }} />
              <span className="tiny muted">
                ثبت‌کننده: {user?.fullName ?? '—'}
              </span>
            </div>
          </div>
        </form>

        <aside className="aside-sticky">
          <h2 className="card__title" style={{ marginBottom: '0.5rem' }}>
            خلاصه محاسبه
          </h2>
          <QuoteSummaryPanel
            preview={effectivePreview}
            loading={previewLoading && previewReady && canAnalyze}
            error={previewReady && canAnalyze ? previewError : null}
            canAnalyze={canAnalyze}
          />
        </aside>
      </div>
    </>
  );
}
