<?php
/**
 * تنظیمات برنامه — پورت کامل src/worker/lib/settings.ts
 * خواندن از app_settings با fallback به پیش‌فرض‌ها، تبدیل ردیف/مقادیر، ثابت‌های فرمول.
 */
declare(strict_types=1);

namespace HiradBox\Support;

use HiradBox\Db;

final class Settings
{
    public const KEYS = [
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
    ];

    public const LABELS = [
        'board_trim_mm' => 'حاشیه برش مقوا (BOARD_TRIM)',
        'lid_clearance_mm' => 'لقی درب (LID_CLEARANCE)',
        'cover_turn_in_mm' => 'تا خوردگی روکش (COVER_TURN_IN)',
        'cover_paper_gsm' => 'گرماژ کاغذ گلاسه',
        'cover_paper_price_per_gram_toman' => 'نرخ هر گرم کاغذ گلاسه',
        'cellophane_price_per_cm2_toman' => 'نرخ سلفون هر سانتی‌متر مربع',
        'board_waste_tiers' => 'پلکان پرت مقوا',
        'allow_board_rotation' => 'اجازه چرخش ۹۰ درجه مقوا',
        'cover_waste_tiers' => 'پلکان پرت روکش',
        'four_color_zinc_price_per_plate_toman' => 'قیمت هر زینک چهاررنگ',
        'four_color_print_tiers' => 'پلکان نرخ چاپ چهاررنگ',
        'uv_price_per_box_toman' => 'نرخ UV به‌ازای هر جعبه',
        'uv_minimum_quantity' => 'حداقل تیراژ UV',
        'uv_stencil_cost_toman' => 'هزینه شابلون UV',
        'default_profit_percent' => 'درصد سود پیش‌فرض',
        'default_tax_percent' => 'درصد مالیات پیش‌فرض',
        'quote_validity_days' => 'مدت اعتبار پیش‌فاکتور (روز)',
        'company_name' => 'نام شرکت',
        'company_phone' => 'تلفن شرکت',
        'company_address' => 'آدرس شرکت',
        'company_national_id' => 'شناسه ملی',
        'company_note' => 'توضیح سربرگ',
        'invoice_detail_enabled' => 'نمایش جزئیات هزینه در پیش‌فاکتور مشتری',
        'invoice_show_board' => 'مقوا',
        'invoice_show_cover_paper' => 'کاغذ روکش',
        'invoice_show_cellophane' => 'سلفون',
        'invoice_show_cover_waste' => 'پرت کاغذ و سلفون',
        'invoice_show_services' => 'خدمات و اجرت دستی',
        'invoice_show_four_color_print' => 'چاپ چهاررنگ (تیراژی)',
        'invoice_show_zinc' => 'چهار زینک چاپ',
        'invoice_show_uv_production' => 'چاپ UV (تیراژی)',
        'invoice_show_uv_stencil' => 'شابلون UV',
        'invoice_show_uv_film' => 'فیلم UV (مبلغ دستی سفارش)',
        'invoice_show_manual_print' => 'چاپ/سلفون دستی اضافی',
        'invoice_show_mold' => 'قالب',
        'invoice_show_accessories' => 'متعلقات دستی',
        'invoice_show_other' => 'سایر هزینه‌ها',
        'invoice_show_profit' => 'سود (درصدی)',
        'invoice_show_discount' => 'تخفیف',
        'invoice_show_tax' => 'مالیات',
        'package_base_enabled' => 'پکیج پایه ـ استعلام قیمت',
        'package_customer_enabled' => 'پکیج مشتری ـ پرونده و سابقه',
        'package_invoice_enabled' => 'پکیج فاکتور ـ خروجی چاپی',
        'package_business_enabled' => 'پکیج کسب‌وکار ـ ترکیبی',
        'package_professional_enabled' => 'پکیج کارگاهی ـ حرفه‌ای',
        'contact_footer_text' => 'جمله بالای راه‌های ارتباطی',
        'landing_intro_text' => 'متن معرفی پایین صفحه اول',
        'maker_credit_text' => 'متن سازنده (ساخته شده توسط)',
        'maker_telegram_url' => 'تلگرام سازنده',
        'maker_whatsapp_url' => 'واتساپ سازنده',
        'maker_instagram_url' => 'اینستاگرام سازنده',
        'maker_website_url' => 'وب‌سایت سازنده',
        'contact_address' => 'آدرس مجموعه',
        'contact_phone_1' => 'تلفن ۱',
        'contact_phone_2' => 'تلفن ۲',
        'contact_phone_3' => 'تلفن ۳',
        'contact_whatsapp_url' => 'لینک واتساپ',
        'contact_instagram_url' => 'لینک اینستاگرام',
        'contact_telegram_url' => 'لینک تلگرام',
        'contact_website_url' => 'لینک وب‌سایت',
    ];

