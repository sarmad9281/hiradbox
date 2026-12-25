<?php
/**
 * پورت کامل routes/settings.ts — خواندن (با مخفی‌سازی هزینه‌های مدیریتی) و
 * ذخیرهٔ همهٔ کلیدها با audit تغییرات.
 */
declare(strict_types=1);

namespace HiradBox\Routes;

use HiradBox\App;
use HiradBox\AppError;
use HiradBox\Db;
use HiradBox\Http\Request;
use HiradBox\Http\Response;
use HiradBox\Http\Router;
use HiradBox\Security\Access;
use HiradBox\Support\Permissions;
use HiradBox\Support\Settings;
use HiradBox\Support\Util;
use HiradBox\Support\Validation;

final class SettingsRoutes
{
    public static function register(Router $router): void
    {
        $router->get('/api/settings', static fn (App $a, Request $r, array $p) => self::get($a));
        $router->put('/api/settings', static fn (App $a, Request $r, array $p) => self::put($a, $r));
        // اطلاعات صفحه اول عمومی بدون ورود (معادل api.get('/public/site-info') در منبع)
        $router->get('/api/public/site-info', static fn (App $a, Request $r, array $p) => self::publicSiteInfo($a));
    }

    private static function publicSiteInfo(App $app): Response
    {
        $settings = Settings::load($app->db);
        return Response::json(['ok' => true, 'data' => [
            'footerText' => $settings['contactFooterText'],
            'introText' => $settings['landingIntroText'],
            'makerCreditText' => $settings['makerCreditText'],
            'makerTelegramUrl' => $settings['makerTelegramUrl'],
            'makerWhatsappUrl' => $settings['makerWhatsappUrl'],
            'makerInstagramUrl' => $settings['makerInstagramUrl'],
            'makerWebsiteUrl' => $settings['makerWebsiteUrl'],
            'address' => $settings['contactAddress'],
            'phone1' => $settings['contactPhone1'],
            'phone2' => $settings['contactPhone2'],
            'phone3' => $settings['contactPhone3'],
            'whatsappUrl' => $settings['contactWhatsappUrl'],
            'instagramUrl' => $settings['contactInstagramUrl'],
            'telegramUrl' => $settings['contactTelegramUrl'],
            'websiteUrl' => $settings['contactWebsiteUrl'],
        ]]);
    }

    private static function get(App $app): Response
    {
        $data = Settings::load($app->db);
        $user = ($app->authContext['user']) ?? [];
        $canViewPricing = Permissions::has($user, 'view_workshop_analysis') || Permissions::has($user, 'manage_settings');
        if ($canViewPricing) {
            return Response::json(['ok' => true, 'data' => $data]);
        }

        // فرم استعلام به پیش‌فرض‌ها و آستانه‌های عملیاتی نیاز دارد، نه هزینه‌های واحد مدیریتی
        $masked = $data;
        $masked['coverPaperGsm'] = 0;
        $masked['coverPaperPricePerGramToman'] = 0;
        $masked['cellophanePricePerCm2Toman'] = 0;
        $masked['fourColorZincPricePerPlateToman'] = 0;
        $masked['fourColorPrintTiers'] = array_map(
            static fn (array $tier): array => ['minQuantity' => $tier['minQuantity'], 'ratePerBoxToman' => 0],
            $data['fourColorPrintTiers'],
        );
        $masked['uvPricePerBoxToman'] = 0;
        $masked['uvStencilCostToman'] = 0;
        return Response::json(['ok' => true, 'data' => $masked]);
    }

