import { useEffect, useState, type JSX } from 'react';
import { Link } from 'react-router-dom';
import { useApi } from '../lib/useApi';

interface SiteInfo {
  footerText: string;
  introText: string;
  makerCreditText: string;
  makerTelegramUrl: string;
  makerWhatsappUrl: string;
  makerInstagramUrl: string;
  makerWebsiteUrl: string;
  address: string;
  phone1: string;
  phone2: string;
  phone3: string;
  whatsappUrl: string;
  instagramUrl: string;
  telegramUrl: string;
  websiteUrl: string;
}

/** تا پاسخ تنظیمات عمومی نرسیده یا خطا رخ نداده است، متن پیش‌فرض نمایش داده می‌شود. */
const FALLBACK_INFO: SiteInfo = {
  footerText: '© ۱۴۰۵ هیراد باکس — تمامی حقوق این وب‌سایت متعلق به علی شاهوندی، مدیر فروشگاه هیرادباکس است.',
  introText: 'مجموعه جعبه‌سازی هیراد از سال ۱۳۹۳ با هدف ارائه بسته‌بندی‌های باکیفیت و خلاقانه فعالیت خود را آغاز کرده و همواره در تلاش برای جلب رضایت مشتریان است.',
  makerCreditText: 'ساخته شده توسط SARMAD',
  makerTelegramUrl: 'https://t.me/sarmad_fallahzadeh',
  makerWhatsappUrl: 'https://wa.me/+989167347075',
  makerInstagramUrl: 'https://instagram.com/sarmad.fallahzadeh',
  makerWebsiteUrl: 'https://sarmadfallahzadeh.ir/',
  address: 'خیرآباد ورامین، خیابان بهرام مصیری، بعد از خط آهن، بعد از چهارراه سوم، اولین سوله سمت راست',
  phone1: '09337777987',
  phone2: '02136230270',
  phone3: '09121255793',
  whatsappUrl: '',
  instagramUrl: 'hiradbox',
  telegramUrl: 't.me/hiradbox',
  websiteUrl: '',
};

type ChannelKind = 'whatsapp' | 'instagram' | 'telegram' | 'website';

/** لینکی که مالک بدون https یا به‌صورت نام کاربری وارد کرده هم قابل کلیک شود. */
function channelHref(kind: ChannelKind, url: string): string {
  const trimmed = url.trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  const clean = trimmed.replace(/^@/, '');
  if (kind === 'whatsapp') return `https://wa.me/${clean.replace(/[^0-9]/g, '')}`;
  if (kind === 'instagram') return `https://instagram.com/${clean.replace(/^instagram\.com\//i, '').split('/')[0]}`;
  if (kind === 'telegram') return `https://t.me/${clean.replace(/^t\.me\//i, '').split('/')[0]}`;
  return `https://${clean}`;
}