    public const DEFAULT_WASTE_TIERS = [
        ['minQuantity' => 1, 'percent' => 15],
        ['minQuantity' => 2000, 'percent' => 8],
        ['minQuantity' => 3000, 'percent' => 7],
        ['minQuantity' => 4000, 'percent' => 6],
    ];

    public const DEFAULT_PRINT_TIERS = [
        ['minQuantity' => 1, 'ratePerBoxToman' => 0],
    ];

    public static function defaults(): array
    {
        return [
            'boardTrimMm' => 15.0,
            'lidClearanceMm' => 5.0,
            'coverTurnInMm' => 31.0,
            'coverPaperGsm' => 130.0,
            'coverPaperPricePerGramToman' => 550.0,
            'cellophanePricePerCm2Toman' => 4.0,
            'boardWasteTiers' => self::DEFAULT_WASTE_TIERS,
            'allowBoardRotation' => true,
            'coverWasteTiers' => self::DEFAULT_WASTE_TIERS,
            'fourColorZincPricePerPlateToman' => 1000000.0,
            'fourColorPrintTiers' => self::DEFAULT_PRINT_TIERS,
            'uvPricePerBoxToman' => 4500.0,
            'uvMinimumQuantity' => 1000.0,
            'uvStencilCostToman' => 1000000.0,
            'defaultProfitPercent' => 0.0,
            'defaultTaxPercent' => 0.0,
            'quoteValidityDays' => 7.0,
            'companyName' => 'هیراد باکس',
            'companyPhone' => '',
            'companyAddress' => '',
            'companyNationalId' => '',
            'companyNote' => '',
            'invoiceDetailEnabled' => false,
            'invoiceShowBoard' => true,
            'invoiceShowCoverPaper' => true,
            'invoiceShowCellophane' => true,
            'invoiceShowCoverWaste' => true,
            'invoiceShowServices' => true,
            'invoiceShowFourColorPrint' => true,
            'invoiceShowZinc' => true,
            'invoiceShowUvProduction' => true,
            'invoiceShowUvStencil' => true,
            'invoiceShowUvFilm' => true,
            'invoiceShowManualPrint' => true,
            'invoiceShowMold' => true,
            'invoiceShowAccessories' => true,
            'invoiceShowOther' => true,
            'invoiceShowProfit' => false,
            'invoiceShowDiscount' => true,
            'invoiceShowTax' => true,
            'packageBaseEnabled' => true,
            'packageCustomerEnabled' => true,
            'packageInvoiceEnabled' => true,
            'packageBusinessEnabled' => true,
            'packageProfessionalEnabled' => true,
            'contactFooterText' => '© ۱۴۰۵ هیراد باکس — تمامی حقوق این وب‌سایت متعلق به علی شاهوندی، مدیر فروشگاه هیرادباکس است.',
            'landingIntroText' => 'مجموعه جعبه‌سازی هیراد از سال ۱۳۹۳ با هدف ارائه بسته‌بندی‌های باکیفیت و خلاقانه فعالیت خود را آغاز کرده و همواره در تلاش برای جلب رضایت مشتریان است.',
            'makerCreditText' => 'ساخته شده توسط SARMAD',
            'makerTelegramUrl' => 'https://t.me/sarmad_fallahzadeh',
            'makerWhatsappUrl' => 'https://wa.me/+989167347075',
            'makerInstagramUrl' => 'https://instagram.com/sarmad.fallahzadeh',
            'makerWebsiteUrl' => 'https://sarmadfallahzadeh.ir/',
            'contactAddress' => 'خیرآباد ورامین، خیابان بهرام مصیری، بعد از خط آهن، بعد از چهارراه سوم، اولین سوله سمت راست',
            'contactPhone1' => '09337777987',
            'contactPhone2' => '02136230270',
            'contactPhone3' => '09121255793',
            'contactWhatsappUrl' => '',
            'contactInstagramUrl' => 'hiradbox',
            'contactTelegramUrl' => 't.me/hiradbox',
            'contactWebsiteUrl' => '',
            'updatedAt' => '1970-01-01T00:00:00.000Z',
        ];
    }

