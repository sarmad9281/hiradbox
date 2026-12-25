import type { AppSettings, QuantityPercentTier, QuantityRateTier } from '../../shared/types';
import { DEFAULT_FORMULA_CONSTANTS } from '../../shared/pricing';
import { normalizePackageFlags } from '../../shared/packages';

export const SETTING_KEYS = [
  'board_trim_mm',
  'lid_clearance_mm',
  'cover_turn_in_mm',
  'cover_paper_gsm',
  'cover_paper_price_per_gram_toman',
  'cellophane_price_per_cm2_toman',
  'board_waste_tiers',
  'allow_board_rotation',
  'cover_waste_tiers',
  'four_color_zinc_price_per_plate_toman',
  'four_color_print_tiers',
  'uv_price_per_box_toman',
  'uv_minimum_quantity',
  'uv_stencil_cost_toman',
  'default_profit_percent',
  'default_tax_percent',
  'quote_validity_days',
  'company_name',
  'company_phone',
  'company_address',
  'company_national_id',
  'company_note',
  'invoice_detail_enabled',
  'invoice_show_board',
  'invoice_show_cover_paper',
  'invoice_show_cellophane',
  'invoice_show_cover_waste',
  'invoice_show_services',
  'invoice_show_four_color_print',
  'invoice_show_zinc',
  'invoice_show_uv_production',
  'invoice_show_uv_stencil',
  'invoice_show_uv_film',
  'invoice_show_manual_print',
  'invoice_show_mold',
  'invoice_show_accessories',
  'invoice_show_other',
  'invoice_show_profit',
  'invoice_show_discount',
  'invoice_show_tax',
  'package_base_enabled',
  'package_customer_enabled',
  'package_invoice_enabled',
  'package_business_enabled',
  'package_professional_enabled',
  'contact_footer_text',
  'landing_intro_text',
  'maker_credit_text',
  'maker_telegram_url',
  'maker_whatsapp_url',
  'maker_instagram_url',
  'maker_website_url',
  'contact_address',
  'contact_phone_1',
  'contact_phone_2',
  'contact_phone_3',
  'contact_whatsapp_url',
  'contact_instagram_url',
  'contact_telegram_url',
  'contact_website_url',
] as const;

export type SettingKey = (typeof SETTING_KEYS)[number];

