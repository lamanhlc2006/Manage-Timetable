import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { ConfigProvider, theme as antTheme } from 'antd';
import vi_VN from 'antd/locale/vi_VN';
import en_US from 'antd/locale/en_US';
import { useTranslation } from 'react-i18next';
import './i18n';

import { Spin } from 'antd';
import { Login } from './pages/Login';
import { CommonLayout } from './components/CommonLayout';
import { ThemeProvider, useTheme } from './context/ThemeContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ThemeCssVars } from './components/ThemeCssVars';

// OPS-20: every page is its own chunk, so charts/export libs only load when used
const Dashboard = React.lazy(() => import('./pages/Dashboard').then((m) => ({ default: m.Dashboard })));
const CreateSchedule = React.lazy(() => import('./pages/CreateSchedule').then((m) => ({ default: m.CreateSchedule })));
const UserManagement = React.lazy(() => import('./pages/UserManagement').then((m) => ({ default: m.UserManagement })));
const Analytics = React.lazy(() => import('./pages/Analytics').then((m) => ({ default: m.Analytics })));
const Settings = React.lazy(() => import('./pages/Settings').then((m) => ({ default: m.Settings })));
const SharedCalendarView = React.lazy(() => import('./pages/SharedCalendarView'));
const GroupManagement = React.lazy(() => import('./pages/GroupManagement'));
const NotFound = React.lazy(() => import('./pages/NotFound'));

const PageLoader: React.FC = () => (
  <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '40vh' }}>
    <Spin size="large" />
  </div>
);

const lazyPage = (element: React.ReactElement) => <React.Suspense fallback={<PageLoader />}>{element}</React.Suspense>;

// Route wrapper to guard pages requiring authentication
const ProtectedRoute: React.FC<{ children: React.ReactElement }> = ({ children }) => {
  const [isAuthenticated, setIsAuthenticated] = React.useState<boolean>(() => !!localStorage.getItem('user'));

  React.useEffect(() => {
    const handleUnauthorized = () => {
      setIsAuthenticated(false);
    };

    window.addEventListener('auth:unauthorized', handleUnauthorized);
    return () => {
      window.removeEventListener('auth:unauthorized', handleUnauthorized);
    };
  }, []);

  if (!isAuthenticated || !localStorage.getItem('user')) {
    // Smoothly redirect to login if user isn't authenticated
    return <Navigate to="/login" replace />;
  }
  return children;
};

// Route wrapper to guard pages requiring administrator rights — the role comes from
// /auth/me, not from whatever is cached in localStorage (AUTH-08)
const AdminRoute: React.FC<{ children: React.ReactElement }> = ({ children }) => {
  const { user, loading } = useAuth();
  if (!localStorage.getItem('user')) return <Navigate to="/login" replace />;
  if (loading) return <PageLoader />;
  if (user?.role !== 'admin') return <Navigate to="/dashboard" replace />;
  return children;
};

const AppContent: React.FC = () => {
  const { theme } = useTheme();
  const { i18n } = useTranslation();
  const currentLang = i18n.language || 'vi';

  return (
    <ConfigProvider
      locale={currentLang.startsWith('en') ? en_US : vi_VN}
      theme={{
        algorithm: theme === 'dark' ? antTheme.darkAlgorithm : antTheme.defaultAlgorithm,
      }}
    >
      <ThemeCssVars />
      <BrowserRouter
        future={{
          v7_startTransition: true,
          v7_relativeSplatPath: true,
        }}
      >
        <Routes>
          {/* Public Authentication Route */}
          <Route path="/login" element={<Login />} />

          {/* Public Shared Calendar Route */}
          <Route path="/shared/:token" element={lazyPage(<SharedCalendarView />)} />

          {/* Protected Dashboard Routes nested under CommonLayout */}
          <Route
            path="/"
            element={
              <ProtectedRoute>
                <CommonLayout />
              </ProtectedRoute>
            }
          >
            <Route index element={<Navigate to="/dashboard" replace />} />
            <Route path="dashboard" element={lazyPage(<Dashboard />)} />
            <Route path="analytics" element={lazyPage(<Analytics />)} />
            <Route path="settings" element={lazyPage(<Settings />)} />
            <Route path="create-schedule" element={lazyPage(<CreateSchedule />)} />
            <Route path="groups" element={lazyPage(<GroupManagement />)} />
            <Route path="users" element={<AdminRoute>{lazyPage(<UserManagement />)}</AdminRoute>} />
          </Route>

          {/* Unknown paths get a real 404 instead of a silent redirect to /login (UI-03) */}
          <Route path="*" element={lazyPage(<NotFound />)} />
        </Routes>
      </BrowserRouter>
    </ConfigProvider>
  );
};

const App: React.FC = () => {
  return (
    <ErrorBoundary>
      <ThemeProvider>
        <AuthProvider>
          <AppContent />
        </AuthProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
};

export default App;