/** متن نمایشی هر راه ارتباطی (مثلاً نام کاربری اینستاگرام یا t.me/... تلگرام). */
function channelDisplay(kind: ChannelKind, url: string): string {
  const trimmed = url.trim().replace(/^https?:\/\//i, '').replace(/^www\./i, '');
  if (kind === 'instagram') return trimmed.replace(/^instagram\.com\//i, '').replace(/^@/, '').split('/')[0] ?? trimmed;
  if (kind === 'telegram') return `t.me/${trimmed.replace(/^t\.me\//i, '').replace(/^@/, '').split('/')[0]}`;
  return trimmed;
}

function LocationIcon() {
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" />
      <circle cx="12" cy="10" r="3" />
    </svg>
  );
}

function PhoneIcon() {
  return (
    <svg viewBox="0 0 24 24" width="23" height="23" fill="currentColor" aria-hidden="true">
      <path d="M6.62 10.79a15.05 15.05 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1.02-.24c1.12.37 2.33.57 3.56.57a1 1 0 0 1 1 1V20a1 1 0 0 1-1 1C10.4 21 3 13.6 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.23.2 2.44.57 3.56a1 1 0 0 1-.25 1.02l-2.2 2.21z" />
    </svg>
  );
}

function WhatsAppIcon() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true">
      <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38a9.9 9.9 0 0 0 4.74 1.21h.01c5.46 0 9.9-4.45 9.9-9.91 0-2.65-1.03-5.14-2.9-7.01A9.83 9.83 0 0 0 12.04 2zm0 18.03h-.01c-1.57 0-3.1-.42-4.44-1.22l-.32-.19-3.3.87.88-3.22-.2-.33a8.2 8.2 0 0 1-1.26-4.38c0-4.54 3.7-8.24 8.25-8.24a8.2 8.2 0 0 1 5.83 2.42 8.18 8.18 0 0 1 2.41 5.83c0 4.54-3.69 8.24-8.24 8.24zm4.53-6.17c-.25-.12-1.47-.72-1.69-.81-.23-.08-.39-.12-.56.13-.16.24-.64.8-.78.97-.14.16-.29.18-.54.06-.25-.13-1.05-.39-2-1.23-.73-.66-1.23-1.47-1.38-1.72-.14-.25-.01-.38.11-.51.11-.11.25-.29.37-.43.12-.15.16-.25.25-.41.08-.17.04-.31-.02-.43-.06-.13-.56-1.35-.77-1.84-.2-.48-.41-.42-.56-.43h-.48c-.17 0-.43.06-.66.31-.22.25-.86.85-.86 2.07 0 1.22.89 2.4 1.01 2.56.12.17 1.75 2.67 4.23 3.74.59.26 1.05.41 1.41.52.59.19 1.13.16 1.56.1.47-.07 1.47-.6 1.67-1.18.21-.58.21-1.07.14-1.18-.06-.1-.22-.16-.47-.28z" />
    </svg>
  );
}

function InstagramIcon() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <rect x="3" y="3" width="18" height="18" rx="5" />
      <circle cx="12" cy="12" r="4" />
      <circle cx="17.2" cy="6.8" r="0.6" fill="currentColor" stroke="none" />
    </svg>
  );
}

function TelegramIcon() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m22 2-7 20-4-9-9-4Z" />
      <path d="M22 2 11 13" />
    </svg>
  );
}

function WebsiteIcon() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18" />
      <path d="M12 3a15 15 0 0 1 0 18" />
      <path d="M12 3a15 15 0 0 0 0 18" />
    </svg>
  );
}





const FEATURES = [
  {
    icon: '🧮',
    title: 'محاسبه دقیق قیمت جعبه',
    text: 'ابعاد، تیراژ، مقوا، روکش، چاپ، UV و قالب؛ مبلغ نهایی و قیمت هر جعبه در چند ثانیه، بدون اکسل و حساب دستی.',
  },
  {
    icon: '🧾',
    title: 'پیش‌فاکتور مشتری',
    text: 'برگه‌ای تمیز و آماده چاپ یا PDF برای ارسال به مشتری، بدون اینکه ریز هزینه‌های داخلی دیده شود.',
  },
  {
    icon: '📐',
    title: 'تحلیل کارگاه',
    text: 'شیت‌بندی مقوا و روکش، نقشه برش و ریز هزینه‌ها؛ فقط برای افراد مجاز داخل کارگاه.',
  },
  {
    icon: '👥',
    title: 'مشتری و سوابق سفارش',
    text: 'پرونده مشتری و تاریخچه استعلام‌هایش؛ سفارش تکراری با یک کپی، سریع و بدون خطای تایپ دوباره ساخته می‌شود.',
  },
];

/**
 * صفحه اول عمومی سایت؛ هر کس بدون ورود بیاید اول این صفحه معرفی هیرادباکس را می‌بیند.
 * پایین صفحه فقط مشخصات کارفرما نمایش داده می‌شود: متن معرفی، جمله کپی‌رایت بالای
 * راه‌های ارتباطی و خود راه‌های ارتباطی. ستون «دسترسی سریع» و دکمه وجود ندارد.
 */