export const SETTING_LABELS: Record<SettingKey, string> = {
  board_trim_mm: 'حاشیه برش مقوا (BOARD_TRIM)',
  lid_clearance_mm: 'لقی درب (LID_CLEARANCE)',
  cover_turn_in_mm: 'تا خوردگی روکش (COVER_TURN_IN)',
  cover_paper_gsm: 'گرماژ کاغذ گلاسه',
  cover_paper_price_per_gram_toman: 'نرخ هر گرم کاغذ گلاسه',
  cellophane_price_per_cm2_toman: 'نرخ سلفون هر سانتی‌متر مربع',
  board_waste_tiers: 'پلکان پرت مقوا',
  allow_board_rotation: 'اجازه چرخش ۹۰ درجه مقوا',
  cover_waste_tiers: 'پلکان پرت روکش',
  four_color_zinc_price_per_plate_toman: 'قیمت هر زینک چهاررنگ',
  four_color_print_tiers: 'پلکان نرخ چاپ چهاررنگ',
  uv_price_per_box_toman: 'نرخ UV به‌ازای هر جعبه',
  uv_minimum_quantity: 'حداقل تیراژ UV',
  uv_stencil_cost_toman: 'هزینه شابلون UV',
  default_profit_percent: 'درصد سود پیش‌فرض',
  default_tax_percent: 'درصد مالیات پیش‌فرض',
  quote_validity_days: 'مدت اعتبار پیش‌فاکتور (روز)',
  company_name: 'نام شرکت',
  company_phone: 'تلفن شرکت',
  company_address: 'آدرس شرکت',
  company_national_id: 'شناسه ملی',
  company_note: 'توضیح سربرگ',
  invoice_detail_enabled: 'نمایش جزئیات هزینه در پیش‌فاکتور مشتری',
  invoice_show_board: 'مقوا',
  invoice_show_cover_paper: 'کاغذ روکش',
  invoice_show_cellophane: 'سلفون',
  invoice_show_cover_waste: 'پرت کاغذ و سلفون',
  invoice_show_services: 'خدمات و اجرت دستی',
  invoice_show_four_color_print: 'چاپ چهاررنگ (تیراژی)',
  invoice_show_zinc: 'چهار زینک چاپ',
  invoice_show_uv_production: 'چاپ UV (تیراژی)',
  invoice_show_uv_stencil: 'شابلون UV',
  invoice_show_uv_film: 'فیلم UV (مبلغ دستی سفارش)',
  invoice_show_manual_print: 'چاپ/سلفون دستی اضافی',
  invoice_show_mold: 'قالب',
  invoice_show_accessories: 'متعلقات دستی',
  invoice_show_other: 'سایر هزینه‌ها',
  invoice_show_profit: 'سود (درصدی)',
  invoice_show_discount: 'تخفیف',
  invoice_show_tax: 'مالیات',
  package_base_enabled: 'پکیج پایه ـ استعلام قیمت',
  package_customer_enabled: 'پکیج مشتری ـ پرونده و سابقه',
  package_invoice_enabled: 'پکیج فاکتور ـ خروجی چاپی',
  package_business_enabled: 'پکیج کسب‌وکار ـ ترکیبی',
  package_professional_enabled: 'پکیج کارگاهی ـ حرفه‌ای',
  contact_footer_text: 'جمله بالای راه‌های ارتباطی',
  landing_intro_text: 'متن معرفی پایین صفحه اول',
  maker_credit_text: 'متن سازنده (ساخته شده توسط)',
  maker_telegram_url: 'تلگرام سازنده',
  maker_whatsapp_url: 'واتساپ سازنده',
  maker_instagram_url: 'اینستاگرام سازنده',
  maker_website_url: 'وب‌سایت سازنده',
  contact_address: 'آدرس مجموعه',
  contact_phone_1: 'تلفن ۱',
  contact_phone_2: 'تلفن ۲',
  contact_phone_3: 'تلفن ۳',
  contact_whatsapp_url: 'لینک واتساپ',
  contact_instagram_url: 'لینک اینستاگرام',
  contact_telegram_url: 'لینک تلگرام',
  contact_website_url: 'لینک وب‌سایت',
};

export const DEFAULT_COVER_WASTE_TIERS: QuantityPercentTier[] = [
  { minQuantity: 1, percent: 15 },
  { minQuantity: 2000, percent: 8 },
  { minQuantity: 3000, percent: 7 },
  { minQuantity: 4000, percent: 6 },
];

export const DEFAULT_FOUR_COLOR_PRINT_TIERS: QuantityRateTier[] = [{ minQuantity: 1, ratePerBoxToman: 4500 }];

