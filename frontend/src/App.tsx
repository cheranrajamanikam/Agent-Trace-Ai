import React from 'react';
import { MotionConfig } from 'framer-motion';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppProvider, useApp } from './contexts/AppContext';
import { I18nProvider } from './i18n/I18nContext';
import { AppShell } from './components/layout/AppShell';
import { LoadingState } from './components/ui/States';
import { AgentMapPage } from './pages/AgentMapPage';
import { AuthPage } from './pages/AuthPage';
import { ChangesPage } from './pages/ChangesPage';
import { CopilotPage } from './pages/CopilotPage';
import { DashboardPage } from './pages/DashboardPage';
import { DocsPage } from './pages/DocsPage';
import { EvaluationLabPage } from './pages/EvaluationLabPage';
import { FailTapeHubPage } from './pages/FailTapeHubPage';
import { FailureIntelligencePage } from './pages/FailureIntelligencePage';
import { FailureToFixPage } from './pages/FailureToFixPage';
import { LandingPage } from './pages/LandingPage';
import { LiveMonitorPage } from './pages/LiveMonitorPage';
import { PlatformPage } from './pages/PlatformPage';
import { RegressionLabPage } from './pages/RegressionLabPage';
import { ReliabilityPage } from './pages/ReliabilityPage';
import { ReplayStudioPage } from './pages/ReplayStudioPage';
import { SettingsPage } from './pages/SettingsPage';
import { TapesPage } from './pages/TapesPage';
import { TraceDetailPage } from './pages/TraceDetailPage';
import { TraceDiffPage } from './pages/TraceDiffPage';
import { TraceExplorerPage } from './pages/TraceExplorerPage';

const RequireAuth: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, loadingAuth } = useApp();
  if (loadingAuth) {
    return (
      <div className="flex h-screen items-center justify-center bg-canvas">
        <LoadingState label="Initializing AgentTrace AI…" />
      </div>
    );
  }
  if (!user) return <Navigate to="/auth" replace />;
  return <>{children}</>;
};

const AuthGate: React.FC = () => {
  const { user, loadingAuth } = useApp();
  if (loadingAuth) {
    return (
      <div className="flex h-screen items-center justify-center bg-canvas">
        <LoadingState label="Initializing AgentTrace AI…" />
      </div>
    );
  }
  if (user) return <Navigate to="/app" replace />;
  return <AuthPage />;
};

const AppRoutes: React.FC = () => {
  return (
    <Routes>
      {/* Public marketing & docs routes */}
      <Route path="/" element={<LandingPage />} />
      <Route path="/auth" element={<AuthGate />} />
      <Route path="/docs" element={<DocsPage />} />

      {/* Authenticated application shell */}
      <Route
        element={
          <RequireAuth>
            <AppShell />
          </RequireAuth>
        }
      >
        <Route path="/app" element={<DashboardPage />} />
        <Route path="/live" element={<LiveMonitorPage />} />
        <Route path="/traces" element={<TraceExplorerPage />} />
        <Route path="/traces/:traceId" element={<TraceDetailPage />} />
        <Route path="/tapes" element={<TapesPage />} />
        <Route path="/failtape" element={<FailTapeHubPage />} />
        <Route path="/agent-map" element={<AgentMapPage />} />
        <Route path="/intelligence" element={<FailureIntelligencePage />} />
        <Route path="/copilot" element={<CopilotPage />} />
        <Route path="/reliability" element={<ReliabilityPage />} />
        <Route path="/changes" element={<ChangesPage />} />
        <Route path="/replay" element={<ReplayStudioPage />} />
        <Route path="/diff" element={<TraceDiffPage />} />
        <Route path="/failure-to-fix" element={<FailureToFixPage />} />
        <Route path="/regressions" element={<RegressionLabPage />} />
        <Route path="/evaluations" element={<EvaluationLabPage />} />
        <Route path="/platform" element={<PlatformPage />} />
        <Route path="/app/docs" element={<DocsPage />} />
        <Route path="/settings" element={<SettingsPage />} />
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
};

export default function App() {
  return (
    <MotionConfig reducedMotion="user">
      <I18nProvider>
        <AppProvider>
          <BrowserRouter>
            <AppRoutes />
          </BrowserRouter>
        </AppProvider>
      </I18nProvider>
    </MotionConfig>
  );
}
