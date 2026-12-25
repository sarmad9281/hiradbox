import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, ApiError } from '../lib/api';
import { useApi } from '../lib/useApi';
import { useToast } from '../lib/toast-hooks';
import { useAuth } from '../lib/auth-hooks';
import type {
  QuoteMutationResponse,
  QuotePublicResponse,
  QuoteWorkshopResponse,
} from '../../shared/api-types';
import type { QuoteStatus } from '../../shared/types';
import {
  COVER_KIND_LABELS,
  formatJalaliDate,
  formatJalaliDateTime,
  formatMm,
  formatNumber,
  formatPercent,
  formatToman,
} from '../lib/format';
import { hasPermission } from '../../shared/permissions';
import { pricingLineItems } from '../lib/pricing-display';
import {
  Alert,
  CheckboxField,
  ErrorState,
  Loading,
  PageHeader,
  StatusBadge,
} from '../components/ui';
import { SheetLegend, SheetMap } from '../components/SheetMap';

/**
 * صفحه داخلی استعلام.
 *
 * داده پایه همیشه از `GET /api/quotes/:id` می‌آید (فقط با `view_quotes`).
 * تحلیل کارگاه (نرخ‌ها، ابعاد گسترده، شیت‌بندی، پرت، ریز هزینه، snapshot و
 * یادداشت داخلی) از مسیر جداگانه `GET /api/quotes/:id/workshop-analysis` می‌آید
 * و فقط وقتی نمایش داده می‌شود که کاربر مجوز `view_workshop_analysis` داشته باشد.
 */