export default function LandingPage() {
  const { data } = useApi<SiteInfo>('/public/site-info');
  const info = data ?? FALLBACK_INFO;

  const channels: { kind: ChannelKind; label: string; url: string; Icon: () => JSX.Element }[] = [
    { kind: 'whatsapp' as ChannelKind, label: 'واتساپ', url: info.whatsappUrl, Icon: WhatsAppIcon },
    { kind: 'instagram' as ChannelKind, label: 'اینستاگرام', url: info.instagramUrl, Icon: InstagramIcon },
    { kind: 'telegram' as ChannelKind, label: 'تلگرام', url: info.telegramUrl, Icon: TelegramIcon },
    { kind: 'website' as ChannelKind, label: 'وب‌سایت', url: info.websiteUrl, Icon: WebsiteIcon },
  ].filter((channel) => channel.url.trim() !== '');
  const phones = [info.phone1, info.phone2, info.phone3].map((phone) => phone.trim()).filter(Boolean);
  const [makerOpen, setMakerOpen] = useState(false);
  // بستن پنل سازنده با Escape و قفل اسکرول پشت مودال
  useEffect(() => {
    if (!makerOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMakerOpen(false);
    };
    document.addEventListener('keydown', onKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [makerOpen]);
  const makerChannels: { kind: ChannelKind; label: string; url: string; Icon: () => JSX.Element }[] = [
    { kind: 'telegram' as ChannelKind, label: 'تلگرام', url: info.makerTelegramUrl ?? '', Icon: TelegramIcon },
    { kind: 'whatsapp' as ChannelKind, label: 'واتساپ', url: info.makerWhatsappUrl ?? '', Icon: WhatsAppIcon },
    { kind: 'instagram' as ChannelKind, label: 'اینستاگرام', url: info.makerInstagramUrl ?? '', Icon: InstagramIcon },
    { kind: 'website' as ChannelKind, label: 'وب‌سایت', url: info.makerWebsiteUrl ?? '', Icon: WebsiteIcon },
  ].filter((channel) => channel.url.trim() !== '');

  return (
    <div className="landing">
      <div className="landing__bg" aria-hidden="true">
        <span className="landing__orb landing__orb--1" />
        <span className="landing__orb landing__orb--2" />
        <span className="landing__orb landing__orb--3" />
        <span className="landing__grid" />
      </div>

      <header className="landing__topbar">
        <div className="landing__brand">
          <span className="landing__logo" aria-hidden="true">هـ</span>
          <span>هیراد باکس</span>
        </div>
        <Link to="/login" className="landing__login">ورود</Link>
      </header>

      <main className="landing__main">
        <section className="landing__hero">
          <div className="landing__hero-text">
            <span className="landing__eyebrow">سامانه استعلام و پیش‌فاکتور جعبه‌های مقوایی</span>
            <h1 className="landing__title">هیراد باکس</h1>
            <p className="landing__lead">
              قیمت هر سفارش را دقیق و در چند ثانیه حساب کنید؛ پیش‌فاکتور تمیز برای مشتری بسازید و
              ریز هزینه و نقشه اجرای کار را فقط به کارگاه نشان دهید — همه در یک سیستم یکدست.
            </p>
            <div className="landing__cta">
              <Link to="/login" className="landing__btn landing__btn--primary">ورود به سامانه</Link>
              <a href="#landing-features" className="landing__btn landing__btn--ghost">دیدن امکانات</a>
            </div>
          </div>

          <div className="landing__cube-wrap" aria-hidden="true">
            <div className="landing-cube">
              <span className="landing-cube__face landing-cube__face--front">
                <strong>هیراد</strong>
                <small>جعبه دوتکه</small>
              </span>
              <span className="landing-cube__face landing-cube__face--back" />
              <span className="landing-cube__face landing-cube__face--right" />
              <span className="landing-cube__face landing-cube__face--left" />
              <span className="landing-cube__face landing-cube__face--top" />
              <span className="landing-cube__face landing-cube__face--bottom" />
            </div>
            <div className="landing-cube__shadow" />
            <span className="landing-chip landing-chip--1">پیش‌فاکتور مشتری</span>
            <span className="landing-chip landing-chip--2">تحلیل کارگاه</span>
            <span className="landing-chip landing-chip--3">قیمت دقیق هر جعبه</span>
          </div>
        </section>

        <section id="landing-features" className="landing__features" aria-label="امکانات سیستم">
          {FEATURES.map((feature) => (
            <article className="landing-glass-card" key={feature.title}>
              <span className="landing-glass-card__icon" aria-hidden="true">{feature.icon}</span>
              <h2>{feature.title}</h2>
              <p>{feature.text}</p>
            </article>
          ))}
        </section>

        <section className="landing__packages">
          <h2>در پنج پکیج، از استعلام قیمت ساده تا سیستم کامل کارگاهی</h2>
          <p>
            بسته به نیازتان شروع کنید: فقط محاسبه قیمت، یا همراه پرونده مشتری، پیش‌فاکتور، تحلیل
            کارگاه و حساب جدا برای هر نفر. پکیج‌ها به‌ترتیب فعال می‌شوند تا هر وقت خواستید یک پله بالاتر بروید.
          </p>
        </section>
      </main>

      <footer className="landing__footer landing-footer" id="landing-contact">
        <div className="landing-footer__inner">
          {info.introText?.trim() ? <p className="landing-footer__intro">{info.introText}</p> : null}
          {info.footerText?.trim() ? <p className="landing-footer__copyright">{info.footerText}</p> : null}
          {info.makerCreditText?.trim() ? (
            <>
              <button
                type="button"
                className="landing-footer__credit-btn"
                onClick={() => setMakerOpen((open) => !open)}
                aria-expanded={makerOpen}
                aria-haspopup="dialog"
              >
                <span>{info.makerCreditText}</span>
                <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={`landing-footer__credit-chevron${makerOpen ? ' is-open' : ''}`}>
                  <path d="m6 9 6 6 6-6" />
                </svg>
              </button>
              {makerOpen ? (
                <div className="landing-footer__maker-overlay" onClick={() => setMakerOpen(false)}>
                  <div
                    className="landing-footer__maker-modal"
                    role="dialog"
                    aria-modal="true"
                    aria-label="ارتباط با سازنده"
                    onClick={(event) => event.stopPropagation()}
                  >
                    <h3 className="landing-footer__maker-title">ارتباط با سازنده</h3>
                    {makerChannels.length > 0 ? makerChannels.map(({ kind, label, url, Icon }) => (
                      <a
                        key={kind}
                        className="landing-footer__maker-row"
                        href={channelHref(kind, url)}
                        target="_blank"
                        rel="noreferrer noopener"
                        aria-label={label}
                        title={channelDisplay(kind, url)}
                      >
                        <span className={`landing-footer__maker-icon landing-footer__maker-icon--${kind}`} aria-hidden="true"><Icon /></span>
                        <span className="landing-footer__maker-label">{label}</span>
                        <span className="landing-footer__maker-arrow" aria-hidden="true">
                          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="m14 6-6 6 6 6" /></svg>
                        </span>
                      </a>
                    )) : <p className="landing-footer__maker-empty">راه‌های ارتباطی سازنده به‌زودی اعلام می‌شود.</p>}
                    <button type="button" className="landing-footer__maker-close" onClick={() => setMakerOpen(false)}>
                      بستن
                    </button>
                  </div>
                </div>
              ) : null}
            </>
          ) : null}
          <h2 className="landing-footer__heading">راه‌های ارتباطی</h2>
          <ul className="landing-footer__list">
            {info.address?.trim() ? (
              <li className="landing-footer__row landing-footer__row--wide">
                <span className="landing-footer__icon" aria-hidden="true"><LocationIcon /></span>
                <span>{info.address}</span>
              </li>
            ) : null}
            {phones.map((phone) => (
              <li key={phone}>
                <a className="landing-footer__row" href={`tel:${phone.replace(/[^0-9+]/g, '')}`}>
                  <span className="landing-footer__icon" aria-hidden="true"><PhoneIcon /></span>
                  <span className="landing-footer__phone" dir="ltr">{phone}</span>
                </a>
              </li>
            ))}
            {channels.map(({ kind, label, url, Icon }) => (
              <li key={kind}>
                <a
                  className="landing-footer__row"
                  href={channelHref(kind, url)}
                  target="_blank"
                  rel="noreferrer noopener"
                  aria-label={label}
                >
                  <span className="landing-footer__icon" aria-hidden="true"><Icon /></span>
                  <span dir={kind === 'whatsapp' ? undefined : 'ltr'}>{channelDisplay(kind, url)}</span>
                </a>
              </li>
            ))}
          </ul>
        </div>
      </footer>
    </div>
  );
}