    private static function num(mixed $raw, float $fallback): float
    {
        if ($raw === null || $raw === '') {
            // Number(undefined) در منبع: فقط absence
            if ($raw === null) {
                return $fallback;
            }
        }
        $value = is_numeric($raw) ? (float) $raw : NAN;
        return is_finite($value) ? $value : $fallback;
    }

    /** @return list<array<string,mixed>>|null */
    private static function parseJsonArray(mixed $raw): ?array
    {
        if ($raw === null || $raw === '') {
            return null;
        }
        $value = json_decode((string) $raw, true);
        return is_array($value) ? $value : null;
    }

    private static function parseWasteTiers(mixed $raw): array
    {
        $parsed = self::parseJsonArray($raw);
        if ($parsed === null) {
            return self::DEFAULT_WASTE_TIERS;
        }
        $tiers = [];
        foreach ($parsed as $item) {
            if (!is_array($item)) {
                continue;
            }
            $min = $item['minQuantity'] ?? null;
            $percent = $item['percent'] ?? null;
            if (!is_int($min) || $min < 1 || !is_numeric($percent) || !is_finite((float) $percent) || $percent < 0 || $percent > 100) {
                continue;
            }
            $tiers[] = ['minQuantity' => $min, 'percent' => $percent];
        }
        usort($tiers, static fn (array $a, array $b): int => $a['minQuantity'] <=> $b['minQuantity']);
        $mins = array_map(static fn (array $t) => $t['minQuantity'], $tiers);
        if ($tiers === [] || $tiers[0]['minQuantity'] !== 1 || count(array_unique($mins)) !== count($mins)) {
            return self::DEFAULT_WASTE_TIERS;
        }
        return $tiers;
    }

    private static function parsePrintTiers(mixed $raw): array
    {
        $parsed = self::parseJsonArray($raw);
        if ($parsed === null) {
            return self::DEFAULT_PRINT_TIERS;
        }
        $tiers = [];
        foreach ($parsed as $item) {
            if (!is_array($item)) {
                continue;
            }
            $min = $item['minQuantity'] ?? null;
            $rate = $item['ratePerBoxToman'] ?? null;
            if (!is_int($min) || $min < 1 || !is_int($rate) || $rate < 0) {
                continue;
            }
            $tiers[] = ['minQuantity' => $min, 'ratePerBoxToman' => $rate];
        }
        usort($tiers, static fn (array $a, array $b): int => $a['minQuantity'] <=> $b['minQuantity']);
        $mins = array_map(static fn (array $t) => $t['minQuantity'], $tiers);
        if ($tiers === [] || $tiers[0]['minQuantity'] !== 1 || count(array_unique($mins)) !== count($mins)) {
            return self::DEFAULT_PRINT_TIERS;
        }
        return $tiers;
    }

    /**
     * مقادیر تماسِ هنگام تست با اطلاعات شخصی توسعه‌دهنده ذخیره شده بود؛ روی سایت کارفرما نباید با
     * مشخصات هیراد قاطی شوند. اگر مقدار ذخیره‌شده نشانه آن داده تستی را داشته باشد، پیش‌فرض کارفرما
     * برگردانده می‌شود تا بدون SQL پاک شود (مثل TS).
     */
    private static function contactValue(?string $stored, string $fallback): string
    {
        if ($stored === null) {
            return $fallback;
        }
        $lowered = strtolower($stored);
        if (str_contains($lowered, 'sarmad') || str_contains($lowered, 'fallahzadeh') || str_contains($lowered, '9167347075')) {
            return $fallback;
        }
        return $stored;
    }

