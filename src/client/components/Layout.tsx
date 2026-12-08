import { NavLink, Link } from 'react-router-dom';
import type { ReactNode } from 'react';
import { useAuth } from '../lib/auth-hooks';
import { useOnline } from '../lib/useOnline';
import { ROLE_LABELS } from '../lib/format';

interface NavItem {
  to: string;
  label: string;
  icon: string;
  adminOnly?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { to: '/', label: 'داشبورد', icon: '▦' },
  { to: '/quotes/new', label: 'استعلام جدید', icon: '✚' },
  { to: '/quotes', label: 'استعلام‌ها', icon: '☰' },
  { to: '/customers', label: 'مشتریان', icon: '👤' },
  { to: '/rates', label: 'نرخ‌ها', icon: '💰' },
  { to: '/settings', label: 'تنظیمات', icon: '⚙', adminOnly: true },
  { to: '/users', label: 'کاربران', icon: '👥', adminOnly: true },
];

const MOBILE_ITEMS: NavItem[] = [
  { to: '/', label: 'داشبورد', icon: '▦' },
  { to: '/quotes', label: 'استعلام‌ها', icon: '☰' },
  { to: '/quotes/new', label: 'جدید', icon: '✚' },
  { to: '/customers', label: 'مشتریان', icon: '👤' },
  { to: '/rates', label: 'نرخ‌ها', icon: '💰' },
];

export function Layout({ children, bare = false }: { children: ReactNode; bare?: boolean }) {
  const { user, logout } = useAuth();
  const online = useOnline();
  const items = NAV_ITEMS.filter((item) => !item.adminOnly || user?.role === 'admin');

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
              {user.fullName} <span className="badge badge--info">{ROLE_LABELS[user.role]}</span>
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
        {MOBILE_ITEMS.map((item) => (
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
