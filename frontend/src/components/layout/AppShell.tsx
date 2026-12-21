import React, { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  Activity,
  FlaskConical,
  GitCompare,
  LayoutDashboard,
  ListTree,
  LogOut,
  Menu,
  Moon,
  Play,
  Radio,
  Search,
  Settings,
  ShieldCheck,
  Sun,
  X,
} from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { classNames } from '../../utils/format';

const navSections = [
  {
    label: 'Overview',
    items: [
      { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
      { to: '/live', label: 'Live Monitor', icon: Radio },
    ],
  },
  {
    label: 'Debugging',
    items: [
      { to: '/traces', label: 'Trace Explorer', icon: ListTree },
      { to: '/replay', label: 'Replay Studio', icon: Play },
      { to: '/diff', label: 'Trace Diff', icon: GitCompare },
    ],
  },
  {
    label: 'Reliability',
    items: [
      { to: '/regressions', label: 'Regression Lab', icon: ShieldCheck },
      { to: '/evaluations', label: 'Evaluation Lab', icon: FlaskConical },
    ],
  },
  {
    label: 'Configuration',
    items: [{ to: '/settings', label: 'Settings & Keys', icon: Settings }],
  },
];

export const AppShell: React.FC = () => {
  const {
    user,
    workspace,
    workspaces,
    projects,
    selectedProjectId,
    setSelectedProjectId,
    theme,
    toggleTheme,
    streamStatus,
    logout,
    switchWorkspace,
  } = useApp();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const navigate = useNavigate();

  const handleGlobalSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    navigate(q ? `/traces?search=${encodeURIComponent(q)}` : '/traces');
  };

  const renderSidebarContent = () => (
    <div className="flex h-full flex-col">
      <div className="flex h-14 items-center gap-2.5 border-b border-line px-4">
        <div className="flex h-7 w-7 items-center justify-center rounded-md bg-sky-500/15 text-sky-400 ring-1 ring-sky-500/30">
          <Activity className="h-4 w-4" />
        </div>
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold tracking-tight text-ink">
            AgentTrace <span className="text-accent">AI</span>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setSidebarOpen(false)}
          className="ml-auto rounded p-1 text-ink-muted hover:bg-hover lg:hidden"
          aria-label="Close navigation"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Workspace selector */}
      <div className="border-b border-line px-3 py-3">
        <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
          Workspace
        </label>
        <select
          aria-label="Select workspace"
          value={workspace?.id || ''}
          onChange={(e) => void switchWorkspace(e.target.value)}
          className="w-full rounded-md border border-line bg-canvas px-2.5 py-1.5 text-xs font-medium text-ink focus:border-accent focus:outline-none"
        >
          {workspaces.map((ws) => (
            <option key={ws.id} value={ws.id}>
              {ws.name}
            </option>
          ))}
        </select>
      </div>

      <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-4">
        {navSections.map((section) => (
          <div key={section.label}>
            <div className="mb-1.5 px-2.5 text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
              {section.label}
            </div>
            <div className="space-y-0.5">
              {section.items.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  onClick={() => setSidebarOpen(false)}
                  className={({ isActive }) =>
                    classNames(
                      'flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm font-medium transition-colors',
                      isActive
                        ? 'bg-accent-soft text-accent'
                        : 'text-ink-secondary hover:bg-hover hover:text-ink',
                    )
                  }
                >
                  <item.icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </NavLink>
              ))}
            </div>
          </div>
        ))}
      </nav>

      {/* Bottom user info */}
      <div className="border-t border-line p-3">
        <div className="flex items-center gap-2.5 rounded-md bg-elevated/60 px-2.5 py-2">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-sky-500/20 text-xs font-semibold text-sky-400">
            {(user?.name || 'U').charAt(0).toUpperCase()}
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-xs font-medium text-ink">{user?.name}</div>
            <div className="truncate text-[11px] text-ink-muted">{user?.email}</div>
          </div>
          <button
            type="button"
            onClick={logout}
            title="Sign out"
            className="rounded p-1.5 text-ink-muted hover:bg-hover hover:text-rose-400"
          >
            <LogOut className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex h-screen overflow-hidden bg-canvas text-ink">
      {/* Desktop sidebar */}
      <aside className="hidden w-60 shrink-0 border-r border-line bg-surface lg:block">
        {renderSidebarContent()}
      </aside>

      {/* Mobile sidebar drawer */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/60"
            onClick={() => setSidebarOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-64 border-r border-line bg-surface">
            {renderSidebarContent()}
          </aside>
        </div>
      )}

      {/* Main content area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center gap-3 border-b border-line bg-surface px-4 lg:px-6">
          <button
            type="button"
            onClick={() => setSidebarOpen(true)}
            className="rounded-md p-1.5 text-ink-secondary hover:bg-hover lg:hidden"
            aria-label="Open navigation"
          >
            <Menu className="h-5 w-5" />
          </button>

          {/* Project filter selector */}
          <select
            aria-label="Filter by project"
            value={selectedProjectId}
            onChange={(e) => setSelectedProjectId(e.target.value)}
            className="hidden max-w-[200px] rounded-md border border-line bg-canvas px-2.5 py-1.5 text-xs font-medium text-ink focus:border-accent focus:outline-none sm:block"
          >
            <option value="">All Projects</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          {/* Global search */}
          <form onSubmit={handleGlobalSearch} className="relative flex-1 max-w-md">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search traces by name, ID, model, or error…"
              className="w-full rounded-md border border-line bg-canvas py-1.5 pl-8 pr-3 text-xs text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none"
            />
          </form>

          <div className="ml-auto flex items-center gap-2">
            {/* Live stream badge */}
            <NavLink
              to="/live"
              className="hidden items-center gap-1.5 rounded-full border border-line bg-elevated px-2.5 py-1 text-[11px] font-medium text-ink-secondary hover:border-line-strong sm:inline-flex"
              title={`Live SSE stream: ${streamStatus}`}
            >
              <span
                className={classNames(
                  'h-1.5 w-1.5 rounded-full',
                  streamStatus === 'connected'
                    ? 'bg-emerald-400'
                    : streamStatus === 'connecting'
                      ? 'bg-amber-400 animate-pulse'
                      : 'bg-slate-500',
                )}
              />
              {streamStatus === 'connected'
                ? 'Live'
                : streamStatus === 'connecting'
                  ? 'Reconnecting'
                  : 'Offline'}
            </NavLink>

            <button
              type="button"
              onClick={toggleTheme}
              className="rounded-md border border-line bg-elevated p-1.5 text-ink-secondary hover:border-line-strong hover:text-ink"
              title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
              aria-label="Toggle theme"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto px-4 py-6 lg:px-8">
          <div className="mx-auto max-w-[1440px]">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
};