    private static function put(App $app, Request $request): Response
    {
        $auth = $app->authContext ?? [];
        if (($auth['user']['role'] ?? '') !== 'admin') {
            throw AppError::forbidden('تغییر تنظیمات پایه فقط برای مدیر مجاز است.');
        }

        $body = Util::parseBody($request->json());
        $previous = Settings::load($app->db);
        $v = new Validation($body);
        $boardTrim = $v->number('boardTrimMm', 'حاشیه برش مقوا', ['required' => true, 'min' => 0, 'max' => 200]);
        $lidClearance = $v->number('lidClearanceMm', 'لقی درب', ['required' => true, 'min' => 0, 'max' => 200]);
        $coverTurnIn = $v->number('coverTurnInMm', 'تا خوردگی روکش', ['required' => true, 'min' => 0, 'max' => 500]);
        $coverPaperGsm = $v->number('coverPaperGsm', 'گرماژ کاغذ گلاسه', ['required' => true, 'min' => 1, 'max' => 1000]);
        $coverPaperPricePerGram = $v->number('coverPaperPricePerGramToman', 'نرخ هر گرم کاغذ گلاسه', ['required' => true, 'min' => 0, 'max' => 1000000000]);
        $cellophanePricePerCm2 = $v->number('cellophanePricePerCm2Toman', 'نرخ سلفون هر سانتی‌متر مربع', ['required' => true, 'min' => 0, 'max' => 1000000]);
        $boardWasteTiers = self::parseWasteTiers($v, $body['boardWasteTiers'] ?? $previous['boardWasteTiers'], 'boardWasteTiers');
        $allowBoardRotation = $v->boolean('allowBoardRotation', ['required' => true]);
        $coverWasteTiers = self::parseWasteTiers($v, $body['coverWasteTiers'] ?? null, 'coverWasteTiers');
        $fourColorZincPrice = $v->number('fourColorZincPricePerPlateToman', 'قیمت هر زینک چهاررنگ', ['required' => true, 'min' => 0, 'max' => 1000000000, 'integer' => true]);
        $fourColorPrintTiers = self::parseFourColorTiers($v, $body['fourColorPrintTiers'] ?? null);
        $uvPricePerBox = $v->number('uvPricePerBoxToman', 'نرخ UV به‌ازای هر جعبه', ['required' => true, 'min' => 0, 'max' => 1000000000, 'integer' => true]);
        $uvMinimumQuantity = $v->number('uvMinimumQuantity', 'حداقل تیراژ UV', ['required' => true, 'min' => 1, 'max' => 1000000, 'integer' => true]);
        $uvStencilCost = $v->number('uvStencilCostToman', 'هزینه شابلون UV', ['required' => true, 'min' => 0, 'max' => 1000000000, 'integer' => true]);
        $profit = $v->number('defaultProfitPercent', 'درصد سود پیش‌فرض', ['required' => true, 'min' => 0, 'max' => 1000]);
        $tax = $v->number('defaultTaxPercent', 'درصد مالیات پیش‌فرض', ['required' => true, 'min' => 0, 'max' => 100]);
        $validity = $v->number('quoteValidityDays', 'مدت اعتبار پیش‌فاکتور', ['required' => true, 'min' => 1, 'max' => 365, 'integer' => true]);
        $companyName = $v->string('companyName', 'نام شرکت', ['required' => true, 'min' => 2, 'max' => 150]);
        $companyPhone = $v->string('companyPhone', 'تلفن شرکت', ['max' => 60]);
        $companyAddress = $v->string('companyAddress', 'آدرس شرکت', ['max' => 300]);
        $companyNationalId = $v->string('companyNationalId', 'شناسه ملی', ['max' => 40]);
        $companyNote = $v->string('companyNote', 'توضیح سربرگ', ['max' => 500]);
        // راه‌های ارتباطی صفحه اول: فقط حساب اصلی؛ وجود کلید در بدنه یعنی مقدار جدید (حتی خالی).
        $contactField = static function (string $field, string $label, string $previousValue, int $max) use ($v, $body, $auth): string {
            if (($auth['user']['isPrimary'] ?? false) !== true) {
                return $previousValue;
            }
            if (!array_key_exists($field, $body)) {
                return $previousValue;
            }
            return $v->string($field, $label, ['max' => $max]) ?? '';
        };
        $contactFooterText = $contactField('contactFooterText', 'جمله بالای راه‌های ارتباطی', $previous['contactFooterText'], 300);
        $landingIntroText = $contactField('landingIntroText', 'متن معرفی پایین صفحه اول', $previous['landingIntroText'], 600);
        $makerCreditText = $contactField('makerCreditText', 'متن سازنده (ساخته شده توسط)', $previous['makerCreditText'], 120);
        $makerTelegramUrl = $contactField('makerTelegramUrl', 'لینک تلگرام سازنده', $previous['makerTelegramUrl'], 400);
        $makerWhatsappUrl = $contactField('makerWhatsappUrl', 'لینک واتساپ سازنده', $previous['makerWhatsappUrl'], 400);
        $makerInstagramUrl = $contactField('makerInstagramUrl', 'لینک اینستاگرام سازنده', $previous['makerInstagramUrl'], 400);
        $makerWebsiteUrl = $contactField('makerWebsiteUrl', 'لینک وب‌سایت سازنده', $previous['makerWebsiteUrl'], 400);
        $contactAddress = $contactField('contactAddress', 'آدرس مجموعه', $previous['contactAddress'], 400);
        $contactPhone1 = $contactField('contactPhone1', 'تلفن ۱', $previous['contactPhone1'], 40);
        $contactPhone2 = $contactField('contactPhone2', 'تلفن ۲', $previous['contactPhone2'], 40);
        $contactPhone3 = $contactField('contactPhone3', 'تلفن ۳', $previous['contactPhone3'], 40);
        $contactWhatsappUrl = $contactField('contactWhatsappUrl', 'لینک واتساپ', $previous['contactWhatsappUrl'], 400);
        $contactInstagramUrl = $contactField('contactInstagramUrl', 'لینک اینستاگرام', $previous['contactInstagramUrl'], 400);
        $contactTelegramUrl = $contactField('contactTelegramUrl', 'لینک تلگرام', $previous['contactTelegramUrl'], 400);
        $contactWebsiteUrl = $contactField('contactWebsiteUrl', 'لینک وب‌سایت', $previous['contactWebsiteUrl'], 400);
        $invoiceDetailEnabled = $v->boolean('invoiceDetailEnabled') ?? $previous['invoiceDetailEnabled'];
        $invoiceShowBoard = $v->boolean('invoiceShowBoard') ?? $previous['invoiceShowBoard'];
        $invoiceShowCoverPaper = $v->boolean('invoiceShowCoverPaper') ?? $previous['invoiceShowCoverPaper'];
        $invoiceShowCellophane = $v->boolean('invoiceShowCellophane') ?? $previous['invoiceShowCellophane'];
        $invoiceShowCoverWaste = $v->boolean('invoiceShowCoverWaste') ?? $previous['invoiceShowCoverWaste'];
        $invoiceShowServices = $v->boolean('invoiceShowServices') ?? $previous['invoiceShowServices'];
        $invoiceShowFourColorPrint = $v->boolean('invoiceShowFourColorPrint') ?? $previous['invoiceShowFourColorPrint'];
        $invoiceShowZinc = $v->boolean('invoiceShowZinc') ?? $previous['invoiceShowZinc'];
        $invoiceShowUvProduction = $v->boolean('invoiceShowUvProduction') ?? $previous['invoiceShowUvProduction'];
        $invoiceShowUvStencil = $v->boolean('invoiceShowUvStencil') ?? $previous['invoiceShowUvStencil'];
        $invoiceShowUvFilm = $v->boolean('invoiceShowUvFilm') ?? $previous['invoiceShowUvFilm'];
        $invoiceShowManualPrint = $v->boolean('invoiceShowManualPrint') ?? $previous['invoiceShowManualPrint'];
        $invoiceShowMold = $v->boolean('invoiceShowMold') ?? $previous['invoiceShowMold'];
        $invoiceShowAccessories = $v->boolean('invoiceShowAccessories') ?? $previous['invoiceShowAccessories'];
        $invoiceShowOther = $v->boolean('invoiceShowOther') ?? $previous['invoiceShowOther'];
        $invoiceShowProfit = $v->boolean('invoiceShowProfit') ?? $previous['invoiceShowProfit'];
        $invoiceShowDiscount = $v->boolean('invoiceShowDiscount') ?? $previous['invoiceShowDiscount'];
        $invoiceShowTax = $v->boolean('invoiceShowTax') ?? $previous['invoiceShowTax'];
        // پکیج‌ها فقط توسط حساب اصلی تغییر می‌کنند و به‌ترتیب نرمال می‌شوند (مثل routes/settings.ts).
        $isPrimary = ($auth['user']['isPrimary'] ?? false) === true;
        $pkgCustomer = $isPrimary ? ($v->boolean('packageCustomerEnabled') ?? $previous['packageCustomerEnabled']) : $previous['packageCustomerEnabled'];
        $pkgInvoice = $isPrimary ? ($v->boolean('packageInvoiceEnabled') ?? $previous['packageInvoiceEnabled']) : $previous['packageInvoiceEnabled'];
        $pkgBusiness = $isPrimary ? ($v->boolean('packageBusinessEnabled') ?? $previous['packageBusinessEnabled']) : $previous['packageBusinessEnabled'];
        $pkgProfessional = $isPrimary ? ($v->boolean('packageProfessionalEnabled') ?? $previous['packageProfessionalEnabled']) : $previous['packageProfessionalEnabled'];
        $pkgBusiness = $pkgCustomer && $pkgInvoice && $pkgBusiness;
        $pkgProfessional = $pkgBusiness && $pkgProfessional;
        $v->throwIfInvalid();

        $next = [
            'boardTrimMm' => $boardTrim,
            'lidClearanceMm' => $lidClearance,
            'coverTurnInMm' => $coverTurnIn,
            'coverPaperGsm' => $coverPaperGsm,
            'coverPaperPricePerGramToman' => $coverPaperPricePerGram,
            'cellophanePricePerCm2Toman' => $cellophanePricePerCm2,
            'boardWasteTiers' => $boardWasteTiers,
            'allowBoardRotation' => $allowBoardRotation,
            'coverWasteTiers' => $coverWasteTiers,
            'fourColorZincPricePerPlateToman' => $fourColorZincPrice,
            'fourColorPrintTiers' => $fourColorPrintTiers,
            'uvPricePerBoxToman' => $uvPricePerBox,
            'uvMinimumQuantity' => $uvMinimumQuantity,
            'uvStencilCostToman' => $uvStencilCost,
            'defaultProfitPercent' => $profit,
            'defaultTaxPercent' => $tax,
            'quoteValidityDays' => (float) round((float) $validity),
            'companyName' => $companyName,
            'companyPhone' => $companyPhone ?? '',
            'companyAddress' => $companyAddress ?? '',
            'companyNationalId' => $companyNationalId ?? '',
            'companyNote' => $companyNote ?? '',
            'contactFooterText' => $contactFooterText,
            'landingIntroText' => $landingIntroText,
            'makerCreditText' => $makerCreditText,
            'makerTelegramUrl' => $makerTelegramUrl,
            'makerWhatsappUrl' => $makerWhatsappUrl,
            'makerInstagramUrl' => $makerInstagramUrl,
            'makerWebsiteUrl' => $makerWebsiteUrl,
            'contactAddress' => $contactAddress,
            'contactPhone1' => $contactPhone1,
            'contactPhone2' => $contactPhone2,
            'contactPhone3' => $contactPhone3,
            'contactWhatsappUrl' => $contactWhatsappUrl,
            'contactInstagramUrl' => $contactInstagramUrl,
            'contactTelegramUrl' => $contactTelegramUrl,
            'contactWebsiteUrl' => $contactWebsiteUrl,
            'invoiceDetailEnabled' => $invoiceDetailEnabled,
            'invoiceShowBoard' => $invoiceShowBoard,
            'invoiceShowCoverPaper' => $invoiceShowCoverPaper,
            'invoiceShowCellophane' => $invoiceShowCellophane,
            'invoiceShowCoverWaste' => $invoiceShowCoverWaste,
            'invoiceShowServices' => $invoiceShowServices,
            'invoiceShowFourColorPrint' => $invoiceShowFourColorPrint,
            'invoiceShowZinc' => $invoiceShowZinc,
            'invoiceShowUvProduction' => $invoiceShowUvProduction,
            'invoiceShowUvStencil' => $invoiceShowUvStencil,
            'invoiceShowUvFilm' => $invoiceShowUvFilm,
            'invoiceShowManualPrint' => $invoiceShowManualPrint,
            'invoiceShowMold' => $invoiceShowMold,
            'invoiceShowAccessories' => $invoiceShowAccessories,
            'invoiceShowOther' => $invoiceShowOther,
            'invoiceShowProfit' => $invoiceShowProfit,
            'invoiceShowDiscount' => $invoiceShowDiscount,
            'invoiceShowTax' => $invoiceShowTax,
            'packageBaseEnabled' => true,
            'packageCustomerEnabled' => $pkgCustomer,
            'packageInvoiceEnabled' => $pkgInvoice,
            'packageBusinessEnabled' => $pkgBusiness,
            'packageProfessionalEnabled' => $pkgProfessional,
            'updatedAt' => Util::nowIso(),
        ];

        $values = Settings::toRowValues($next);
        $timestamp = Util::nowIso();

        $app->db->tx(static function (Db $tx) use ($values, $timestamp, $auth): void {
            foreach (Settings::KEYS as $key) {
                $tx->run(
                    'INSERT INTO app_settings (`key`, value, updated_at, updated_by) VALUES (?, ?, ?, ?)
                     ON DUPLICATE KEY UPDATE value = VALUES(value), updated_at = VALUES(updated_at), updated_by = VALUES(updated_by)',
                    [$key, $values[$key], $timestamp, $auth['user']['id']],
                );
            }
        });

        $changes = [];
        $previousValues = Settings::toRowValues($previous);
        foreach (Settings::KEYS as $key) {
            if ($previousValues[$key] !== $values[$key]) {
                $changes[Settings::LABELS[$key]] = ['from' => $previousValues[$key], 'to' => $values[$key]];
            }
        }
        if ($changes !== []) {
            Db::writeAudit($app->db, [
                'actorId' => $auth['user']['id'],
                'actorName' => $auth['user']['fullName'],
                'action' => 'settings.update',
                'entityType' => 'app_settings',
                'entityId' => null,
                'details' => $changes,
            ]);
        }

        return Response::json(['ok' => true, 'data' => Settings::load($app->db)]);
    }

