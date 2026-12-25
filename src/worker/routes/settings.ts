import { Hono } from 'hono';
import type { Env, AuthContext } from '../types';
import { forbidden } from '../../shared/errors';
import { hasPermission } from '../../shared/permissions';
import { nowIso } from '../lib/util';
import { Validator, parseBody } from '../lib/validation';
import {
  DEFAULT_COVER_WASTE_TIERS,
  DEFAULT_FOUR_COLOR_PRINT_TIERS,
  SETTING_KEYS,
  SETTING_LABELS,
  loadSettings,
  settingsToRowValues,
  type SettingKey,
} from '../lib/settings';
import { writeAudit } from '../lib/db';
import type { AppSettings, QuantityPercentTier, QuantityRateTier } from '../../shared/types';
import { normalizePackageFlags } from '../../shared/packages';

type AppEnv = { Bindings: Env; Variables: { auth: AuthContext } };

const settings = new Hono<AppEnv>();

function parseWasteTiers(v: Validator, raw: unknown, field = 'coverWasteTiers'): QuantityPercentTier[] {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 20) {
    v.fail(field, 'پلکان خرابی باید فهرستی با ۱ تا ۲۰ بازه باشد.');
    return DEFAULT_COVER_WASTE_TIERS;
  }
  const tiers: QuantityPercentTier[] = [];
  raw.forEach((item, index) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      v.fail(field, `ردیف ${index + 1} پلکان خرابی معتبر نیست.`);
      return;
    }
    const row = item as Record<string, unknown>;
    const minQuantity = typeof row.minQuantity === 'number' ? row.minQuantity : Number.NaN;
    const percent = typeof row.percent === 'number' ? row.percent : Number.NaN;
    if (!Number.isInteger(minQuantity) || minQuantity < 1 || minQuantity > 1_000_000) {
      v.fail(field, `حداقل تیراژ ردیف ${index + 1} باید عدد صحیح بین ۱ تا ۱٬۰۰۰٬۰۰۰ باشد.`);
    }
    if (!Number.isFinite(percent) || percent < 0 || percent > 100) {
      v.fail(field, `درصد خرابی ردیف ${index + 1} باید بین صفر تا ۱۰۰ باشد.`);
    }
    if (Number.isInteger(minQuantity) && Number.isFinite(percent)) tiers.push({ minQuantity, percent });
  });
  tiers.sort((a, b) => a.minQuantity - b.minQuantity);
  if (tiers[0]?.minQuantity !== 1) {
    v.fail(field, 'اولین بازه خرابی باید از تیراژ ۱ شروع شود.');
  }
  if (new Set(tiers.map((tier) => tier.minQuantity)).size !== tiers.length) {
    v.fail(field, 'حداقل تیراژ در پلکان خرابی نباید تکراری باشد.');
  }
  return tiers;
}

function parseFourColorTiers(v: Validator, raw: unknown): QuantityRateTier[] {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 20) {
    v.fail('fourColorPrintTiers', 'پلکان چاپ چهاررنگ باید فهرستی با ۱ تا ۲۰ بازه باشد.');
    return DEFAULT_FOUR_COLOR_PRINT_TIERS;
  }
  const tiers: QuantityRateTier[] = [];
  raw.forEach((item, index) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      v.fail('fourColorPrintTiers', `ردیف ${index + 1} پلکان چاپ معتبر نیست.`);
      return;
    }
    const row = item as Record<string, unknown>;
    const minQuantity = typeof row.minQuantity === 'number' ? row.minQuantity : Number.NaN;
    const ratePerBoxToman = typeof row.ratePerBoxToman === 'number' ? row.ratePerBoxToman : Number.NaN;
    if (!Number.isInteger(minQuantity) || minQuantity < 1 || minQuantity > 1_000_000) {
      v.fail('fourColorPrintTiers', `حداقل تیراژ ردیف ${index + 1} باید عدد صحیح بین ۱ تا ۱٬۰۰۰٬۰۰۰ باشد.`);
    }
    if (!Number.isInteger(ratePerBoxToman) || ratePerBoxToman < 0 || ratePerBoxToman > 1_000_000_000) {
      v.fail('fourColorPrintTiers', `نرخ هر جعبه در ردیف ${index + 1} باید عدد صحیح نامنفی باشد.`);
    }
    if (Number.isInteger(minQuantity) && Number.isInteger(ratePerBoxToman)) {
      tiers.push({ minQuantity, ratePerBoxToman });
    }
  });
  tiers.sort((a, b) => a.minQuantity - b.minQuantity);
  if (tiers[0]?.minQuantity !== 1) {
    v.fail('fourColorPrintTiers', 'اولین بازه چاپ چهاررنگ باید از تیراژ ۱ شروع شود.');
  }
  if (new Set(tiers.map((tier) => tier.minQuantity)).size !== tiers.length) {
    v.fail('fourColorPrintTiers', 'حداقل تیراژ در پلکان چاپ چهاررنگ نباید تکراری باشد.');
  }
  return tiers;
}

