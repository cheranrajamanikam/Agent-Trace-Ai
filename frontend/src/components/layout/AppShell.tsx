import React, { useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  BookOpen,
  ExternalLink,
  FlaskConical,
  GitCommit,
  GitCompare,
  Globe,
  LayoutDashboard,
  ListTree,
  LogOut,
  Menu,
  Moon,
  Network,
  Play,
  Plug,
  Radio,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Sun,
  Wrench,
  X,
} from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { useI18n } from '../../i18n/I18nContext';
import { LOCALE_OPTIONS, type Locale } from '../../i18n/translations';
import { API_BASE_URL, api } from '../../services/api';
import { classNames } from '../../utils/format';
import { BrandLogo } from '../ui/BrandLogo';

interface NavItem {
  to: string;
  labelKey: string;
  icon: React.ComponentType<{ className?: string }>;
  end?: boolean;
}

const navSections: Array<{ labelKey: string; items: NavItem[] }> = [
  {
    labelKey: 'nav.overview',
    items: [
      { to: '/app', labelKey: 'nav.dashboard', icon: LayoutDashboard, end: true },
      { to: '/live', labelKey: 'nav.live', icon: Radio },
    ],
  },
  {
    labelKey: 'nav.observability',
    items: [
      { to: '/traces', labelKey: 'nav.traces', icon: ListTree },
      { to: '/agent-map', labelKey: 'nav.agentMap', icon: Network },
    ],
  },
  {
    labelKey: 'nav.intelligence',
    items: [
      { to: '/intelligence', labelKey: 'nav.failureIntel', icon: AlertTriangle },
      { to: '/copilot', labelKey: 'nav.copilot', icon: Sparkles },
      { to: '/reliability', labelKey: 'nav.reliability', icon: Activity },
      { to: '/changes', labelKey: 'nav.changes', icon: GitCommit },
    ],
  },
  {
    labelKey: 'nav.debugging',
    items: [
      { to: '/replay', labelKey: 'nav.replay', icon: Play },
      { to: '/diff', labelKey: 'nav.diff', icon: GitCompare },
      { to: '/failure-to-fix', labelKey: 'nav.failureToFix', icon: Wrench },
    ],
  },
  {
    labelKey: 'nav.quality',
    items: [
      { to: '/regressions', labelKey: 'nav.regressions', icon: ShieldCheck },
      { to: '/evaluations', labelKey: 'nav.evaluations', icon: FlaskConical },
    ],
  },
  {
    labelKey: 'nav.platform',
    items: [
      { to: '/platform', labelKey: 'nav.platformHub', icon: Plug },
      { to: '/settings', labelKey: 'nav.settings', icon: Settings },
    ],
  },
  {
    labelKey: 'nav.developers',
    items: [{ to: '/app/docs', labelKey: 'nav.docs', icon: BookOpen }],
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
  const { locale, setLocale, t } = useI18n();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const navigate = useNavigate();

  const handleGlobalSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    navigate(q ? `/traces?search=${encodeURIComponent(q)}` : '/traces');
  };

  const handleLocaleChange = (next: Locale) => {
    setLocale(next);
    api.updateLanguagePref(next).catch(() => {});
  };

  const renderSidebarContent = () => (
    <div className="flex h-full flex-col">
      <div className="flex h-16 items-center justify-between border-b border-line px-5">
        <Link to="/" className="focus:outline-none">
          <BrandLogo size="sm" />
        </Link>
        <button
          type="button"
          onClick={() => setSidebarOpen(false)}
          className="rounded-full p-1.5 text-ink-muted hover:bg-hover lg:hidden"
          aria-label="Close navigation"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="border-b border-line px-4 py-3">
        <select
          aria-label="Select workspace"
          value={workspace?.id || ''}
          onChange={(e) => void switchWorkspace(e.target.value)}
          className="w-full rounded-xl border border-line bg-elevated px-3 py-1.5 text-xs font-medium text-ink focus:border-emerald-500 focus:outline-none"
        >
          {workspaces.map((ws) => (
            <option key={ws.id} value={ws.id}>
              {ws.name}
            </option>
          ))}
        </select>
      </div>

      <nav className="flex-1 space-y-4 overflow-y-auto px-3 py-4">
        {navSections.map((section) => (
          <div key={section.labelKey}>
            <div className="mb-1 px-3 font-mono-num text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-muted">
              {t(section.labelKey)}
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
                      'flex items-center gap-2.5 rounded-xl px-3 py-1.5 text-[12.5px] font-medium transition-colors',
                      isActive
                        ? 'bg-accent-soft text-accent'
                        : 'text-ink-secondary hover:bg-elevated hover:text-ink',
                    )
                  }
                >
                  <item.icon className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{t(item.labelKey)}</span>
                </NavLink>
              ))}
              {section.labelKey === 'nav.developers' && (
                <a
                  href={`${API_BASE_URL}/docs`}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center gap-2.5 rounded-xl px-3 py-1.5 text-[12.5px] font-medium text-ink-secondary transition-colors hover:bg-elevated hover:text-ink"
                >
                  <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{t('nav.apiDocs')}</span>
                </a>
              )}
            </div>
          </div>
        ))}
      </nav>

      <div className="border-t border-line p-3.5">
        <div className="flex items-center gap-2.5 rounded-2xl border border-line bg-elevated px-3 py-2">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-obsidian text-xs font-semibold text-emerald-300">
            {(user?.name || 'U').charAt(0).toUpperCase()}
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-xs font-semibold text-ink">{user?.name}</div>
            <div className="truncate text-[10px] text-ink-muted">{user?.email}</div>
          </div>
          <button
            type="button"
            onClick={() => {
              logout();
              navigate('/');
            }}
            title="Sign out"
            className="rounded-full p-1.5 text-ink-muted transition-colors hover:bg-hover hover:text-rose-600"
          >
            <LogOut className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex h-screen overflow-hidden bg-canvas text-ink">
      <aside className="hidden w-64 shrink-0 border-r border-line bg-surface lg:block">
        {renderSidebarContent()}
      </aside>

      {sidebarOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/40 backdrop-blur-[2px]"
            onClick={() => setSidebarOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-72 border-r border-line bg-surface shadow-float">
            {renderSidebarContent()}
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-16 shrink-0 items-center gap-3 border-b border-line bg-surface/90 px-4 backdrop-blur-sm lg:px-7">
          <button
            type="button"
            onClick={() => setSidebarOpen(true)}
            className="rounded-full p-2 text-ink-secondary hover:bg-elevated lg:hidden"
            aria-label="Open navigation"
          >
            <Menu className="h-5 w-5" />
          </button>

          <select
            aria-label="Filter by project"
            value={selectedProjectId}
            onChange={(e) => setSelectedProjectId(e.target.value)}
            className="hidden max-w-[190px] rounded-full border border-line bg-elevated px-3.5 py-1.5 text-xs font-medium text-ink focus:border-emerald-500 focus:outline-none sm:block"
          >
            <option value="">{t('common.allProjects')}</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <form onSubmit={handleGlobalSearch} className="relative flex-1 max-w-md">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('common.search')}
              className="w-full rounded-full border border-line bg-elevated py-1.5 pl-9 pr-4 text-xs text-ink placeholder:text-ink-muted focus:border-emerald-500 focus:bg-surface focus:outline-none"
            />
          </form>

          <div className="ml-auto flex items-center gap-2">
            <label className="hidden items-center gap-1.5 rounded-full border border-line bg-elevated px-2.5 py-1 text-[11px] text-ink-secondary md:inline-flex">
              <Globe className="h-3.5 w-3.5 text-accent" />
              <select
                aria-label={t('common.language')}
                value={locale}
                onChange={(e) => handleLocaleChange(e.target.value as Locale)}
                className="bg-transparent text-[11px] font-medium text-ink focus:outline-none"
              >
                {LOCALE_OPTIONS.map((opt) => (
                  <option key={opt.code} value={opt.code}>
                    {opt.code.toUpperCase()}
                  </option>
                ))}
              </select>
            </label>

            <NavLink
              to="/live"
              className="hidden items-center gap-1.5 rounded-full border border-line bg-elevated px-3 py-1.5 text-[11px] font-medium text-ink-secondary transition-colors hover:border-emerald-500/35 sm:inline-flex"
              title={`Live SSE stream: ${streamStatus}`}
            >
              <span
                className={classNames(
                  'h-1.5 w-1.5 rounded-full',
                  streamStatus === 'connected'
                    ? 'bg-emerald-500'
                    : streamStatus === 'connecting'
                      ? 'bg-amber-500 animate-pulse'
                      : 'bg-stone-400',
                )}
              />
              {streamStatus === 'connected'
                ? t('common.live')
                : streamStatus === 'connecting'
                  ? t('common.reconnecting')
                  : t('common.offline')}
            </NavLink>

            <button
              type="button"
              onClick={toggleTheme}
              className="rounded-full border border-line bg-elevated p-2 text-ink-secondary transition-colors hover:border-line-strong hover:text-ink"
              title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
              aria-label="Toggle theme"
            >
              {theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
            </button>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto px-4 py-7 lg:px-9">
          <div className="mx-auto max-w-[1400px]">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
};