    /** پلکان خرابی — با fail از Validator (مثل منبع v.fail) */
    private static function parseWasteTiers(Validation $v, mixed $raw, string $field = 'coverWasteTiers'): array
    {
        if (!is_array($raw) || $raw === [] || count($raw) > 20) {
            $v->failPublic($field, 'پلکان خرابی باید فهرستی با ۱ تا ۲۰ بازه باشد.');
            return Settings::DEFAULT_WASTE_TIERS;
        }
        $tiers = [];
        foreach (array_values($raw) as $index => $item) {
            $rowNo = $index + 1;
            if (!is_array($item) || array_is_list($item)) {
                $v->failPublic($field, "ردیف {$rowNo} پلکان خرابی معتبر نیست.");
                continue;
            }
            $min = $item['minQuantity'] ?? null;
            $percent = $item['percent'] ?? null;
            $minOk = is_int($min) && $min >= 1 && $min <= 1000000;
            $percentOk = is_int($percent) || is_float($percent);
            $percentOk = $percentOk && is_finite((float) $percent) && $percent >= 0 && $percent <= 100;
            if (!$minOk) {
                $v->failPublic($field, "حداقل تیراژ ردیف {$rowNo} باید عدد صحیح بین ۱ تا ۱٬۰۰۰٬۰۰۰ باشد.");
            }
            if (!$percentOk) {
                $v->failPublic($field, "درصد خرابی ردیف {$rowNo} باید بین صفر تا ۱۰۰ باشد.");
            }
            if ($minOk && $percentOk) {
                $tiers[] = ['minQuantity' => $min, 'percent' => $percent];
            }
        }
        usort($tiers, static fn (array $a, array $b): int => $a['minQuantity'] <=> $b['minQuantity']);
        if (($tiers[0]['minQuantity'] ?? null) !== 1) {
            $v->failPublic($field, 'اولین بازه خرابی باید از تیراژ ۱ شروع شود.');
        }
        $mins = array_map(static fn (array $t) => $t['minQuantity'], $tiers);
        if (count(array_unique($mins)) !== count($mins)) {
            $v->failPublic($field, 'حداقل تیراژ در پلکان خرابی نباید تکراری باشد.');
        }
        return $tiers;
    }