settings.get('/', async (c) => {
  const data = await loadSettings(c.env.DB);
  const user = c.get('auth').user;
  const canViewPricingSettings =
    hasPermission(user, 'view_workshop_analysis') || hasPermission(user, 'manage_settings');
  if (canViewPricingSettings) return c.json({ ok: true, data });

  // The quote form needs defaults and operational thresholds, but not manager-only unit costs.
  return c.json({
    ok: true,
    data: {
      ...data,
      coverPaperGsm: 0,
      coverPaperPricePerGramToman: 0,
      cellophanePricePerCm2Toman: 0,
      fourColorZincPricePerPlateToman: 0,
      fourColorPrintTiers: data.fourColorPrintTiers.map((tier) => ({ ...tier, ratePerBoxToman: 0 })),
      uvPricePerBoxToman: 0,
      uvStencilCostToman: 0,
    },
  });
});

settings.put('/', async (c) => {
  const auth = c.get('auth');
  if (auth.user.role !== 'admin') throw forbidden('تغییر تنظیمات پایه فقط برای مدیر مجاز است.');

  const body = parseBody(await c.req.json().catch(() => null));
  const previous = await loadSettings(c.env.DB);
  const v = new Validator(body);
  const boardTrim = v.number('boardTrimMm', 'حاشیه برش مقوا', { required: true, min: 0, max: 200 });
  const lidClearance = v.number('lidClearanceMm', 'لقی درب', { required: true, min: 0, max: 200 });
  const coverTurnIn = v.number('coverTurnInMm', 'تا خوردگی روکش', { required: true, min: 0, max: 500 });
  const coverPaperGsm = v.number('coverPaperGsm', 'گرماژ کاغذ گلاسه', { required: true, min: 1, max: 1000 });
  const coverPaperPricePerGram = v.number('coverPaperPricePerGramToman', 'نرخ هر گرم کاغذ گلاسه', {
    required: true,
    min: 0,
    max: 1_000_000_000,
  });
  const cellophanePricePerCm2 = v.number('cellophanePricePerCm2Toman', 'نرخ سلفون هر سانتی‌متر مربع', {
    required: true,
    min: 0,
    max: 1_000_000,
  });
  const boardWasteTiers = parseWasteTiers(v, body.boardWasteTiers ?? previous.boardWasteTiers, 'boardWasteTiers');
  const allowBoardRotation = v.boolean('allowBoardRotation', { required: true });
  const coverWasteTiers = parseWasteTiers(v, body.coverWasteTiers, 'coverWasteTiers');
  const fourColorZincPrice = v.number('fourColorZincPricePerPlateToman', 'قیمت هر زینک چهاررنگ', {
    required: true,
    min: 0,
    max: 1_000_000_000,
    integer: true,
  });
  const fourColorPrintTiers = parseFourColorTiers(v, body.fourColorPrintTiers);
  const uvPricePerBox = v.number('uvPricePerBoxToman', 'نرخ UV به‌ازای هر جعبه', {
    required: true,
    min: 0,
    max: 1_000_000_000,
    integer: true,
  });
  const uvMinimumQuantity = v.number('uvMinimumQuantity', 'حداقل تیراژ UV', {
    required: true,
    min: 1,
    max: 1_000_000,
    integer: true,
  });
  const uvStencilCost = v.number('uvStencilCostToman', 'هزینه شابلون UV', {
    required: true,
    min: 0,
    max: 1_000_000_000,
    integer: true,
  });
  const profit = v.number('defaultProfitPercent', 'درصد سود پیش‌فرض', { required: true, min: 0, max: 1000 });
  const tax = v.number('defaultTaxPercent', 'درصد مالیات پیش‌فرض', { required: true, min: 0, max: 100 });
  const validity = v.number('quoteValidityDays', 'مدت اعتبار پیش‌فاکتور', { required: true, min: 1, max: 365, integer: true });
  const companyName = v.string('companyName', 'نام شرکت', { required: true, min: 2, max: 150 });
  const companyPhone = v.string('companyPhone', 'تلفن شرکت', { max: 60 });
  const companyAddress = v.string('companyAddress', 'آدرس شرکت', { max: 300 });
  const companyNationalId = v.string('companyNationalId', 'شناسه ملی', { max: 40 });
  const companyNote = v.string('companyNote', 'توضیح سربرگ', { max: 500 });
  // راه‌های ارتباطی صفحه اول عمومی: فقط حساب اصلی تغییرشان می‌دهد و وجود کلید در بدنه
  // یعنی مقدار جدید (حتی خالی برای حذف لینک)؛ نبودنش یعنی دست‌نخورده بماند.
  const contactField = (field: string, label: string, previousValue: string, max: number): string => {
    if (!auth.user.isPrimary) return previousValue;
    if (!(field in body)) return previousValue;
    return v.string(field, label, { max }) ?? '';
  };
  const contactFooterText = contactField('contactFooterText', 'جمله بالای راه‌های ارتباطی', previous.contactFooterText, 300);
  const landingIntroText = contactField('landingIntroText', 'متن معرفی پایین صفحه اول', previous.landingIntroText, 600);
  const makerCreditText = contactField('makerCreditText', 'متن سازنده (ساخته شده توسط)', previous.makerCreditText, 120);
  const makerTelegramUrl = contactField('makerTelegramUrl', 'لینک تلگرام سازنده', previous.makerTelegramUrl, 400);
  const makerWhatsappUrl = contactField('makerWhatsappUrl', 'لینک واتساپ سازنده', previous.makerWhatsappUrl, 400);
  const makerInstagramUrl = contactField('makerInstagramUrl', 'لینک اینستاگرام سازنده', previous.makerInstagramUrl, 400);
  const makerWebsiteUrl = contactField('makerWebsiteUrl', 'لینک وب‌سایت سازنده', previous.makerWebsiteUrl, 400);
  const contactAddress = contactField('contactAddress', 'آدرس مجموعه', previous.contactAddress, 400);
  const contactPhone1 = contactField('contactPhone1', 'تلفن ۱', previous.contactPhone1, 40);
  const contactPhone2 = contactField('contactPhone2', 'تلفن ۲', previous.contactPhone2, 40);
  const contactPhone3 = contactField('contactPhone3', 'تلفن ۳', previous.contactPhone3, 40);
  const contactWhatsappUrl = contactField('contactWhatsappUrl', 'لینک واتساپ', previous.contactWhatsappUrl, 400);
  const contactInstagramUrl = contactField('contactInstagramUrl', 'لینک اینستاگرام', previous.contactInstagramUrl, 400);
  const contactTelegramUrl = contactField('contactTelegramUrl', 'لینک تلگرام', previous.contactTelegramUrl, 400);
  const contactWebsiteUrl = contactField('contactWebsiteUrl', 'لینک وب‌سایت', previous.contactWebsiteUrl, 400);
  const invoiceDetailEnabled = v.boolean('invoiceDetailEnabled') ?? previous.invoiceDetailEnabled;
  const invoiceShowBoard = v.boolean('invoiceShowBoard') ?? previous.invoiceShowBoard;
  const invoiceShowCoverPaper = v.boolean('invoiceShowCoverPaper') ?? previous.invoiceShowCoverPaper;
  const invoiceShowCellophane = v.boolean('invoiceShowCellophane') ?? previous.invoiceShowCellophane;
  const invoiceShowCoverWaste = v.boolean('invoiceShowCoverWaste') ?? previous.invoiceShowCoverWaste;
  const invoiceShowServices = v.boolean('invoiceShowServices') ?? previous.invoiceShowServices;
  const invoiceShowFourColorPrint = v.boolean('invoiceShowFourColorPrint') ?? previous.invoiceShowFourColorPrint;
  const invoiceShowZinc = v.boolean('invoiceShowZinc') ?? previous.invoiceShowZinc;
  const invoiceShowUvProduction = v.boolean('invoiceShowUvProduction') ?? previous.invoiceShowUvProduction;
  const invoiceShowUvStencil = v.boolean('invoiceShowUvStencil') ?? previous.invoiceShowUvStencil;
  const invoiceShowUvFilm = v.boolean('invoiceShowUvFilm') ?? previous.invoiceShowUvFilm;
  const invoiceShowManualPrint = v.boolean('invoiceShowManualPrint') ?? previous.invoiceShowManualPrint;
  const invoiceShowMold = v.boolean('invoiceShowMold') ?? previous.invoiceShowMold;
  const invoiceShowAccessories = v.boolean('invoiceShowAccessories') ?? previous.invoiceShowAccessories;
  const invoiceShowOther = v.boolean('invoiceShowOther') ?? previous.invoiceShowOther;
  const invoiceShowProfit = v.boolean('invoiceShowProfit') ?? previous.invoiceShowProfit;
  const invoiceShowDiscount = v.boolean('invoiceShowDiscount') ?? previous.invoiceShowDiscount;
  const invoiceShowTax = v.boolean('invoiceShowTax') ?? previous.invoiceShowTax;
  // پکیج‌ها فقط توسط حساب اصلی تغییر می‌کنند؛ مدیر دیگر با ارسال فرم تنظیمات،
  // مقادیر قبلی پکیج‌ها دست‌نخورده می‌ماند. فعال‌سازی به‌ترتیب نرمال می‌شود:
  // ترکیبی نیازمند مشتری+فاکتور و حرفه‌ای نیازمند ترکیبی است.
  const packageFlags = auth.user.isPrimary
    ? normalizePackageFlags({
        customer: v.boolean('packageCustomerEnabled') ?? previous.packageCustomerEnabled,
        invoice: v.boolean('packageInvoiceEnabled') ?? previous.packageInvoiceEnabled,
        business: v.boolean('packageBusinessEnabled') ?? previous.packageBusinessEnabled,
        professional: v.boolean('packageProfessionalEnabled') ?? previous.packageProfessionalEnabled,
      })
    : normalizePackageFlags({
        customer: previous.packageCustomerEnabled,
        invoice: previous.packageInvoiceEnabled,
        business: previous.packageBusinessEnabled,
        professional: previous.packageProfessionalEnabled,
      });
  v.throwIfInvalid();

  const next: AppSettings = {
    boardTrimMm: boardTrim!,
    lidClearanceMm: lidClearance!,
    coverTurnInMm: coverTurnIn!,
    coverPaperGsm: coverPaperGsm!,
    coverPaperPricePerGramToman: coverPaperPricePerGram!,
    cellophanePricePerCm2Toman: cellophanePricePerCm2!,
    boardWasteTiers,
    allowBoardRotation: allowBoardRotation!,
    coverWasteTiers,
    fourColorZincPricePerPlateToman: fourColorZincPrice!,
    fourColorPrintTiers,
    uvPricePerBoxToman: uvPricePerBox!,
    uvMinimumQuantity: uvMinimumQuantity!,
    uvStencilCostToman: uvStencilCost!,
    defaultProfitPercent: profit!,
    defaultTaxPercent: tax!,
    quoteValidityDays: Math.round(validity!),
    companyName: companyName!,
    companyPhone: companyPhone ?? '',
    companyAddress: companyAddress ?? '',
    companyNationalId: companyNationalId ?? '',
    companyNote: companyNote ?? '',
    contactFooterText,
    landingIntroText,
    makerCreditText,
    makerTelegramUrl,
    makerWhatsappUrl,
    makerInstagramUrl,
    makerWebsiteUrl,
    contactAddress,
    contactPhone1,
    contactPhone2,
    contactPhone3,
    contactWhatsappUrl,
    contactInstagramUrl,
    contactTelegramUrl,
    contactWebsiteUrl,
    invoiceDetailEnabled: invoiceDetailEnabled!,
    invoiceShowBoard: invoiceShowBoard!,
    invoiceShowCoverPaper: invoiceShowCoverPaper!,
    invoiceShowCellophane: invoiceShowCellophane!,
    invoiceShowCoverWaste: invoiceShowCoverWaste!,
    invoiceShowServices: invoiceShowServices!,
    invoiceShowFourColorPrint: invoiceShowFourColorPrint!,
    invoiceShowZinc: invoiceShowZinc!,
    invoiceShowUvProduction: invoiceShowUvProduction!,
    invoiceShowUvStencil: invoiceShowUvStencil!,
    invoiceShowUvFilm: invoiceShowUvFilm!,
    invoiceShowManualPrint: invoiceShowManualPrint!,
    invoiceShowMold: invoiceShowMold!,
    invoiceShowAccessories: invoiceShowAccessories!,
    invoiceShowOther: invoiceShowOther!,
    invoiceShowProfit: invoiceShowProfit!,
    invoiceShowDiscount: invoiceShowDiscount!,
    invoiceShowTax: invoiceShowTax!,
    packageBaseEnabled: packageFlags.base,
    packageCustomerEnabled: packageFlags.customer,
    packageInvoiceEnabled: packageFlags.invoice,
    packageBusinessEnabled: packageFlags.business,
    packageProfessionalEnabled: packageFlags.professional,
    updatedAt: nowIso(),
  };

  const values = settingsToRowValues(next);
  const timestamp = nowIso();

  const statements = SETTING_KEYS.map((key) =>
    c.env.DB.prepare(
      `INSERT INTO app_settings (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?)
       ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
    ).bind(key, values[key], timestamp, auth.user.id),
  );
  await c.env.DB.batch(statements);

  const changes: Record<string, { from: string; to: string }> = {};
  const previousValues = settingsToRowValues(previous);
  for (const key of SETTING_KEYS) {
    if (previousValues[key] !== values[key]) {
      changes[SETTING_LABELS[key as SettingKey]] = { from: previousValues[key], to: values[key] };
    }
  }

  if (Object.keys(changes).length > 0) {
    await writeAudit(c.env.DB, {
      actorId: auth.user.id,
      actorName: auth.user.fullName,
      action: 'settings.update',
      entityType: 'app_settings',
      entityId: null,
      details: changes,
    });
  }

  return c.json({ ok: true, data: await loadSettings(c.env.DB) });
});

export default settings;
