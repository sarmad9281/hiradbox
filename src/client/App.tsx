import { Suspense, lazy } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './lib/auth-context';
import { useAuth } from './lib/auth-hooks';
import { ToastProvider } from './lib/toast';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Layout } from './components/Layout';
import { Loading } from './components/ui';
import LoginPage from './pages/LoginPage';
import SetupPage from './pages/SetupPage';
import DashboardPage from './pages/DashboardPage';

const QuotesListPage = lazy(() => import('./pages/QuotesListPage'));
const QuoteFormPage = lazy(() => import('./pages/QuoteFormPage'));
const QuoteDetailPage = lazy(() => import('./pages/QuoteDetailPage'));
const CustomersPage = lazy(() => import('./pages/CustomersPage'));
const RatesPage = lazy(() => import('./pages/RatesPage'));
const SettingsPage = lazy(() => import('./pages/SettingsPage'));
const UsersPage = lazy(() => import('./pages/UsersPage'));
const AuditPage = lazy(() => import('./pages/AuditPage'));
const PrintQuotePage = lazy(() => import('./pages/PrintQuotePage'));
const PrintAnalysisPage = lazy(() => import('./pages/PrintAnalysisPage'));

function RequireAuth({ children, bare = false }: { children: React.ReactNode; bare?: boolean }) {
  const { user, loading } = useAuth();
  if (loading) return <Loading label="در حال بررسی نشست…" />;
  if (!user) return <Navigate to="/login" replace />;
  return <Layout bare={bare}>{children}</Layout>;
}

function RequireAdmin({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  if (user && user.role !== 'admin') return <Navigate to="/" replace />;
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
          <RequireAuth>
            <DashboardPage />
          </RequireAuth>
        }
      />
      <Route
        path="/quotes"
        element={
          <RequireAuth>
            <Suspense fallback={<Loading />}>
              <QuotesListPage />
            </Suspense>
          </RequireAuth>
        }
      />
      <Route
        path="/quotes/new"
        element={
          <RequireAuth>
            <Suspense fallback={<Loading />}>
              <QuoteFormPage />
            </Suspense>
          </RequireAuth>
        }
      />
      <Route
        path="/quotes/:id"
        element={
          <RequireAuth>
            <Suspense fallback={<Loading />}>
              <QuoteDetailPage />
            </Suspense>
          </RequireAuth>
        }
      />
      <Route
        path="/quotes/:id/edit"
        element={
          <RequireAuth>
            <Suspense fallback={<Loading />}>
              <QuoteFormPage />
            </Suspense>
          </RequireAuth>
        }
      />
      <Route
        path="/customers"
        element={
          <RequireAuth>
            <Suspense fallback={<Loading />}>
              <CustomersPage />
            </Suspense>
          </RequireAuth>
        }
      />
      <Route
        path="/rates"
        element={
          <RequireAuth>
            <Suspense fallback={<Loading />}>
              <RatesPage />
            </Suspense>
          </RequireAuth>
        }
      />
      <Route
        path="/settings"
        element={
          <RequireAuth>
            <RequireAdmin>
              <Suspense fallback={<Loading />}>
                <SettingsPage />
              </Suspense>
            </RequireAdmin>
          </RequireAuth>
        }
      />
      <Route
        path="/users"
        element={
          <RequireAuth>
            <RequireAdmin>
              <Suspense fallback={<Loading />}>
                <UsersPage />
              </Suspense>
            </RequireAdmin>
          </RequireAuth>
        }
      />
      <Route
        path="/audit"
        element={
          <RequireAuth>
            <RequireAdmin>
              <Suspense fallback={<Loading />}>
                <AuditPage />
              </Suspense>
            </RequireAdmin>
          </RequireAuth>
        }
      />

      {/* صفحات چاپ مستقل (بدون منو و نوار بالا) */}
      <Route
        path="/print/quote/:id"
        element={
          <RequireAuth bare>
            <Suspense fallback={<Loading />}>
              <PrintQuotePage />
            </Suspense>
          </RequireAuth>
        }
      />
      <Route
        path="/print/analysis/:id"
        element={
          <RequireAuth bare>
            <Suspense fallback={<Loading />}>
              <PrintAnalysisPage />
            </Suspense>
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