export const DEFAULT_SETTINGS: AppSettings = {
  boardTrimMm: DEFAULT_FORMULA_CONSTANTS.boardTrimMm,
  lidClearanceMm: DEFAULT_FORMULA_CONSTANTS.lidClearanceMm,
  coverTurnInMm: DEFAULT_FORMULA_CONSTANTS.coverTurnInMm,
  coverPaperGsm: 130,
  coverPaperPricePerGramToman: 550,
  cellophanePricePerCm2Toman: 4,
  boardWasteTiers: DEFAULT_COVER_WASTE_TIERS.map((tier) => ({ ...tier })),
  allowBoardRotation: true,
  coverWasteTiers: DEFAULT_COVER_WASTE_TIERS,
  fourColorZincPricePerPlateToman: 1_700_000,
  fourColorPrintTiers: DEFAULT_FOUR_COLOR_PRINT_TIERS,
  uvPricePerBoxToman: 4_500,
  uvMinimumQuantity: 1_000,
  uvStencilCostToman: 1_000_000,
  defaultProfitPercent: 0,
  defaultTaxPercent: 0,
  quoteValidityDays: 7,
  companyName: 'هیراد باکس',
  companyPhone: '',
  companyAddress: '',
  companyNationalId: '',
  companyNote: '',
  invoiceDetailEnabled: false,
  invoiceShowBoard: true,
  invoiceShowCoverPaper: true,
  invoiceShowCellophane: true,
  invoiceShowCoverWaste: true,
  invoiceShowServices: true,
  invoiceShowFourColorPrint: true,
  invoiceShowZinc: true,
  invoiceShowUvProduction: true,
  invoiceShowUvStencil: true,
  invoiceShowUvFilm: true,
  invoiceShowManualPrint: true,
  invoiceShowMold: true,
  invoiceShowAccessories: true,
  invoiceShowOther: true,
  invoiceShowProfit: false,
  invoiceShowDiscount: true,
  invoiceShowTax: true,
  // پیش‌فرض: هر ۵ پکیج فعال تا رفتار فعلی سیستم بدون تغییر بماند؛
  // ردیف‌های قدیمی پایگاه‌داده هم که این کلیدها را ندارند همین پیش‌فرض را می‌گیرند.
  packageBaseEnabled: true,
  packageCustomerEnabled: true,
  packageInvoiceEnabled: true,
  packageBusinessEnabled: true,
  packageProfessionalEnabled: true,
  contactFooterText: '© ۱۴۰۵ هیراد باکس — تمامی حقوق این وب‌سایت متعلق به علی شاهوندی، مدیر فروشگاه هیرادباکس است.',
  landingIntroText: 'مجموعه جعبه‌سازی هیراد از سال ۱۳۹۳ با هدف ارائه بسته‌بندی‌های باکیفیت و خلاقانه فعالیت خود را آغاز کرده و همواره در تلاش برای جلب رضایت مشتریان است.',
  makerCreditText: 'ساخته شده توسط SARMAD',
  makerTelegramUrl: 'https://t.me/sarmad_fallahzadeh',
  makerWhatsappUrl: 'https://wa.me/+989167347075',
  makerInstagramUrl: 'https://instagram.com/sarmad.fallahzadeh',
  makerWebsiteUrl: 'https://sarmadfallahzadeh.ir/',
  contactAddress: 'خیرآباد ورامین، خیابان بهرام مصیری، بعد از خط آهن، بعد از چهارراه سوم، اولین سوله سمت راست',
  contactPhone1: '09337777987',
  contactPhone2: '02136230270',
  contactPhone3: '09121255793',
  contactWhatsappUrl: '',
  contactInstagramUrl: 'hiradbox',
  contactTelegramUrl: 't.me/hiradbox',
  contactWebsiteUrl: '',
  updatedAt: new Date(0).toISOString(),
};

function num(raw: string | undefined, fallback: number): number {
  if (raw === undefined) return fallback;
  const value = Number(raw);
  return Number.isFinite(value) ? value : fallback;
}

