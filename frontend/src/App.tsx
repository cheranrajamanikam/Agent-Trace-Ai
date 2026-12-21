import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppProvider, useApp } from './contexts/AppContext';
import { AppShell } from './components/layout/AppShell';
import { LoadingState } from './components/ui/States';
import { AuthPage } from './pages/AuthPage';
import { DashboardPage } from './pages/DashboardPage';
import { EvaluationLabPage } from './pages/EvaluationLabPage';
import { LiveMonitorPage } from './pages/LiveMonitorPage';
import { RegressionLabPage } from './pages/RegressionLabPage';
import { ReplayStudioPage } from './pages/ReplayStudioPage';
import { SettingsPage } from './pages/SettingsPage';
import { TraceDetailPage } from './pages/TraceDetailPage';
import { TraceDiffPage } from './pages/TraceDiffPage';
import { TraceExplorerPage } from './pages/TraceExplorerPage';

const AppRoutes: React.FC = () => {
  const { user, loadingAuth } = useApp();

  if (loadingAuth) {
    return (
      <div className="flex h-screen items-center justify-center bg-canvas">
        <LoadingState label="Initializing AgentTrace AI…" />
      </div>
    );
  }

  if (!user) {
    return (
      <Routes>
        <Route path="*" element={<AuthPage />} />
      </Routes>
    );
  }

  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route path="/" element={<DashboardPage />} />
        <Route path="/live" element={<LiveMonitorPage />} />
        <Route path="/traces" element={<TraceExplorerPage />} />
        <Route path="/traces/:traceId" element={<TraceDetailPage />} />
        <Route path="/replay" element={<ReplayStudioPage />} />
        <Route path="/diff" element={<TraceDiffPage />} />
        <Route path="/regressions" element={<RegressionLabPage />} />
        <Route path="/evaluations" element={<EvaluationLabPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
};

export default function App() {
  return (
    <AppProvider>
      <BrowserRouter>
        <AppRoutes />
      </BrowserRouter>
    </AppProvider>
  );
}