    /** جمله قدیمی پیش‌فرض («ارتباط با هیرادباکس») و متن تستی شخصی با جمله کپی‌رایت جایگزین می‌شوند؛ بدون نیاز به SQL. */
    private static function contactFooterDefault(?string $stored, string $fallback): string
    {
        if ($stored === 'ارتباط با هیرادباکس') {
            return $fallback;
        }
        return self::contactValue($stored, $fallback);
    }

    /** پرچم یک کلید پکیج با پیش‌فرض «روشن» وقتی ردیف وجود ندارد (مثل TS). */
    private static function packageFlag(callable $get, string $key): bool
    {
        $raw = $get($key);
        return $raw === null ? true : in_array($raw, ['1', 'true'], true);
    }

    /** نرمال‌سازی به‌ترتیب در خواندن: ترکیبی نیازمند مشتری+فاکتور است. */
    private static function packageBusiness(callable $get): bool
    {
        return self::packageFlag($get, 'package_customer_enabled')
            && self::packageFlag($get, 'package_invoice_enabled')
            && self::packageFlag($get, 'package_business_enabled');
    }

    /** حرفه‌ای نیازمند ترکیبی است. */
    private static function packageProfessional(callable $get): bool
    {
        return self::packageBusiness($get) && self::packageFlag($get, 'package_professional_enabled');
    }

