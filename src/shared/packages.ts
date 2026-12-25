/**
 * پکیج‌های سیستم و قاعدهٔ فعال‌سازی به‌ترتیب.
 *
 * ترتیب جدول پکیج‌ها:
 * ۱ پایه ـ استعلام قیمت (زیربنا، همیشه فعال)
 * ۲ مشتری ـ پرونده و سابقه (پایه + پرونده مشتری)
 * ۳ فاکتور ـ خروجی چاپی (پایه + پیش‌فاکتور چاپی/PDF)
 * ۴ کسب‌وکار ـ ترکیبی (۱ تا ۳ با هم)
 * ۵ کارگاهی ـ حرفه‌ای (ترکیبی + گزارش کارگاهی، نقش کاربران و خروجی‌های اضافه)
 *
 * قاعده: پکیج بالاتر بدون پکیج‌های زیربنایی‌اش فعال نمی‌شود؛ روشن‌کردن
 * پکیج ۴، پکیج‌های ۲ و ۳ را خودکار فعال می‌کند و روشن‌کردن پکیج ۵،
 * کل زنجیره تا ۴ را فعال می‌کند. خاموش‌کردن هر پکیج، پکیج‌های وابسته‌اش را
 * هم خاموش می‌کند (این بخش در فرم تنظیمات اعمال می‌شود؛ این تابع فقط
 * نتیجهٔ نهایی ذخیره‌شده را به حالت سازگار نرمال می‌کند).
 */
export interface PackageFlags {
  base: boolean;
  customer: boolean;
  invoice: boolean;
  business: boolean;
  professional: boolean;
}

export interface PackageFlagsInput {
  customer?: boolean;
  invoice?: boolean;
  business?: boolean;
  professional?: boolean;
}

/** نرمال‌سازی پرچم‌ها: پایه همیشه فعال؛ ترکیبی نیازمند مشتری+فاکتور؛ حرفه‌ای نیازمند ترکیبی. */
export function normalizePackageFlags(input: PackageFlagsInput): PackageFlags {
  const customer = input.customer === true;
  const invoice = input.invoice === true;
  const business = customer && invoice && input.business === true;
  const professional = business && input.professional === true;
  return { base: true, customer, invoice, business, professional };
}

/** استخراج پرچم‌ها از تنظیمات کامل برنامه. */
export function packageFlagsFromSettings(settings: {
  packageCustomerEnabled?: boolean;
  packageInvoiceEnabled?: boolean;
  packageBusinessEnabled?: boolean;
  packageProfessionalEnabled?: boolean;
}): PackageFlags {
  return normalizePackageFlags({
    customer: settings.packageCustomerEnabled === true,
    invoice: settings.packageInvoiceEnabled === true,
    business: settings.packageBusinessEnabled === true,
    professional: settings.packageProfessionalEnabled === true,
  });
}