export default function QuoteDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const toast = useToast();
  const { user, packages } = useAuth();
  const can = (permission: Parameters<typeof hasPermission>[1]) => (user ? hasPermission(user, permission) : false);
  // تحلیل کارگاه فقط در پکیج کارگاهی ـ حرفه‌ای نمایش داده می‌شود (دموی پکیج‌ها).
  const canAnalyze = can('view_workshop_analysis') && packages.professional;

  const { data, loading, error, reload } = useApi<QuotePublicResponse>(id ? `/quotes/${id}` : null);
  const analysisApi = useApi<QuoteWorkshopResponse>(
    id && canAnalyze ? `/quotes/${id}/workshop-analysis` : null,
  );

  const [pending, setPending] = useState<string | null>(null);
  const [confirmManual, setConfirmManual] = useState(false);

  if (loading) return <Loading label="در حال دریافت استعلام…" />;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (!data) return null;

  const { quote, customer } = data;
  const analysis = canAnalyze ? analysisApi.data : null;
  const isFinal = quote.status === 'final';
  const isDraft = quote.status === 'draft';
  const finalTotalToman = isFinal && quote.finalTotalToman !== null
    ? quote.finalTotalToman
    : (analysis?.result.totals.finalTotalToman ?? quote.finalTotalToman ?? 0);

  const runAction = async (label: string, action: () => Promise<unknown>) => {
    setPending(label);
    try {
      await action();
      toast.success('عملیات انجام شد.');
      reload();
      analysisApi.reload();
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
    if (!analysis) {
      toast.error('برای نهایی‌سازی، ورودی کامل استعلام لازم است؛ مجوز «مشاهده تحلیل کارگاه» را بگیرید.');
      return;
    }
    await runAction('finalize', async () => {
      await api.put(`/quotes/${quote.id}`, {
        ...analysis.quote.input,
        manualCostsConfirmed: true,
      });
      await api.post(`/quotes/${quote.id}/finalize`);
    });
  };

  const remove = async () => {
    if (!window.confirm(`استعلام ${quote.number} برای همیشه حذف شود؟ این کار قابل برگشت نیست.`)) return;
    setPending('delete');
    try {
      await api.delete(`/quotes/${quote.id}`);
      toast.success('استعلام حذف شد.');
      navigate('/quotes');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'حذف استعلام ناموفق بود.');
      setPending(null);
    }
  };

  const duplicate = async () => {
    setPending('duplicate');
    try {
      const created = await api.post<QuoteMutationResponse>(`/quotes/${quote.id}/duplicate`);
      toast.success(`پیش‌نویس جدید ${created.quote.number} ساخته شد.`);
      navigate(`/quotes/${created.quote.id}`);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'ساخت کپی ناموفق بود.');
    } finally {
      setPending(null);
    }
  };

  const result = analysis?.result ?? null;
  const boardPlan = result?.chosenBoardPlan ?? null;
  const boardRate = analysis?.boardRate ?? null;
  const lidBoardRate = analysis?.lidBoardRate ?? boardRate;
  const coverRate = analysis?.coverRate ?? null;

  return (
    <>
      <PageHeader
        title={`استعلام ${quote.number}`}
        subtitle={`ثبت: ${formatJalaliDateTime(quote.createdAt)}${
          quote.finalizedAt ? ` — نهایی‌شده: ${formatJalaliDateTime(quote.finalizedAt)}` : ''
        }`}
        actions={
          <>
            <StatusBadge status={quote.status as QuoteStatus} />
            <Link to="/quotes" className="btn btn--sm">
              فهرست
            </Link>
            {isDraft && can('edit_drafts') ? (
              <Link to={`/quotes/${quote.id}/edit`} className="btn btn--sm">
                ویرایش پیش‌نویس
              </Link>
            ) : null}
            {isFinal && can('print_customer_quote') && packages.invoice ? (
              <Link to={`/print/quote/${quote.id}`} className="btn btn--sm btn--primary" target="_blank" rel="noreferrer">
                چاپ پیش‌فاکتور
              </Link>
            ) : null}
            {isFinal && canAnalyze ? (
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

      {!packages.professional ? (
        <Alert kind="info">
          تحلیل کارگاه در پکیج فعال فعلی نمایش داده نمی‌شود؛ این بخش مربوط به پکیج «کارگاهی ـ حرفه‌ای» است.
        </Alert>
      ) : !canAnalyze ? (
        <Alert kind="info">
          تحلیل کارگاه (نرخ‌ها، شیت‌بندی، پرت و ریز هزینه‌ها) فقط با مجوز «مشاهده تحلیل کارگاه» نمایش داده می‌شود.
        </Alert>
      ) : null}

      {canAnalyze && analysisApi.error ? (
        <Alert kind="error">دریافت تحلیل کارگاه ناموفق بود: {analysisApi.error}</Alert>
      ) : null}

      {result && result.errors.length > 0 ? (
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
          {packages.customer ? (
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
          ) : null}

          <div className="card">
            <h2 className="card__title">ورودی‌های سفارش</h2>
            <dl className="print-kv">
              <dt>مدل</dt>
              <dd>جعبه دوتکه معمولی</dd>
              <dt>عرض × طول داخلی</dt>
              <dd className="mono">
                {formatNumber(quote.box.widthMm)} × {formatNumber(quote.box.lengthMm)} mm
              </dd>
              <dt>ارتفاع کفی / درب</dt>
              <dd className="mono">
                {formatNumber(quote.box.baseHeightMm)} / {formatNumber(quote.box.lidHeightMm)} mm
              </dd>
              <dt>تیراژ</dt>
              <dd className="mono">{formatNumber(quote.box.quantity)} عدد</dd>
              {analysis ? (
                <>
                  <dt>مقوا</dt>
                  <dd>
                    {boardRate?.title ?? '—'} ({formatNumber(boardRate?.thicknessMm ?? 0, 1)} mm)
                  </dd>
                  <dt>مقوای در</dt>
                  <dd>{lidBoardRate?.title ?? boardRate?.title ?? '—'} ({formatNumber(lidBoardRate?.sheetWidthMm ?? 0)}×{formatNumber(lidBoardRate?.sheetLengthMm ?? 0)} mm)</dd>
                  <dt>روکش</dt>
                  <dd>
                    {coverRate?.title ?? '—'}{' '}
                    {coverRate ? `(${COVER_KIND_LABELS[coverRate.kind] ?? coverRate.kind})` : ''}
                  </dd>
                  <dt>پرت پلکانی مقوا / روکش</dt>
                  <dd className="mono">{formatPercent(result?.quantities.boardWastePercent ?? 0)} / {formatPercent(result?.quantities.wastePercent ?? analysis.quote.input.wastePercent)}</dd>
                  <dt>شیت اضافه روکش</dt>
                  <dd className="mono">{formatNumber(analysis.quote.input.extraCoverSheets)}</dd>
                  <dt>چاپ چهاررنگ</dt>
                  <dd>{analysis.quote.input.fourColorPrintEnabled ? 'دارد' : 'ندارد'}</dd>
                  <dt>UV موضعی</dt>
                  <dd>{analysis.quote.input.uvEnabled ? 'دارد' : 'ندارد'}</dd>
                  {analysis.quote.input.uvEnabled ? (
                    <>
                      <dt>ابعاد سطح UV</dt>
                      <dd className="mono">
                        {formatNumber(analysis.quote.input.uvAreaWidthCm)} × {formatNumber(analysis.quote.input.uvAreaHeightCm)} cm
                      </dd>
                      <dt>فیلم UV (دستی)</dt>
                      <dd className="mono">{formatToman(analysis.quote.input.uvFilmCostToman)}</dd>
                    </>
                  ) : null}
                </>
              ) : null}
            </dl>
          </div>

          {result ? (
            <>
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
                        title={
                          result.coverPlan.pattern === 'combined'
                            ? 'شیت روکش ترکیبی'
                            : index === 0
                              ? 'شیت روکش کفی'
                              : 'شیت روکش درب'
                        }
                      />
                    ))}
                  </div>
                  <SheetLegend showLid={result.coverPlan.pattern === 'combined'} />
                </div>
              ) : null}
            </>
          ) : null}

          {analysis?.quote.internalNote || quote.customerNote ? (
            <div className="card">
              <h2 className="card__title">توضیحات</h2>
              {quote.customerNote ? (
                <p>
                  <strong>قابل نمایش به مشتری:</strong> {quote.customerNote}
                </p>
              ) : null}
              {analysis?.quote.internalNote ? (
                <p className="mb-0">
                  <strong>داخلی:</strong> {analysis.quote.internalNote}
                </p>
              ) : null}
            </div>
          ) : null}

          {isDraft ? (
            <div className="card">
              <h2 className="card__title">نهایی‌سازی</h2>
              <CheckboxField
                label="هزینه‌های دستی، خدمات و مبلغ فیلم UV بررسی شد."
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
                    disabled={pending !== null || !confirmManual || !analysis}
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
                {can('delete_quotes') ? (
                  <button type="button" className="btn btn--danger" onClick={() => void remove()} disabled={pending !== null}>
                    {pending === 'delete' ? 'در حال حذف…' : 'حذف استعلام'}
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
                {can('delete_quotes') ? (
                  <button type="button" className="btn btn--danger" onClick={() => void remove()} disabled={pending !== null}>
                    {pending === 'delete' ? 'در حال حذف…' : 'حذف استعلام'}
                  </button>
                ) : null}
              </div>
            </div>
          )}
        </div>

        <aside className="aside-sticky">
          <div className="card">
            <h2 className="card__title">ریز هزینه‌ها (تومان)</h2>
            {result ? (
              <>
                {pricingLineItems(result.pricing).map(({ label, amountToman }) => (
                  <div className="summary-line" key={label}>
                    <span>{label}</span>
                    <span className="summary-line__value">{formatToman(amountToman)}</span>
                  </div>
                ))}
                <div className="summary-line" style={{ fontWeight: 700 }}>
                  <span>جمع پایه</span>
                  <span className="summary-line__value">{formatToman(result.pricing.baseCostToman)}</span>
                </div>
                <div className="summary-line">
                  <span>سود ({formatPercent(analysis!.quote.input.profitPercent)})</span>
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
                  <span className="summary-line__value">{formatToman(finalTotalToman)}</span>
                </div>
                <p className="tiny muted mt-1 mb-0">
                  قیمت واحد: {formatToman(result.totals.unitPriceToman)} — معادل ریالی:{' '}
                  {formatNumber(finalTotalToman * 10)} ریال
                </p>
              </>
            ) : (
              <>
                <div className="summary-line summary-line--total">
                  <span>مبلغ نهایی</span>
                  <span className="summary-line__value">{formatToman(finalTotalToman)}</span>
                </div>
                <p className="tiny muted mt-1 mb-0">
                  ریز هزینه‌ها فقط با مجوز «مشاهده تحلیل کارگاه» نمایش داده می‌شود.
                </p>
              </>
            )}
          </div>

          <div className="card">
            <h2 className="card__title">اطلاعات پایه</h2>
            <dl className="print-kv tiny">
              {analysis ? (
                <>
                  <dt>ثابت‌های فرمول</dt>
                  <dd className="mono">
                    {formatNumber(analysis.constants.boardTrimMm)} / {formatNumber(analysis.constants.lidClearanceMm)} /{' '}
                    {formatNumber(analysis.constants.coverTurnInMm)}
                  </dd>
                </>
              ) : null}
              <dt>ثبت‌کننده</dt>
              <dd>{data.createdByName}</dd>
              <dt>نهایی‌کننده</dt>
              <dd>{data.finalizedByName ?? '—'}</dd>
              <dt>مدت اعتبار</dt>
              <dd>{formatNumber(data.validityDays)} روز</dd>
              {analysis ? (
                <>
                  <dt>منبع محاسبه</dt>
                  <dd>{analysis.isSnapshot ? 'snapshot ذخیره‌شده' : 'محاسبه زنده'}</dd>
                </>
              ) : null}
              <dt>تاریخ ثبت</dt>
              <dd>{formatJalaliDate(quote.createdAt)}</dd>
            </dl>
          </div>
        </aside>
      </div>
    </>
  );
}