    /** @param list<array{key:string,value:string,updated_at:string}> $rows */
    public static function fromRows(array $rows): array
    {
        $map = [];
        foreach ($rows as $row) {
            $map[$row['key']] = $row;
        }
        $get = static fn (string $key): ?string => $map[$key]['value'] ?? null;
        $defaults = self::defaults();
        $updatedAt = $defaults['updatedAt'];
        foreach ($rows as $row) {
            if (isset($row['updated_at']) && $row['updated_at'] > $updatedAt) {
                $updatedAt = $row['updated_at'];
            }
        }
        return [
            'boardTrimMm' => self::num($get('board_trim_mm'), $defaults['boardTrimMm']),
            'lidClearanceMm' => self::num($get('lid_clearance_mm'), $defaults['lidClearanceMm']),
            'coverTurnInMm' => self::num($get('cover_turn_in_mm'), $defaults['coverTurnInMm']),
            'coverPaperGsm' => self::num($get('cover_paper_gsm'), $defaults['coverPaperGsm']),
            'coverPaperPricePerGramToman' => self::num($get('cover_paper_price_per_gram_toman'), $defaults['coverPaperPricePerGramToman']),
            'cellophanePricePerCm2Toman' => self::num($get('cellophane_price_per_cm2_toman'), $defaults['cellophanePricePerCm2Toman']),
            'boardWasteTiers' => self::parseWasteTiers($get('board_waste_tiers') ?? $get('cover_waste_tiers')),
            'allowBoardRotation' => $get('allow_board_rotation') === null ? $defaults['allowBoardRotation'] : in_array($get('allow_board_rotation'), ['1', 'true'], true),
            'coverWasteTiers' => self::parseWasteTiers($get('cover_waste_tiers')),
            'fourColorZincPricePerPlateToman' => self::num($get('four_color_zinc_price_per_plate_toman'), $defaults['fourColorZincPricePerPlateToman']),
            'fourColorPrintTiers' => self::parsePrintTiers($get('four_color_print_tiers')),
            'uvPricePerBoxToman' => self::num($get('uv_price_per_box_toman'), $defaults['uvPricePerBoxToman']),
            'uvMinimumQuantity' => self::num($get('uv_minimum_quantity'), $defaults['uvMinimumQuantity']),
            'uvStencilCostToman' => self::num($get('uv_stencil_cost_toman'), $defaults['uvStencilCostToman']),
            'defaultProfitPercent' => self::num($get('default_profit_percent'), $defaults['defaultProfitPercent']),
            'defaultTaxPercent' => self::num($get('default_tax_percent'), $defaults['defaultTaxPercent']),
            'quoteValidityDays' => self::num($get('quote_validity_days'), $defaults['quoteValidityDays']),
            'companyName' => $get('company_name') ?? $defaults['companyName'],
            'companyPhone' => $get('company_phone') ?? $defaults['companyPhone'],
            'companyAddress' => $get('company_address') ?? $defaults['companyAddress'],
            'companyNationalId' => $get('company_national_id') ?? $defaults['companyNationalId'],
            'companyNote' => $get('company_note') ?? $defaults['companyNote'],
            'contactFooterText' => self::contactFooterDefault($get('contact_footer_text'), $defaults['contactFooterText']),
            'landingIntroText' => self::contactValue($get('landing_intro_text'), $defaults['landingIntroText']),
            // فیلدهای سازنده عمداً بدون پاک‌سازی مقادیر شخصی خوانده می‌شوند؛ این‌ها لینک‌های خود سازنده‌اند.
            'makerCreditText' => $get('maker_credit_text') ?? $defaults['makerCreditText'],
            'makerTelegramUrl' => $get('maker_telegram_url') ?? $defaults['makerTelegramUrl'],
            'makerWhatsappUrl' => $get('maker_whatsapp_url') ?? $defaults['makerWhatsappUrl'],
            'makerInstagramUrl' => $get('maker_instagram_url') ?? $defaults['makerInstagramUrl'],
            'makerWebsiteUrl' => $get('maker_website_url') ?? $defaults['makerWebsiteUrl'],
            'contactAddress' => self::contactValue($get('contact_address'), $defaults['contactAddress']),
            'contactPhone1' => self::contactValue($get('contact_phone_1'), $defaults['contactPhone1']),
            'contactPhone2' => self::contactValue($get('contact_phone_2'), $defaults['contactPhone2']),
            'contactPhone3' => self::contactValue($get('contact_phone_3'), $defaults['contactPhone3']),
            'contactWhatsappUrl' => self::contactValue($get('contact_whatsapp_url'), $defaults['contactWhatsappUrl']),
            'contactInstagramUrl' => self::contactValue($get('contact_instagram_url'), $defaults['contactInstagramUrl']),
            'contactTelegramUrl' => self::contactValue($get('contact_telegram_url'), $defaults['contactTelegramUrl']),
            'contactWebsiteUrl' => self::contactValue($get('contact_website_url'), $defaults['contactWebsiteUrl']),
            'invoiceDetailEnabled' => in_array($get('invoice_detail_enabled'), ['1', 'true'], true),
            'invoiceShowBoard' => $get('invoice_show_board') === null ? $defaults['invoiceShowBoard'] : in_array($get('invoice_show_board'), ['1', 'true'], true),
            'invoiceShowCoverPaper' => $get('invoice_show_cover_paper') === null ? $defaults['invoiceShowCoverPaper'] : in_array($get('invoice_show_cover_paper'), ['1', 'true'], true),
            'invoiceShowCellophane' => $get('invoice_show_cellophane') === null ? $defaults['invoiceShowCellophane'] : in_array($get('invoice_show_cellophane'), ['1', 'true'], true),
            'invoiceShowCoverWaste' => $get('invoice_show_cover_waste') === null ? $defaults['invoiceShowCoverWaste'] : in_array($get('invoice_show_cover_waste'), ['1', 'true'], true),
            'invoiceShowServices' => $get('invoice_show_services') === null ? $defaults['invoiceShowServices'] : in_array($get('invoice_show_services'), ['1', 'true'], true),
            'invoiceShowFourColorPrint' => $get('invoice_show_four_color_print') === null ? $defaults['invoiceShowFourColorPrint'] : in_array($get('invoice_show_four_color_print'), ['1', 'true'], true),
            'invoiceShowZinc' => $get('invoice_show_zinc') === null ? $defaults['invoiceShowZinc'] : in_array($get('invoice_show_zinc'), ['1', 'true'], true),
            'invoiceShowUvProduction' => $get('invoice_show_uv_production') === null ? $defaults['invoiceShowUvProduction'] : in_array($get('invoice_show_uv_production'), ['1', 'true'], true),
            'invoiceShowUvStencil' => $get('invoice_show_uv_stencil') === null ? $defaults['invoiceShowUvStencil'] : in_array($get('invoice_show_uv_stencil'), ['1', 'true'], true),
            'invoiceShowUvFilm' => $get('invoice_show_uv_film') === null ? $defaults['invoiceShowUvFilm'] : in_array($get('invoice_show_uv_film'), ['1', 'true'], true),
            'invoiceShowManualPrint' => $get('invoice_show_manual_print') === null ? $defaults['invoiceShowManualPrint'] : in_array($get('invoice_show_manual_print'), ['1', 'true'], true),
            'invoiceShowMold' => $get('invoice_show_mold') === null ? $defaults['invoiceShowMold'] : in_array($get('invoice_show_mold'), ['1', 'true'], true),
            'invoiceShowAccessories' => $get('invoice_show_accessories') === null ? $defaults['invoiceShowAccessories'] : in_array($get('invoice_show_accessories'), ['1', 'true'], true),
            'invoiceShowOther' => $get('invoice_show_other') === null ? $defaults['invoiceShowOther'] : in_array($get('invoice_show_other'), ['1', 'true'], true),
            'invoiceShowProfit' => in_array($get('invoice_show_profit'), ['1', 'true'], true),
            'invoiceShowDiscount' => $get('invoice_show_discount') === null ? $defaults['invoiceShowDiscount'] : in_array($get('invoice_show_discount'), ['1', 'true'], true),
            'invoiceShowTax' => $get('invoice_show_tax') === null ? $defaults['invoiceShowTax'] : in_array($get('invoice_show_tax'), ['1', 'true'], true),
            'packageBaseEnabled' => true,
            'packageCustomerEnabled' => $get('package_customer_enabled') === null ? true : in_array($get('package_customer_enabled'), ['1', 'true'], true),
            'packageInvoiceEnabled' => $get('package_invoice_enabled') === null ? true : in_array($get('package_invoice_enabled'), ['1', 'true'], true),
            'packageBusinessEnabled' => self::packageBusiness($get),
            'packageProfessionalEnabled' => self::packageProfessional($get),
            'updatedAt' => $updatedAt,
        ];
    }

