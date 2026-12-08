import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, ApiError } from '../lib/api';
import { useApi } from '../lib/useApi';
import { useToast } from '../lib/toast-hooks';
import type { QuoteDetailResponse } from '../../shared/api-types';
import { hasPermission } from '../../shared/permissions';
import { useAuth } from '../lib/auth-hooks';
import {
  COVER_KIND_LABELS,
  formatJalaliDate,
  formatJalaliDateTime,
  formatMm,
  formatNumber,
  formatPercent,
  formatToman,
} from '../lib/format';
import {
  Alert,
  CheckboxField,
  ErrorState,
  Loading,
  PageHeader,
  StatusBadge,
} from '../components/ui';
import { SheetLegend, SheetMap } from '../components/SheetMap';

export default function QuoteDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const toast = useToast();
  const { user } = useAuth();
  // صفحه داخلی استعلام فقط از endpoint تحلیل کارگاه داده می‌گیرد (نیازمند مجوز اختصاصی)
  const { data, loading, error, reload } = useApi<QuoteDetailResponse>(
    id ? `/quotes/${id}/workshop-analysis` : null,
  );
  const can = (permission: Parameters<typeof hasPermission>[1]) => (user ? hasPermission(user, permission) : false);
  const [pending, setPending] = useState<string | null>(null);
  const [confirmManual, setConfirmManual] = useState(false);

  if (loading) return <Loading label="در حال دریافت استعلام…" />;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (!data) return null;

  const { quote, customer, result, boardRate, coverRate, settings, constants } = data;
  const boardPlan = result.chosenBoardPlan;
  const isFinal = quote.status === 'final';
  const isDraft = quote.status === 'draft';

  const runAction = async (label: string, action: () => Promise<unknown>) => {
    setPending(label);
    try {
      await action();
      toast.success('عملیات انجام شد.');
      reload();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'عملیات ناموفق بود.');
    } finally {
      setPending(null);
    }
  };

  const finalize = async () => {
    if (!confirmManual) {
      toast.error('برای نهایی‌سازی باید تأیید هزینه‌های دستی را علامت بزنید.');
      return;
    }
    await runAction('finalize', async () => {
      await api.put(`/quotes/${quote.id}`, {
        ...quote.input,
        manualCostsConfirmed: true,
      });
      await api.post(`/quotes/${quote.id}/finalize`);
    });
  };

  const duplicate = async () => {
    setPending('duplicate');
    try {
      const created = await api.post<QuoteDetailResponse>(`/quotes/${quote.id}/duplicate`);
      toast.success(`پیش‌نویس جدید ${created.quote.number} ساخته شد.`);
      navigate(`/quotes/${created.quote.id}`);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'ساخت کپی ناموفق بود.');
    } finally {
      setPending(null);
    }
  };

  return (
    <>
      <PageHeader
        title={`استعلام ${quote.number}`}
        subtitle={`ثبت: ${formatJalaliDateTime(quote.createdAt)}${
          quote.finalizedAt ? ` — نهایی‌شده: ${formatJalaliDateTime(quote.finalizedAt)}` : ''
        }`}
        actions={
          <>
            <StatusBadge status={quote.status} />
            <Link to="/quotes" className="btn btn--sm">
              فهرست
            </Link>
            {isDraft && can('edit_drafts') ? (
              <Link to={`/quotes/${quote.id}/edit`} className="btn btn--sm">
                ویرایش پیش‌نویس
              </Link>
            ) : null}
            {isFinal && can('print_customer_quote') ? (
              <Link to={`/print/quote/${quote.id}`} className="btn btn--sm btn--primary" target="_blank" rel="noreferrer">
                چاپ پیش‌فاکتور
              </Link>
            ) : null}
            {isFinal && can('view_workshop_analysis') ? (
              <Link to={`/print/analysis/${quote.id}`} className="btn btn--sm" target="_blank" rel="noreferrer">
                برگه تحلیل کارگاه
              </Link>
            ) : null}
          </>
        }
      />

      {quote.revisionOfNumber ? (
        <Alert kind="info">
          این استعلام کپی از <strong className="mono">{quote.revisionOfNumber}</strong> است و با نرخ‌های روز ساخته شده.
        </Alert>
      ) : null}

      {isFinal ? (
        <Alert kind="success" title="این استعلام نهایی شده است">
          اعداد نرخ، فرمول و نتیجه در لحظه نهایی‌سازی ذخیره شده‌اند و تغییر نرخ‌ها یا تنظیمات، این استعلام را تغییر
          نمی‌دهد. برای اصلاح، از «کپی با نرخ‌های روز» استفاده کنید.
        </Alert>
      ) : null}

      {isDraft ? (
        <Alert kind="warning" title="پیش‌نویس">
          این استعلام نهایی نشده است. محاسبه با نرخ‌ها و تنظیمات فعلی انجام می‌شود و مبلغ نمایش‌داده‌شده قطعی نیست.
        </Alert>
      ) : null}

      {result.errors.length > 0 ? (
        <Alert kind="error" title="خطای محاسبه">
          <ul>
            {result.errors.map((message) => (
              <li key={message}>{message}</li>
            ))}
          </ul>
        </Alert>
      ) : null}

      <div className="split split--form-aside">
        <div>
          <div className="card">
            <h2 className="card__title">مشخصات مشتری</h2>
            <dl className="print-kv">
              <dt>نام</dt>
              <dd>{customer?.name ?? '—'}</dd>
              <dt>تلفن</dt>
              <dd className="mono">{customer?.phone ?? '—'}</dd>
              <dt>آدرس</dt>
              <dd>{customer?.address ?? '—'}</dd>
            </dl>
          </div>

          <div className="card">
            <h2 className="card__title">ورودی‌های سفارش</h2>
            <dl className="print-kv">
              <dt>مدل</dt>
              <dd>جعبه دوتکه معمولی</dd>
              <dt>عرض × طول داخلی</dt>
              <dd className="mono">
                {formatNumber(quote.input.widthMm)} × {formatNumber(quote.input.lengthMm)} mm
              </dd>
              <dt>ارتفاع کفی / درب</dt>
              <dd className="mono">
                {formatNumber(quote.input.baseHeightMm)} / {formatNumber(quote.input.lidHeightMm)} mm
              </dd>
              <dt>تیراژ</dt>
              <dd className="mono">{formatNumber(quote.input.quantity)} عدد</dd>
              <dt>مقوا</dt>
              <dd>
                {boardRate?.title ?? '—'} ({formatNumber(boardRate?.thicknessMm ?? 0, 1)} mm)
              </dd>
              <dt>روکش</dt>
              <dd>
                {coverRate?.title ?? '—'}{' '}
                {coverRate ? `(${COVER_KIND_LABELS[coverRate.kind] ?? coverRate.kind})` : ''}
              </dd>
              <dt>ضایعات مقوا</dt>
              <dd className="mono">{formatPercent(quote.input.wastePercent)}</dd>
              <dt>شیت اضافه روکش</dt>
              <dd className="mono">{formatNumber(quote.input.extraCoverSheets)}</dd>
            </dl>
          </div>

          <div className="card">
            <h2 className="card__title">ابعاد گسترده</h2>
            <dl className="print-kv">
              <dt>مقوای کفی</dt>
              <dd className="mono">
                {formatMm(result.dimensions.board.baseWidthMm)} × {formatMm(result.dimensions.board.baseLengthMm)}
              </dd>
              <dt>مقوای درب</dt>
              <dd className="mono">
                {formatMm(result.dimensions.board.lidWidthMm)} × {formatMm(result.dimensions.board.lidLengthMm)}
              </dd>
              <dt>روکش کفی</dt>
              <dd className="mono">
                {formatMm(result.dimensions.cover.baseWidthMm)} × {formatMm(result.dimensions.cover.baseLengthMm)}
              </dd>
              <dt>روکش درب</dt>
              <dd className="mono">
                {formatMm(result.dimensions.cover.lidWidthMm)} × {formatMm(result.dimensions.cover.lidLengthMm)}
              </dd>
            </dl>
          </div>

          {boardPlan ? (
            <div className="card">
              <h2 className="card__title">شیت‌بندی مقوا</h2>
              <div className="print-kv tiny">
                <dt>چیدمان</dt>
                <dd>{boardPlan.label}</dd>
                <dt>کفی / درب در هر ورق</dt>
                <dd className="mono">
                  {formatNumber(boardPlan.basePerSheet)} / {formatNumber(boardPlan.lidPerSheet)}
                </dd>
                <dt>ورق موردنیاز</dt>
                <dd className="mono">{formatNumber(result.quantities.boardSheets)}</dd>
                <dt>پرت</dt>
                <dd className="mono">{formatPercent(boardPlan.wastePercent)}</dd>
              </div>
              <div className="mt-1 grid grid--2">
                {boardPlan.layouts.map((layout, index) => (
                  <div key={index}>
                    <SheetMap
                      layout={layout}
                      title={boardPlan.layouts.length > 1 ? (index === 0 ? 'ورق کفی' : 'ورق درب') : 'ورق ترکیبی'}
                    />
                  </div>
                ))}
              </div>
              <SheetLegend showLid={boardPlan.layouts.length === 1} />
            </div>
          ) : null}

          {result.coverPlan.layouts.length > 0 ? (
            <div className="card">
              <h2 className="card__title">شیت‌بندی روکش</h2>
              <div className="print-kv tiny">
                <dt>نوع چیدمان</dt>
                <dd>{result.coverPlan.pattern === 'combined' ? 'ترکیبی روی یک شیت' : 'شیت‌های جداگانه کفی و درب'}</dd>
                <dt>بازده کفی / درب</dt>
                <dd className="mono">
                  {formatNumber(result.coverPlan.basePerSheet)} / {formatNumber(result.coverPlan.lidPerSheet)}
                </dd>
                <dt>شیت موردنیاز</dt>
                <dd className="mono">{formatNumber(result.quantities.coverSheets)}</dd>
                <dt>پرت</dt>
                <dd className="mono">{formatPercent(result.coverPlan.wastePercent)}</dd>
              </div>
              <div className="mt-1 grid grid--2">
                {result.coverPlan.layouts.map((layout, index) => (
                  <SheetMap
                    key={index}
                    layout={layout}
                    title={result.coverPlan.pattern === 'combined' ? 'شیت روکش ترکیبی' : index === 0 ? 'شیت روکش کفی' : 'شیت روکش درب'}
                  />
                ))}
              </div>
              <SheetLegend showLid={result.coverPlan.pattern === 'combined'} />
            </div>
          ) : null}

          {quote.internalNote || quote.customerNote ? (
            <div className="card">
              <h2 className="card__title">توضیحات</h2>
              {quote.customerNote ? (
                <p>
                  <strong>قابل نمایش به مشتری:</strong> {quote.customerNote}
                </p>
              ) : null}
              {quote.internalNote ? (
                <p className="mb-0">
                  <strong>داخلی:</strong> {quote.internalNote}
                </p>
              ) : null}
            </div>
          ) : null}

          {isDraft ? (
            <div className="card">
              <h2 className="card__title">نهایی‌سازی</h2>
              <CheckboxField
                label="هزینه‌های دستی و خدمات بررسی شد."
                checked={confirmManual}
                onChange={setConfirmManual}
                hint="بدون این تأیید، نهایی‌سازی انجام نمی‌شود."
              />
              <div className="row mt-2">
                {can('finalize_quotes') ? (
                  <button
                    type="button"
                    className="btn btn--primary"
                    onClick={() => void finalize()}
                    disabled={pending !== null || !confirmManual}
                  >
                    {pending === 'finalize' ? 'در حال نهایی‌سازی…' : 'نهایی‌سازی استعلام'}
                  </button>
                ) : null}
                {can('cancel_quotes') ? (
                  <button
                    type="button"
                    className="btn"
                    onClick={() => void runAction('cancel', () => api.post(`/quotes/${quote.id}/cancel`))}
                    disabled={pending !== null}
                  >
                    لغو استعلام
                  </button>
                ) : null}
              </div>
            </div>
          ) : (
            <div className="card">
              <div className="row">
                {can('create_quotes') ? (
                  <button type="button" className="btn btn--primary" onClick={() => void duplicate()} disabled={pending !== null}>
                    {pending === 'duplicate' ? 'در حال ساخت کپی…' : 'کپی با نرخ‌های روز'}
                  </button>
                ) : null}
                {quote.status === 'final' && can('cancel_quotes') ? (
                  <button
                    type="button"
                    className="btn"
                    onClick={() => void runAction('cancel', () => api.post(`/quotes/${quote.id}/cancel`))}
                    disabled={pending !== null}
                  >
                    لغو استعلام
                  </button>
                ) : null}
              </div>
            </div>
          )}
        </div>

        <aside className="aside-sticky">
          <div className="card">
            <h2 className="card__title">ریز هزینه‌ها (تومان)</h2>
            <div className="summary-line">
              <span>مقوا ({formatNumber(result.quantities.boardSheets)} ورق)</span>
              <span className="summary-line__value">{formatToman(result.pricing.boardCostToman)}</span>
            </div>
            <div className="summary-line">
              <span>روکش ({formatNumber(result.quantities.coverSheets)} شیت)</span>
              <span className="summary-line__value">{formatToman(result.pricing.coverCostToman)}</span>
            </div>
            <div className="summary-line">
              <span>خدمات و اجرت دستی</span>
              <span className="summary-line__value">{formatToman(result.pricing.servicesCostToman)}</span>
            </div>
            <div className="summary-line">
              <span>چاپ و سلفون</span>
              <span className="summary-line__value">{formatToman(result.pricing.printCostToman)}</span>
            </div>
            <div className="summary-line">
              <span>متعلقات</span>
              <span className="summary-line__value">{formatToman(result.pricing.accessoriesCostToman)}</span>
            </div>
            <div className="summary-line">
              <span>سایر</span>
              <span className="summary-line__value">{formatToman(result.pricing.otherCostToman)}</span>
            </div>
            <div className="summary-line" style={{ fontWeight: 700 }}>
              <span>جمع پایه</span>
              <span className="summary-line__value">{formatToman(result.pricing.baseCostToman)}</span>
            </div>
            <div className="summary-line">
              <span>سود ({formatPercent(quote.input.profitPercent)})</span>
              <span className="summary-line__value">{formatToman(result.pricing.profitToman)}</span>
            </div>
            <div className="summary-line">
              <span>تخفیف</span>
              <span className="summary-line__value">− {formatToman(result.pricing.discountToman)}</span>
            </div>
            <div className="summary-line">
              <span>مالیات</span>
              <span className="summary-line__value">{formatToman(result.pricing.taxToman)}</span>
            </div>
            <div className="summary-line summary-line--total">
              <span>مبلغ نهایی</span>
              <span className="summary-line__value">
                {formatToman(isFinal && quote.finalTotalToman !== null ? quote.finalTotalToman : result.totals.finalTotalToman)}
              </span>
            </div>
            <p className="tiny muted mt-1 mb-0">
              قیمت واحد: {formatToman(result.totals.unitPriceToman)} — معادل ریالی:{' '}
              {formatNumber((isFinal && quote.finalTotalToman !== null ? quote.finalTotalToman : result.totals.finalTotalToman) * 10)} ریال
            </p>
          </div>

          <div className="card">
            <h2 className="card__title">اطلاعات پایه</h2>
            <dl className="print-kv tiny">
              <dt>ثابت‌های فرمول</dt>
              <dd className="mono">
                {formatNumber(constants.boardTrimMm)} / {formatNumber(constants.lidClearanceMm)} /{' '}
                {formatNumber(constants.coverTurnInMm)}
              </dd>
              <dt>ثبت‌کننده</dt>
              <dd>{data.createdByName}</dd>
              <dt>نهایی‌کننده</dt>
              <dd>{data.finalizedByName ?? '—'}</dd>
              <dt>مدت اعتبار</dt>
              <dd>{formatNumber(settings.quoteValidityDays)} روز</dd>
              <dt>منبع محاسبه</dt>
              <dd>{data.isSnapshot ? 'snapshot ذخیره‌شده' : 'محاسبه زنده'}</dd>
              <dt>تاریخ ثبت</dt>
              <dd>{formatJalaliDate(quote.createdAt)}</dd>
            </dl>
          </div>
        </aside>
      </div>
    </>
  );
}