    private static function parseFourColorTiers(Validation $v, mixed $raw): array
    {
        if (!is_array($raw) || $raw === [] || count($raw) > 20) {
            $v->failPublic('fourColorPrintTiers', 'پلکان چاپ چهاررنگ باید فهرستی با ۱ تا ۲۰ بازه باشد.');
            return Settings::DEFAULT_PRINT_TIERS;
        }
        $tiers = [];
        foreach (array_values($raw) as $index => $item) {
            $rowNo = $index + 1;
            if (!is_array($item) || array_is_list($item)) {
                $v->failPublic('fourColorPrintTiers', "ردیف {$rowNo} پلکان چاپ معتبر نیست.");
                continue;
            }
            $min = $item['minQuantity'] ?? null;
            $rate = $item['ratePerBoxToman'] ?? null;
            $minOk = is_int($min) && $min >= 1 && $min <= 1000000;
            $rateOk = is_int($rate) && $rate >= 0 && $rate <= 1000000000;
            if (!$minOk) {
                $v->failPublic('fourColorPrintTiers', "حداقل تیراژ ردیف {$rowNo} باید عدد صحیح بین ۱ تا ۱٬۰۰۰٬۰۰۰ باشد.");
            }
            if (!$rateOk) {
                $v->failPublic('fourColorPrintTiers', "نرخ هر جعبه در ردیف {$rowNo} باید عدد صحیح نامنفی باشد.");
            }
            if ($minOk && $rateOk) {
                $tiers[] = ['minQuantity' => $min, 'ratePerBoxToman' => $rate];
            }
        }
        usort($tiers, static fn (array $a, array $b): int => $a['minQuantity'] <=> $b['minQuantity']);
        if (($tiers[0]['minQuantity'] ?? null) !== 1) {
            $v->failPublic('fourColorPrintTiers', 'اولین بازه چاپ چهاررنگ باید از تیراژ ۱ شروع شود.');
        }
        $mins = array_map(static fn (array $t) => $t['minQuantity'], $tiers);
        if (count(array_unique($mins)) !== count($mins)) {
            $v->failPublic('fourColorPrintTiers', 'حداقل تیراژ در پلکان چاپ چهاررنگ نباید تکراری باشد.');
        }
        return $tiers;
    }
}