    public static function load(Db $db): array
    {
        $rows = $db->all('SELECT `key`, value, updated_at FROM app_settings');
        return self::fromRows($rows);
    }

    /** @return array<string,string> */
    public static function toRowValues(array $settings): array
    {
        $jsonFlags = JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES;
        return [
            'board_trim_mm' => self::jsString($settings['boardTrimMm']),
            'lid_clearance_mm' => self::jsString($settings['lidClearanceMm']),
            'cover_turn_in_mm' => self::jsString($settings['coverTurnInMm']),
            'cover_paper_gsm' => self::jsString($settings['coverPaperGsm']),
            'cover_paper_price_per_gram_toman' => self::jsString($settings['coverPaperPricePerGramToman']),
            'cellophane_price_per_cm2_toman' => self::jsString($settings['cellophanePricePerCm2Toman']),
            'board_waste_tiers' => (string) json_encode($settings['boardWasteTiers'], $jsonFlags),
            'allow_board_rotation' => $settings['allowBoardRotation'] ? '1' : '0',
            'cover_waste_tiers' => (string) json_encode($settings['coverWasteTiers'], $jsonFlags),
            'four_color_zinc_price_per_plate_toman' => self::jsString($settings['fourColorZincPricePerPlateToman']),
            'four_color_print_tiers' => (string) json_encode($settings['fourColorPrintTiers'], $jsonFlags),
            'uv_price_per_box_toman' => self::jsString($settings['uvPricePerBoxToman']),
            'uv_minimum_quantity' => self::jsString($settings['uvMinimumQuantity']),
            'uv_stencil_cost_toman' => self::jsString($settings['uvStencilCostToman']),
            'default_profit_percent' => self::jsString($settings['defaultProfitPercent']),
            'default_tax_percent' => self::jsString($settings['defaultTaxPercent']),
            'quote_validity_days' => self::jsString($settings['quoteValidityDays']),
            'company_name' => (string) $settings['companyName'],
            'company_phone' => (string) $settings['companyPhone'],
            'company_address' => (string) $settings['companyAddress'],
            'company_national_id' => (string) $settings['companyNationalId'],
            'company_note' => (string) $settings['companyNote'],
            'contact_footer_text' => (string) ($settings['contactFooterText'] ?? ''),
            'landing_intro_text' => (string) ($settings['landingIntroText'] ?? ''),
            'maker_credit_text' => (string) ($settings['makerCreditText'] ?? ''),
            'maker_telegram_url' => (string) ($settings['makerTelegramUrl'] ?? ''),
            'maker_whatsapp_url' => (string) ($settings['makerWhatsappUrl'] ?? ''),
            'maker_instagram_url' => (string) ($settings['makerInstagramUrl'] ?? ''),
            'maker_website_url' => (string) ($settings['makerWebsiteUrl'] ?? ''),
            'contact_address' => (string) ($settings['contactAddress'] ?? ''),
            'contact_phone_1' => (string) ($settings['contactPhone1'] ?? ''),
            'contact_phone_2' => (string) ($settings['contactPhone2'] ?? ''),
            'contact_phone_3' => (string) ($settings['contactPhone3'] ?? ''),
            'contact_whatsapp_url' => (string) ($settings['contactWhatsappUrl'] ?? ''),
            'contact_instagram_url' => (string) ($settings['contactInstagramUrl'] ?? ''),
            'contact_telegram_url' => (string) ($settings['contactTelegramUrl'] ?? ''),
            'contact_website_url' => (string) ($settings['contactWebsiteUrl'] ?? ''),
            'invoice_detail_enabled' => ($settings['invoiceDetailEnabled'] ?? false) ? '1' : '0',
            'invoice_show_board' => ($settings['invoiceShowBoard'] ?? false) ? '1' : '0',
            'invoice_show_cover_paper' => ($settings['invoiceShowCoverPaper'] ?? false) ? '1' : '0',
            'invoice_show_cellophane' => ($settings['invoiceShowCellophane'] ?? false) ? '1' : '0',
            'invoice_show_cover_waste' => ($settings['invoiceShowCoverWaste'] ?? false) ? '1' : '0',
            'invoice_show_services' => ($settings['invoiceShowServices'] ?? false) ? '1' : '0',
            'invoice_show_four_color_print' => ($settings['invoiceShowFourColorPrint'] ?? false) ? '1' : '0',
            'invoice_show_zinc' => ($settings['invoiceShowZinc'] ?? false) ? '1' : '0',
            'invoice_show_uv_production' => ($settings['invoiceShowUvProduction'] ?? false) ? '1' : '0',
            'invoice_show_uv_stencil' => ($settings['invoiceShowUvStencil'] ?? false) ? '1' : '0',
            'invoice_show_uv_film' => ($settings['invoiceShowUvFilm'] ?? false) ? '1' : '0',
            'invoice_show_manual_print' => ($settings['invoiceShowManualPrint'] ?? false) ? '1' : '0',
            'invoice_show_mold' => ($settings['invoiceShowMold'] ?? false) ? '1' : '0',
            'invoice_show_accessories' => ($settings['invoiceShowAccessories'] ?? false) ? '1' : '0',
            'invoice_show_other' => ($settings['invoiceShowOther'] ?? false) ? '1' : '0',
            'invoice_show_profit' => ($settings['invoiceShowProfit'] ?? false) ? '1' : '0',
            'invoice_show_discount' => ($settings['invoiceShowDiscount'] ?? false) ? '1' : '0',
            'invoice_show_tax' => ($settings['invoiceShowTax'] ?? false) ? '1' : '0',
            'package_base_enabled' => '1',
            'package_customer_enabled' => ($settings['packageCustomerEnabled'] ?? true) ? '1' : '0',
            'package_invoice_enabled' => ($settings['packageInvoiceEnabled'] ?? true) ? '1' : '0',
            'package_business_enabled' => ($settings['packageBusinessEnabled'] ?? false) ? '1' : '0',
            'package_professional_enabled' => ($settings['packageProfessionalEnabled'] ?? false) ? '1' : '0',
        ];
    }

    /** String(x) در JS برای اعداد */
    private static function jsString(float|int $n): string
    {
        if (floor((float) $n) === (float) $n && abs((float) $n) < 1e21) {
            return (string) (int) $n;
        }
        // عدد اعشاری: like String(0.1) = '0.1'
        $s = (string) $n;
        return $s;
    }

    /** ثابت‌های فرمول به شکل مورد انتظار موتور محاسبه */
    public static function formulaConstants(array $settings): array
    {
        return [
            'boardTrimMm' => $settings['boardTrimMm'],
            'lidClearanceMm' => $settings['lidClearanceMm'],
            'coverTurnInMm' => $settings['coverTurnInMm'],
        ];
    }
}
