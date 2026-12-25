import { Suspense, lazy } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './lib/auth-context';
import { useAuth } from './lib/auth-hooks';
import { ToastProvider } from './lib/toast';
import { hasPermission, type PermissionKey } from '../shared/permissions';
import { PrimaryClaimBanner } from './components/PrimaryClaimBanner';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Layout } from './components/Layout';
import { Loading } from './components/ui';
import LoginPage from './pages/LoginPage';
import SetupPage from './pages/SetupPage';
import DashboardPage from './pages/DashboardPage';
import LandingPage from './pages/LandingPage';

const QuotesListPage = lazy(() => import('./pages/QuotesListPage'));
const QuoteFormPage = lazy(() => import('./pages/QuoteFormPage'));
const QuoteDetailPage = lazy(() => import('./pages/QuoteDetailPage'));
const CustomersPage = lazy(() => import('./pages/CustomersPage'));
const RatesPage = lazy(() => import('./pages/RatesPage'));
const SettingsPage = lazy(() => import('./pages/SettingsPage'));
const UsersPage = lazy(() => import('./pages/UsersPage'));
const AuditPage = lazy(() => import('./pages/AuditPage'));
const AccessPage = lazy(() => import('./pages/AccessPage'));
const ProjectProgressPage = lazy(() => import('./pages/ProjectProgressPage'));
const PrintQuotePage = lazy(() => import('./pages/PrintQuotePage'));
const PrintAnalysisPage = lazy(() => import('./pages/PrintAnalysisPage'));

function RequireAuth({ children, bare = false }: { children: React.ReactNode; bare?: boolean }) {
  const { user, loading } = useAuth();
  if (loading) return <Loading label="در حال بررسی نشست…" />;
  if (!user) return <Navigate to="/login" replace />;
  return (
    <Layout bare={bare}>
      <PrimaryClaimBanner />
      {children}
    </Layout>
  );
}

