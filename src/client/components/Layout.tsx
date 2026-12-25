import { NavLink, Link } from 'react-router-dom';
import type { ReactNode } from 'react';
import { useAuth } from '../lib/auth-hooks';
import { useOnline } from '../lib/useOnline';
import { ROLE_LABELS } from '../lib/format';
import { hasPermission, type PermissionKey } from '../../shared/permissions';

interface NavItem {
  to: string;
  label: string;
  icon: string;
  /** مجوز لازم برای دیدن این گزینه؛ بدون مقدار یعنی برای همه */
  permission?: PermissionKey;
  /** فقط برای حساب اصلی */
  primaryOnly?: boolean;
  /** پکیج لازم برای نمایش این گزینه در دمو (از تنظیمات حساب اصلی می‌آید) */
  packageKey?: 'customer' | 'invoice' | 'professional';
}

const NAV_ITEMS: NavItem[] = [
  { to: '/', label: 'داشبورد', icon: '▦' },
  { to: '/quotes/new', label: 'استعلام جدید', icon: '✚', permission: 'create_quotes' },
  { to: '/quotes', label: 'استعلام‌ها', icon: '☰', permission: 'view_quotes' },
  { to: '/customers', label: 'مشتریان', icon: '👤', permission: 'view_customers', packageKey: 'customer' },
  { to: '/rates', label: 'نرخ‌ها', icon: '💰', permission: 'view_rates' },
  { to: '/settings', label: 'تنظیمات', icon: '⚙', permission: 'manage_settings' },
  { to: '/users', label: 'مدیریت کاربران', icon: '👥', permission: 'manage_users', packageKey: 'professional' },
  { to: '/access', label: 'کنترل دسترسی', icon: '🔑', packageKey: 'professional' },
  { to: '/project-progress', label: 'پیشرفت پروژه', icon: '▰', primaryOnly: true, packageKey: 'professional' },
];

/**
 * منوی پایین در موبایل — هر آیتم مجوز خودش را دارد و با همان فیلتر منوی اصلی
 * نمایش داده می‌شود؛ کاربر هیچ لینک غیرمجازی نمی‌بیند.
 */
const MOBILE_ITEMS: NavItem[] = [
  { to: '/', label: 'داشبورد', icon: '▦' },
  { to: '/quotes', label: 'استعلام‌ها', icon: '☰', permission: 'view_quotes' },
  { to: '/quotes/new', label: 'جدید', icon: '✚', permission: 'create_quotes' },
  { to: '/customers', label: 'مشتریان', icon: '👤', permission: 'view_customers', packageKey: 'customer' },
  { to: '/rates', label: 'نرخ‌ها', icon: '💰', permission: 'view_rates' },
];

export function Layout({ children, bare = false }: { children: ReactNode; bare?: boolean }) {
  const { user, logout, packages } = useAuth();
  const online = useOnline();
  // «کنترل دسترسی» فقط برای حساب اصلی دیده می‌شود
  const items = NAV_ITEMS.filter((item) => {
    if (item.packageKey && !packages[item.packageKey]) return false;
    if (item.primaryOnly || item.to === '/access') return Boolean(user?.isPrimary);
    return !item.permission || (user ? hasPermission(user, item.permission) : false);
  });
  // همان قاعده منوی اصلی: بدون مجوز، آیتم در منوی موبایل هم ساخته نمی‌شود
  const mobileItems = MOBILE_ITEMS.filter((item) => {
    if (item.packageKey && !packages[item.packageKey]) return false;
    if (item.primaryOnly || item.to === '/access') return Boolean(user?.isPrimary);
    return !item.permission || (user ? hasPermission(user, item.permission) : false);
  });

  if (bare) {
    return <div className="bare-shell">{children}</div>;
  }

  return (
    <div className="app-shell">
      {!online ? (
        <div className="offline-banner" role="status">
          اتصال اینترنت برقرار نیست. نمایش اطلاعات ذخیره‌شده ممکن است ناقص باشد؛ ثبت و دریافت اطلاعات به اینترنت نیاز دارد.
        </div>
      ) : null}
      <header className="topbar">
        <Link to="/" className="topbar__brand">
          <span className="topbar__logo" aria-hidden="true">
            هـ
          </span>
          <span>هیراد باکس</span>
        </Link>
        <span className="topbar__spacer" />
        {user ? (
          <div className="topbar__user">
            <span>
              {user.fullName}{' '}
              {user.isPrimary ? (
                <span className="badge badge--primary">حساب اصلی</span>
              ) : (
                <span className="badge badge--info">{ROLE_LABELS[user.role]}</span>
              )}
            </span>
            <button
              type="button"
              className="btn btn--sm"
              style={{ background: 'transparent', borderColor: '#334155', color: '#e2e8f0' }}
              onClick={() => void logout()}
            >
              خروج
            </button>
          </div>
        ) : null}
      </header>

      <main className="main">
        <div className="layout-with-nav">
          <aside className="sidebar" aria-label="منوی اصلی">
            <nav className="nav-list">
              {items.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.to === '/'}
                  className={({ isActive }) => `nav-link${isActive ? ' nav-link--active' : ''}`}
                >
                  <span className="nav-icon" aria-hidden="true">
                    {item.icon}
                  </span>
                  {item.label}
                </NavLink>
              ))}
            </nav>
          </aside>
          <div className="content">{children}</div>
        </div>
      </main>

      <nav className="bottom-nav" aria-label="منوی اصلی موبایل">
        {mobileItems.map((item) => (
          <NavLink key={item.to} to={item.to} end={item.to === '/'} className={({ isActive }) => (isActive ? 'active' : '')}>
            <span className="nav-icon" aria-hidden="true">
              {item.icon}
            </span>
            <span>{item.label}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
