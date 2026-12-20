import React, { Suspense, lazy } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';
import { ErrorBoundary } from './components/ui/ErrorBoundary';
import { PageLoader } from './components/ui/PageLoader';
import { useAuth } from './context/AuthContext';
import { LoginPage } from './pages/LoginPage';

// Route-level code splitting keeps initial mobile bundle fast
const Dashboard = lazy(() => import('./pages/Dashboard').then((m) => ({ default: m.Dashboard })));
const SitesPage = lazy(() => import('./pages/SitesPage').then((m) => ({ default: m.SitesPage })));
const SiteDetailPage = lazy(() => import('./pages/SiteDetailPage').then((m) => ({ default: m.SiteDetailPage })));
const SiteOpsPage = lazy(() => import('./pages/SiteOpsPage').then((m) => ({ default: m.SiteOpsPage })));
const LedgerPage = lazy(() => import('./pages/LedgerPage').then((m) => ({ default: m.LedgerPage })));
const InvoicesPage = lazy(() => import('./pages/InvoicesPage').then((m) => ({ default: m.InvoicesPage })));
const ProcurementPage = lazy(() => import('./pages/ProcurementPage').then((m) => ({ default: m.ProcurementPage })));
const LaborPage = lazy(() => import('./pages/LaborPage').then((m) => ({ default: m.LaborPage })));
const PartiesPage = lazy(() => import('./pages/PartiesPage').then((m) => ({ default: m.PartiesPage })));
const PartyStatementPage = lazy(() => import('./pages/PartyStatementPage').then((m) => ({ default: m.PartyStatementPage })));
const ReportsPage = lazy(() => import('./pages/ReportsPage').then((m) => ({ default: m.ReportsPage })));
const ImportsPage = lazy(() => import('./pages/ImportsPage').then((m) => ({ default: m.ImportsPage })));
const AlertsPage = lazy(() => import('./pages/AlertsPage').then((m) => ({ default: m.AlertsPage })));
const PlatformAdminPage = lazy(() => import('./pages/PlatformAdminPage').then((m) => ({ default: m.PlatformAdminPage })));
const TeamRolesPage = lazy(() => import('./pages/TeamRolesPage').then((m) => ({ default: m.TeamRolesPage })));
const AuditLogsPage = lazy(() => import('./pages/AuditLogsPage').then((m) => ({ default: m.AuditLogsPage })));

const ProtectedRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { token } = useAuth();
  return token ? <>{children}</> : <Navigate to="/login" replace />;
};

export default function App() {
  return (
    <ErrorBoundary>
      <Suspense fallback={<PageLoader />}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route
            path="/"
            element={
              <ProtectedRoute>
                <Layout />
              </ProtectedRoute>
            }
          >
            <Route index element={<Dashboard />} />
            <Route path="platform" element={<PlatformAdminPage />} />
            <Route path="alerts" element={<AlertsPage />} />
            <Route path="sites" element={<SitesPage />} />
            <Route path="sites/:siteId" element={<SiteDetailPage />} />
            <Route path="site-ops" element={<SiteOpsPage />} />
            <Route path="ledger" element={<LedgerPage />} />
            <Route path="invoices" element={<InvoicesPage />} />
            <Route path="procurement" element={<ProcurementPage />} />
            <Route path="labor" element={<LaborPage />} />
            <Route path="parties" element={<PartiesPage />} />
            <Route path="parties/:partyId/statement" element={<PartyStatementPage />} />
            <Route path="reports" element={<ReportsPage />} />
            <Route path="imports" element={<ImportsPage />} />
            <Route path="team" element={<TeamRolesPage />} />
            <Route path="audit" element={<AuditLogsPage />} />
          </Route>
        </Routes>
      </Suspense>
    </ErrorBoundary>
  );
}