/** فقط حساب اصلی */
function RequirePrimary({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  if (user && !user.isPrimary) return <Navigate to="/" replace />;
  return <>{children}</>;
}

/** محافظ صفحه بر اساس پکیج فعال (نمایش دمو به مشتری؛ از تنظیمات حساب اصلی) */
function RequirePackage({ packageKey, children }: { packageKey: 'customer' | 'invoice' | 'professional'; children: React.ReactNode }) {
  const { packages } = useAuth();
  if (!packages[packageKey]) return <Navigate to="/" replace />;
  return <>{children}</>;
}

/** محافظ صفحه بر اساس مجوز */
function RequirePermission({ permission, children }: { permission: PermissionKey; children: React.ReactNode }) {
  const { user } = useAuth();
  if (user && !hasPermission(user, permission)) return <Navigate to="/" replace />;
  return <>{children}</>;
}

function AppRoutes() {
  const { user, loading, setupRequired } = useAuth();

  if (loading) {
    return (
      <div className="auth-wrap">
        <Loading label="در حال بارگذاری سامانه…" />
      </div>
    );
  }

  return (
    <Routes>
      <Route path="/login" element={user ? <Navigate to="/" replace /> : <LoginPage />} />
      <Route path="/setup" element={user ? <Navigate to="/" replace /> : <SetupPage />} />
      {setupRequired ? <Route path="*" element={<Navigate to="/setup" replace />} /> : null}

      <Route
        path="/"
        element={
          setupRequired ? (
            <Navigate to="/setup" replace />
          ) : user ? (
            <RequireAuth>
              <DashboardPage />
            </RequireAuth>
          ) : (
            <LandingPage />
          )
        }
      />
      <Route
        path="/project-progress"
        element={
          <RequireAuth>
            <RequirePrimary>
              <RequirePackage packageKey="professional">
                <Suspense fallback={<Loading />}>
                  <ProjectProgressPage />
                </Suspense>
              </RequirePackage>
            </RequirePrimary>
          </RequireAuth>
        }
      />
      <Route
        path="/quotes"
        element={
          <RequireAuth>
            <RequirePermission permission="view_quotes">
              <Suspense fallback={<Loading />}>
                <QuotesListPage />
              </Suspense>
            </RequirePermission>
          </RequireAuth>
        }
      />
      <Route
        path="/quotes/new"
        element={
          <RequireAuth>
            <RequirePermission permission="create_quotes">
              <Suspense fallback={<Loading />}>
                <QuoteFormPage />
              </Suspense>
            </RequirePermission>
          </RequireAuth>
        }
      />
      <Route
        path="/quotes/:id"
        element={
          <RequireAuth>
            <RequirePermission permission="view_quotes">
              <Suspense fallback={<Loading />}>
                <QuoteDetailPage />
              </Suspense>
            </RequirePermission>
          </RequireAuth>
        }
      />
      <Route
        path="/quotes/:id/edit"
        element={
          <RequireAuth>
            <RequirePermission permission="edit_drafts">
              <Suspense fallback={<Loading />}>
                <QuoteFormPage />
              </Suspense>
            </RequirePermission>
          </RequireAuth>
        }
      />
      <Route
        path="/customers"
        element={
          <RequireAuth>
            <RequirePermission permission="view_customers">
              <RequirePackage packageKey="customer">
                <Suspense fallback={<Loading />}>
                  <CustomersPage />
                </Suspense>
              </RequirePackage>
            </RequirePermission>
          </RequireAuth>
        }
      />
      <Route
        path="/rates"
        element={
          <RequireAuth>
            <RequirePermission permission="view_rates">
              <Suspense fallback={<Loading />}>
                <RatesPage />
              </Suspense>
            </RequirePermission>
          </RequireAuth>
        }
      />
      <Route
        path="/settings"
        element={
          <RequireAuth>
            <RequirePermission permission="manage_settings">
              <Suspense fallback={<Loading />}>
                <SettingsPage />
              </Suspense>
            </RequirePermission>
          </RequireAuth>
        }
      />
      <Route
        path="/users"
        element={
          <RequireAuth>
            <RequirePermission permission="manage_users">
              <RequirePackage packageKey="professional">
                <Suspense fallback={<Loading />}>
                  <UsersPage />
                </Suspense>
              </RequirePackage>
            </RequirePermission>
          </RequireAuth>
        }
      />
      <Route
        path="/audit"
        element={
          <RequireAuth>
            <RequirePermission permission="view_audit">
              <RequirePackage packageKey="professional">
                <Suspense fallback={<Loading />}>
                  <AuditPage />
                </Suspense>
              </RequirePackage>
            </RequirePermission>
          </RequireAuth>
        }
      />
      <Route
        path="/access"
        element={
          <RequireAuth>
            <RequirePrimary>
              <RequirePackage packageKey="professional">
                <Suspense fallback={<Loading />}>
                  <AccessPage />
                </Suspense>
              </RequirePackage>
            </RequirePrimary>
          </RequireAuth>
        }
      />

      {/* صفحات چاپ مستقل (بدون منو و نوار بالا) */}
      <Route
        path="/print/quote/:id"
        element={
          <RequireAuth bare>
            <RequirePermission permission="print_customer_quote">
              <RequirePackage packageKey="invoice">
                <Suspense fallback={<Loading />}>
                  <PrintQuotePage />
                </Suspense>
              </RequirePackage>
            </RequirePermission>
          </RequireAuth>
        }
      />
      <Route
        path="/print/analysis/:id"
        element={
          <RequireAuth bare>
            <RequirePermission permission="view_workshop_analysis">
              <RequirePackage packageKey="professional">
                <Suspense fallback={<Loading />}>
                  <PrintAnalysisPage />
                </Suspense>
              </RequirePackage>
            </RequirePermission>
          </RequireAuth>
        }
      />

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ToastProvider>
        <AuthProvider>
          <AppRoutes />
        </AuthProvider>
      </ToastProvider>
    </ErrorBoundary>
  );
}