function parseJsonArray(raw: string | undefined): unknown[] | null {
  if (raw === undefined) return null;
  try {
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

function parseWasteTiers(raw: string | undefined): QuantityPercentTier[] {
  const parsed = parseJsonArray(raw);
  if (!parsed) return DEFAULT_COVER_WASTE_TIERS.map((tier) => ({ ...tier }));
  const tiers = parsed
    .filter(
      (item): item is QuantityPercentTier =>
        typeof item === 'object' &&
        item !== null &&
        Number.isInteger((item as QuantityPercentTier).minQuantity) &&
        (item as QuantityPercentTier).minQuantity >= 1 &&
        Number.isFinite((item as QuantityPercentTier).percent) &&
        (item as QuantityPercentTier).percent >= 0 &&
        (item as QuantityPercentTier).percent <= 100,
    )
    .map((tier) => ({ minQuantity: tier.minQuantity, percent: tier.percent }))
    .sort((a, b) => a.minQuantity - b.minQuantity);
  if (
    tiers.length === 0 ||
    tiers[0]?.minQuantity !== 1 ||
    new Set(tiers.map((tier) => tier.minQuantity)).size !== tiers.length
  ) {
    return DEFAULT_COVER_WASTE_TIERS.map((tier) => ({ ...tier }));
  }
  return tiers;
}

function parsePrintTiers(raw: string | undefined): QuantityRateTier[] {
  const parsed = parseJsonArray(raw);
  if (!parsed) return DEFAULT_FOUR_COLOR_PRINT_TIERS.map((tier) => ({ ...tier }));
  const tiers = parsed
    .filter(
      (item): item is QuantityRateTier =>
        typeof item === 'object' &&
        item !== null &&
        Number.isInteger((item as QuantityRateTier).minQuantity) &&
        (item as QuantityRateTier).minQuantity >= 1 &&
        Number.isInteger((item as QuantityRateTier).ratePerBoxToman) &&
        (item as QuantityRateTier).ratePerBoxToman >= 0,
    )
    .map((tier) => ({ minQuantity: tier.minQuantity, ratePerBoxToman: tier.ratePerBoxToman }))
    .sort((a, b) => a.minQuantity - b.minQuantity);
  if (
    tiers.length === 0 ||
    tiers[0]?.minQuantity !== 1 ||
    new Set(tiers.map((tier) => tier.minQuantity)).size !== tiers.length
  ) {
    return DEFAULT_FOUR_COLOR_PRINT_TIERS.map((tier) => ({ ...tier }));
  }
  return tiers;
}

/**
 * پرچم‌های پکیج از ردیف‌ها با همان معنای پیش‌فرض «روشن بودن» وقتی کلید وجود ندارد،
 * و نرمال‌سازی وابستگی به‌ترتیب (ترکیبی نیازمند مشتری+فاکتور، حرفه‌ای نیازمند ترکیبی).
 */
function packageSettingsFromRows(get: (key: SettingKey) => string | undefined): Pick<
  AppSettings,
  'packageBaseEnabled' | 'packageCustomerEnabled' | 'packageInvoiceEnabled' | 'packageBusinessEnabled' | 'packageProfessionalEnabled'
> {
  const flag = (key: SettingKey, fallback: boolean) =>
    get(key) === undefined ? fallback : get(key) === '1' || get(key) === 'true';
  const flags = normalizePackageFlags({
    customer: flag('package_customer_enabled', true),
    invoice: flag('package_invoice_enabled', true),
    business: flag('package_business_enabled', true),
    professional: flag('package_professional_enabled', true),
  });
  return {
    packageBaseEnabled: flags.base,
    packageCustomerEnabled: flags.customer,
    packageInvoiceEnabled: flags.invoice,
    packageBusinessEnabled: flags.business,
    packageProfessionalEnabled: flags.professional,
  };
}

/**
 * مقادیر تماسِ هنگام تست با اطلاعات شخصی توسعه‌دهنده ذخیره شده بود (مثلاً اینستاگرام/تلگرام/وب‌سایت
 * شخصی و شماره موبایل شخصی)؛ روی سایت کارفرما نباید با مشخصات هیراد قاطی شوند. اگر مقدار ذخیره‌شده
 * نشانه آن داده تستی را داشته باشد، پیش‌فرض کارفرما برگردانده می‌شود تا بدون SQL پاک شود؛
 * مالک بعداً از تنظیمات هرچه بخواهد ذخیره می‌کند.
 */
function contactValue(stored: string | undefined, fallback: string): string {
  if (stored === undefined) return fallback;
  const lowered = stored.toLowerCase();
  if (lowered.includes('sarmad') || lowered.includes('fallahzadeh') || lowered.includes('9167347075')) {
    return fallback;
  }
  return stored;
}

export function settingsFromRows(rows: { key: string; value: string; updated_at: string }[]): AppSettings {
  const map = new Map(rows.map((row) => [row.key, row]));
  const get = (key: SettingKey) => map.get(key)?.value;
  const updatedAt = rows.reduce((latest, row) => (row.updated_at > latest ? row.updated_at : latest), DEFAULT_SETTINGS.updatedAt);
  return {
    boardTrimMm: num(get('board_trim_mm'), DEFAULT_SETTINGS.boardTrimMm),
    lidClearanceMm: num(get('lid_clearance_mm'), DEFAULT_SETTINGS.lidClearanceMm),
    coverTurnInMm: num(get('cover_turn_in_mm'), DEFAULT_SETTINGS.coverTurnInMm),
    coverPaperGsm: num(get('cover_paper_gsm'), DEFAULT_SETTINGS.coverPaperGsm),
    coverPaperPricePerGramToman: num(
      get('cover_paper_price_per_gram_toman'),
      DEFAULT_SETTINGS.coverPaperPricePerGramToman,
    ),
    cellophanePricePerCm2Toman: num(
      get('cellophane_price_per_cm2_toman'),
      DEFAULT_SETTINGS.cellophanePricePerCm2Toman,
    ),
    boardWasteTiers: get('board_waste_tiers') === undefined
      ? parseWasteTiers(get('cover_waste_tiers'))
      : parseWasteTiers(get('board_waste_tiers')),
    allowBoardRotation: get('allow_board_rotation') === undefined
      ? DEFAULT_SETTINGS.allowBoardRotation
      : get('allow_board_rotation') === '1' || get('allow_board_rotation') === 'true',
    coverWasteTiers: parseWasteTiers(get('cover_waste_tiers')),
    fourColorZincPricePerPlateToman: num(
      get('four_color_zinc_price_per_plate_toman'),
      DEFAULT_SETTINGS.fourColorZincPricePerPlateToman,
    ),
    fourColorPrintTiers: parsePrintTiers(get('four_color_print_tiers')),
    uvPricePerBoxToman: num(get('uv_price_per_box_toman'), DEFAULT_SETTINGS.uvPricePerBoxToman),
    uvMinimumQuantity: num(get('uv_minimum_quantity'), DEFAULT_SETTINGS.uvMinimumQuantity),
    uvStencilCostToman: num(get('uv_stencil_cost_toman'), DEFAULT_SETTINGS.uvStencilCostToman),
    defaultProfitPercent: num(get('default_profit_percent'), DEFAULT_SETTINGS.defaultProfitPercent),
    defaultTaxPercent: num(get('default_tax_percent'), DEFAULT_SETTINGS.defaultTaxPercent),
    quoteValidityDays: num(get('quote_validity_days'), DEFAULT_SETTINGS.quoteValidityDays),
    companyName: get('company_name') ?? DEFAULT_SETTINGS.companyName,
    companyPhone: get('company_phone') ?? DEFAULT_SETTINGS.companyPhone,
    companyAddress: get('company_address') ?? DEFAULT_SETTINGS.companyAddress,
    companyNationalId: get('company_national_id') ?? DEFAULT_SETTINGS.companyNationalId,
    companyNote: get('company_note') ?? DEFAULT_SETTINGS.companyNote,
    // جمله قدیمی پیش‌فرض دکمه تماس («ارتباط با هیرادباکس») و متن تستی شخصی،
    // با جمله کپی‌رایت جایگزین می‌شوند تا نیازی به SQL نباشد.
    contactFooterText: (() => {
      const stored = get('contact_footer_text');
      return stored === 'ارتباط با هیرادباکس'
        ? DEFAULT_SETTINGS.contactFooterText
        : contactValue(stored, DEFAULT_SETTINGS.contactFooterText);
    })(),
    landingIntroText: contactValue(get('landing_intro_text'), DEFAULT_SETTINGS.landingIntroText),
    // فیلدهای سازنده عمداً بدون پاک‌سازی مقادیر شخصی خوانده می‌شوند؛ این‌ها لینک‌های خود سازنده‌اند.
    makerCreditText: get('maker_credit_text') ?? DEFAULT_SETTINGS.makerCreditText,
    makerTelegramUrl: get('maker_telegram_url') ?? DEFAULT_SETTINGS.makerTelegramUrl,
    makerWhatsappUrl: get('maker_whatsapp_url') ?? DEFAULT_SETTINGS.makerWhatsappUrl,
    makerInstagramUrl: get('maker_instagram_url') ?? DEFAULT_SETTINGS.makerInstagramUrl,
    makerWebsiteUrl: get('maker_website_url') ?? DEFAULT_SETTINGS.makerWebsiteUrl,
    contactAddress: contactValue(get('contact_address'), DEFAULT_SETTINGS.contactAddress),
    contactPhone1: contactValue(get('contact_phone_1'), DEFAULT_SETTINGS.contactPhone1),
    contactPhone2: contactValue(get('contact_phone_2'), DEFAULT_SETTINGS.contactPhone2),
    contactPhone3: contactValue(get('contact_phone_3'), DEFAULT_SETTINGS.contactPhone3),
    contactWhatsappUrl: contactValue(get('contact_whatsapp_url'), DEFAULT_SETTINGS.contactWhatsappUrl),
    contactInstagramUrl: contactValue(get('contact_instagram_url'), DEFAULT_SETTINGS.contactInstagramUrl),
    contactTelegramUrl: contactValue(get('contact_telegram_url'), DEFAULT_SETTINGS.contactTelegramUrl),
    contactWebsiteUrl: contactValue(get('contact_website_url'), DEFAULT_SETTINGS.contactWebsiteUrl),
    invoiceDetailEnabled: get('invoice_detail_enabled') === '1' || get('invoice_detail_enabled') === 'true',
    invoiceShowBoard: get('invoice_show_board') === undefined ? DEFAULT_SETTINGS.invoiceShowBoard : get('invoice_show_board') === '1' || get('invoice_show_board') === 'true',
    invoiceShowCoverPaper: get('invoice_show_cover_paper') === undefined ? DEFAULT_SETTINGS.invoiceShowCoverPaper : get('invoice_show_cover_paper') === '1' || get('invoice_show_cover_paper') === 'true',
    invoiceShowCellophane: get('invoice_show_cellophane') === undefined ? DEFAULT_SETTINGS.invoiceShowCellophane : get('invoice_show_cellophane') === '1' || get('invoice_show_cellophane') === 'true',
    invoiceShowCoverWaste: get('invoice_show_cover_waste') === undefined ? DEFAULT_SETTINGS.invoiceShowCoverWaste : get('invoice_show_cover_waste') === '1' || get('invoice_show_cover_waste') === 'true',
    invoiceShowServices: get('invoice_show_services') === undefined ? DEFAULT_SETTINGS.invoiceShowServices : get('invoice_show_services') === '1' || get('invoice_show_services') === 'true',
    invoiceShowFourColorPrint: get('invoice_show_four_color_print') === undefined ? DEFAULT_SETTINGS.invoiceShowFourColorPrint : get('invoice_show_four_color_print') === '1' || get('invoice_show_four_color_print') === 'true',
    invoiceShowZinc: get('invoice_show_zinc') === undefined ? DEFAULT_SETTINGS.invoiceShowZinc : get('invoice_show_zinc') === '1' || get('invoice_show_zinc') === 'true',
    invoiceShowUvProduction: get('invoice_show_uv_production') === undefined ? DEFAULT_SETTINGS.invoiceShowUvProduction : get('invoice_show_uv_production') === '1' || get('invoice_show_uv_production') === 'true',
    invoiceShowUvStencil: get('invoice_show_uv_stencil') === undefined ? DEFAULT_SETTINGS.invoiceShowUvStencil : get('invoice_show_uv_stencil') === '1' || get('invoice_show_uv_stencil') === 'true',
    invoiceShowUvFilm: get('invoice_show_uv_film') === undefined ? DEFAULT_SETTINGS.invoiceShowUvFilm : get('invoice_show_uv_film') === '1' || get('invoice_show_uv_film') === 'true',
    invoiceShowManualPrint: get('invoice_show_manual_print') === undefined ? DEFAULT_SETTINGS.invoiceShowManualPrint : get('invoice_show_manual_print') === '1' || get('invoice_show_manual_print') === 'true',
    invoiceShowMold: get('invoice_show_mold') === undefined ? DEFAULT_SETTINGS.invoiceShowMold : get('invoice_show_mold') === '1' || get('invoice_show_mold') === 'true',
    invoiceShowAccessories: get('invoice_show_accessories') === undefined ? DEFAULT_SETTINGS.invoiceShowAccessories : get('invoice_show_accessories') === '1' || get('invoice_show_accessories') === 'true',
    invoiceShowOther: get('invoice_show_other') === undefined ? DEFAULT_SETTINGS.invoiceShowOther : get('invoice_show_other') === '1' || get('invoice_show_other') === 'true',
    invoiceShowProfit: get('invoice_show_profit') === '1' || get('invoice_show_profit') === 'true',
    invoiceShowDiscount: get('invoice_show_discount') === undefined ? DEFAULT_SETTINGS.invoiceShowDiscount : get('invoice_show_discount') === '1' || get('invoice_show_discount') === 'true',
    invoiceShowTax: get('invoice_show_tax') === undefined ? DEFAULT_SETTINGS.invoiceShowTax : get('invoice_show_tax') === '1' || get('invoice_show_tax') === 'true',
    ...packageSettingsFromRows(get),
    updatedAt,
  };
}

export async function loadSettings(db: D1Database): Promise<AppSettings> {
  const result = await db
    .prepare('SELECT key, value, updated_at FROM app_settings')
    .all<{ key: string; value: string; updated_at: string }>();
  return settingsFromRows(result.results ?? []);
}

export function settingsToRowValues(settings: AppSettings): Record<SettingKey, string> {
  return {
    board_trim_mm: String(settings.boardTrimMm),
    lid_clearance_mm: String(settings.lidClearanceMm),
    cover_turn_in_mm: String(settings.coverTurnInMm),
    cover_paper_gsm: String(settings.coverPaperGsm),
    cover_paper_price_per_gram_toman: String(settings.coverPaperPricePerGramToman),
    cellophane_price_per_cm2_toman: String(settings.cellophanePricePerCm2Toman),
    board_waste_tiers: JSON.stringify(settings.boardWasteTiers),
    allow_board_rotation: settings.allowBoardRotation ? '1' : '0',
    cover_waste_tiers: JSON.stringify(settings.coverWasteTiers),
    four_color_zinc_price_per_plate_toman: String(settings.fourColorZincPricePerPlateToman),
    four_color_print_tiers: JSON.stringify(settings.fourColorPrintTiers),
    uv_price_per_box_toman: String(settings.uvPricePerBoxToman),
    uv_minimum_quantity: String(settings.uvMinimumQuantity),
    uv_stencil_cost_toman: String(settings.uvStencilCostToman),
    default_profit_percent: String(settings.defaultProfitPercent),
    default_tax_percent: String(settings.defaultTaxPercent),
    quote_validity_days: String(settings.quoteValidityDays),
    company_name: settings.companyName,
    company_phone: settings.companyPhone,
    company_address: settings.companyAddress,
    company_national_id: settings.companyNationalId,
    company_note: settings.companyNote,
    contact_footer_text: settings.contactFooterText,
    landing_intro_text: settings.landingIntroText,
    maker_credit_text: settings.makerCreditText,
    maker_telegram_url: settings.makerTelegramUrl,
    maker_whatsapp_url: settings.makerWhatsappUrl,
    maker_instagram_url: settings.makerInstagramUrl,
    maker_website_url: settings.makerWebsiteUrl,
    contact_address: settings.contactAddress,
    contact_phone_1: settings.contactPhone1,
    contact_phone_2: settings.contactPhone2,
    contact_phone_3: settings.contactPhone3,
    contact_whatsapp_url: settings.contactWhatsappUrl,
    contact_instagram_url: settings.contactInstagramUrl,
    contact_telegram_url: settings.contactTelegramUrl,
    contact_website_url: settings.contactWebsiteUrl,
    invoice_detail_enabled: settings.invoiceDetailEnabled ? '1' : '0',
    invoice_show_board: settings.invoiceShowBoard ? '1' : '0',
    invoice_show_cover_paper: settings.invoiceShowCoverPaper ? '1' : '0',
    invoice_show_cellophane: settings.invoiceShowCellophane ? '1' : '0',
    invoice_show_cover_waste: settings.invoiceShowCoverWaste ? '1' : '0',
    invoice_show_services: settings.invoiceShowServices ? '1' : '0',
    invoice_show_four_color_print: settings.invoiceShowFourColorPrint ? '1' : '0',
    invoice_show_zinc: settings.invoiceShowZinc ? '1' : '0',
    invoice_show_uv_production: settings.invoiceShowUvProduction ? '1' : '0',
    invoice_show_uv_stencil: settings.invoiceShowUvStencil ? '1' : '0',
    invoice_show_uv_film: settings.invoiceShowUvFilm ? '1' : '0',
    invoice_show_manual_print: settings.invoiceShowManualPrint ? '1' : '0',
    invoice_show_mold: settings.invoiceShowMold ? '1' : '0',
    invoice_show_accessories: settings.invoiceShowAccessories ? '1' : '0',
    invoice_show_other: settings.invoiceShowOther ? '1' : '0',
    invoice_show_profit: settings.invoiceShowProfit ? '1' : '0',
    invoice_show_discount: settings.invoiceShowDiscount ? '1' : '0',
    invoice_show_tax: settings.invoiceShowTax ? '1' : '0',
    package_base_enabled: '1',
    package_customer_enabled: settings.packageCustomerEnabled ? '1' : '0',
    package_invoice_enabled: settings.packageInvoiceEnabled ? '1' : '0',
    package_business_enabled: settings.packageBusinessEnabled ? '1' : '0',
    package_professional_enabled: settings.packageProfessionalEnabled ? '1' : '0',
  };
}

/** ثابت‌های فرمول به شکل مورد انتظار موتور محاسبه */
export function formulaConstantsFromSettings(settings: AppSettings) {
  return {
    boardTrimMm: settings.boardTrimMm,
    lidClearanceMm: settings.lidClearanceMm,
    coverTurnInMm: settings.coverTurnInMm,
  };
}
