import React, { useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  BookOpen,
  Disc3,
  ExternalLink,
  FlaskConical,
  GitCommit,
  GitCompare,
  Globe,
  Layers,
  LayoutDashboard,
  ListTree,
  LogOut,
  Menu,
  Moon,
  Network,
  PanelLeftClose,
  PanelLeftOpen,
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
      { to: '/tapes', labelKey: 'nav.tapes', icon: Disc3 },
      { to: '/failtape', labelKey: 'nav.failtapeHub', icon: Layers },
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
  const [collapsed, setCollapsed] = useState(false);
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

  const renderSidebarContent = (isCompact = false) => (
    <div className="flex h-full flex-col">
      {/* Brand header */}
      <div
        className={classNames(
          'flex h-16 shrink-0 items-center border-b border-line dark:border-white/[0.08]',
          isCompact ? 'justify-center px-2' : 'justify-between px-5',
        )}
      >
        <Link to="/" className="focus:outline-none" title="AgentTrace AI">
          <BrandLogo size="sm" showWordmark={!isCompact} />
        </Link>
        {!isCompact && (
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="rounded-full p-1.5 text-ink-muted hover:bg-hover lg:hidden"
            aria-label="Close navigation"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Workspace selector */}
      {!isCompact && (
        <div className="border-b border-line px-4 py-3 dark:border-white/[0.07]">
          <select
            aria-label="Select workspace"
            value={workspace?.id || ''}
            onChange={(e) => void switchWorkspace(e.target.value)}
            className="w-full rounded-xl border border-line bg-elevated px-3 py-1.5 text-xs font-medium text-ink transition-colors focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.09] dark:bg-white/[0.04]"
          >
            {workspaces.map((ws) => (
              <option key={ws.id} value={ws.id}>
                {ws.name}
              </option>
            ))}
          </select>
        </div>
      )}

      {/* Navigation */}
      <nav className={classNames('flex-1 overflow-y-auto py-4', isCompact ? 'space-y-2 px-2' : 'space-y-4 px-3')}>
        {navSections.map((section) => (
          <div key={section.labelKey}>
            {!isCompact && (
              <div className="mb-1.5 px-3 font-mono-num text-[9.5px] font-semibold uppercase tracking-[0.16em] text-ink-muted">
                {t(section.labelKey)}
              </div>
            )}
            <div className="space-y-0.5">
              {section.items.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  title={isCompact ? t(item.labelKey) : undefined}
                  onClick={() => setSidebarOpen(false)}
                  className={({ isActive }) =>
                    classNames(
                      'group relative flex items-center rounded-xl border text-[12.5px] font-medium transition-all',
                      isCompact ? 'justify-center px-0 py-2' : 'gap-2.5 px-3 py-1.5',
                      isActive
                        ? 'border-emerald-500/20 bg-accent-soft text-accent dark:border-emerald-400/25 dark:bg-emerald-500/[0.11] dark:text-emerald-300'
                        : 'border-transparent text-ink-secondary hover:bg-elevated hover:text-ink dark:hover:bg-white/[0.045] dark:hover:text-white',
                    )
                  }
                >
                  {({ isActive }) => (
                    <>
                      {isActive && (
                        <span
                          aria-hidden="true"
                          className="absolute left-0 top-1/2 h-4 w-[3px] -translate-y-1/2 rounded-r-full bg-emerald-500 dark:bg-emerald-400 dark:shadow-[0_0_12px_rgba(52,211,153,0.85)]"
                        />
                      )}
                      <item.icon className={classNames('h-3.5 w-3.5 shrink-0', isActive && 'dark:text-emerald-300')} />
                      {!isCompact && <span className="truncate">{t(item.labelKey)}</span>}
                    </>
                  )}
                </NavLink>
              ))}
              {section.labelKey === 'nav.developers' && (
                <a
                  href={`${API_BASE_URL}/docs`}
                  target="_blank"
                  rel="noreferrer"
                  title={isCompact ? t('nav.apiDocs') : undefined}
                  className={classNames(
                    'flex items-center rounded-xl border border-transparent text-[12.5px] font-medium text-ink-secondary transition-colors hover:bg-elevated hover:text-ink dark:hover:bg-white/[0.045] dark:hover:text-white',
                    isCompact ? 'justify-center px-0 py-2' : 'gap-2.5 px-3 py-1.5',
                  )}
                >
                  <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                  {!isCompact && <span className="truncate">{t('nav.apiDocs')}</span>}
                </a>
              )}
            </div>
          </div>
        ))}
      </nav>

      {/* Collapse toggle (desktop) + User card */}
      <div className="border-t border-line p-3 dark:border-white/[0.07]">
        <button
          type="button"
          onClick={() => setCollapsed((prev) => !prev)}
          className={classNames(
            'mb-2 hidden w-full items-center rounded-xl px-2.5 py-1.5 text-[11px] font-medium text-ink-muted transition-colors hover:bg-elevated hover:text-ink dark:hover:bg-white/[0.045] lg:flex',
            isCompact ? 'justify-center' : 'justify-between',
          )}
          title={isCompact ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-label={isCompact ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {!isCompact && <span>Collapse rail</span>}
          {isCompact ? (
            <PanelLeftOpen className="h-3.5 w-3.5" />
          ) : (
            <PanelLeftClose className="h-3.5 w-3.5" />
          )}
        </button>

        <div
          className={classNames(
            'flex items-center rounded-2xl border border-line bg-elevated dark:border-white/[0.08] dark:bg-white/[0.03]',
            isCompact ? 'flex-col gap-2 px-1.5 py-2' : 'gap-2.5 px-3 py-2',
          )}
        >
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-emerald-400/30 bg-emerald-500/15 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
            {(user?.name || 'U').charAt(0).toUpperCase()}
          </div>
          {!isCompact && (
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs font-semibold text-ink">{user?.name}</div>
              <div className="truncate text-[10px] text-ink-muted">{user?.email}</div>
            </div>
          )}
          <button
            type="button"
            onClick={() => {
              logout();
              navigate('/');
            }}
            title="Sign out"
            aria-label="Sign out"
            className="rounded-full p-1.5 text-ink-muted transition-colors hover:bg-hover hover:text-rose-600 dark:hover:bg-rose-500/15 dark:hover:text-rose-300"
          >
            <LogOut className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="bg-black-glass-stage relative flex h-screen overflow-hidden text-ink">
      {/* Subtle architectural diagonal light streak & ambient emerald edge glow (dark mode only) */}
      <div
        aria-hidden="true"
        className="ambient-light-streak -top-24 left-[18%] h-[420px] w-[260px] rotate-[28deg] rounded-full"
        style={{
          background:
            'linear-gradient(180deg, rgba(255,255,255,0.065) 0%, rgba(52,211,153,0.04) 52%, transparent 100%)',
        }}
      />
      <div
        aria-hidden="true"
        className="ambient-light-streak -bottom-28 right-[10%] h-[340px] w-[340px] rounded-full"
        style={{
          background:
            'radial-gradient(circle, rgba(16,185,129,0.12) 0%, rgba(16,185,129,0) 70%)',
        }}
      />

      {/* Desktop Sidebar Rail */}
      <aside
        className={classNames(
          'relative z-20 hidden shrink-0 border-r border-line bg-surface transition-[width] duration-200 dark:border-white/[0.08] dark:bg-[#070a08]/88 dark:backdrop-blur-2xl lg:block',
          collapsed ? 'w-[74px]' : 'w-64',
        )}
      >
        {renderSidebarContent(collapsed)}
      </aside>

      {/* Mobile Drawer */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-[3px]"
            onClick={() => setSidebarOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-72 border-r border-line bg-surface shadow-float dark:border-white/[0.1] dark:bg-[#080c0a]/95 dark:backdrop-blur-2xl">
            {renderSidebarContent(false)}
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="relative z-10 flex min-w-0 flex-1 flex-col">
        <header className="flex h-16 shrink-0 items-center gap-3 border-b border-line bg-surface/90 px-4 backdrop-blur-xl dark:border-white/[0.08] dark:bg-[#070a08]/72 lg:px-7">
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
            className="hidden max-w-[190px] rounded-full border border-line bg-elevated px-3.5 py-1.5 text-xs font-medium text-ink transition-colors focus:border-emerald-500/60 focus:outline-none dark:border-white/[0.09] dark:bg-white/[0.04] sm:block"
          >
            <option value="">{t('common.allProjects')}</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <form onSubmit={handleGlobalSearch} className="relative max-w-md flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('common.search')}
              className="w-full rounded-full border border-line bg-elevated py-1.5 pl-9 pr-4 text-xs text-ink placeholder:text-ink-muted transition-all focus:border-emerald-500/60 focus:bg-surface focus:outline-none focus:ring-2 focus:ring-emerald-500/15 dark:border-white/[0.09] dark:bg-white/[0.04] dark:focus:bg-[#0d120f]"
            />
          </form>

          <div className="ml-auto flex items-center gap-2">
            <label className="hidden items-center gap-1.5 rounded-full border border-line bg-elevated px-2.5 py-1 text-[11px] text-ink-secondary dark:border-white/[0.09] dark:bg-white/[0.04] md:inline-flex">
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
              className={classNames(
                'hidden items-center gap-2 rounded-full border px-3 py-1.5 text-[11px] font-medium transition-all sm:inline-flex',
                streamStatus === 'connected'
                  ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:border-emerald-400/25 dark:bg-emerald-500/[0.09] dark:text-emerald-300'
                  : 'border-line bg-elevated text-ink-secondary hover:border-emerald-500/35 dark:border-white/[0.09] dark:bg-white/[0.04]',
              )}
              title={`Live SSE stream: ${streamStatus}`}
            >
              <span className="relative flex h-2 w-2">
                {streamStatus === 'connected' && (
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />
                )}
                <span
                  className={classNames(
                    'relative inline-flex h-2 w-2 rounded-full',
                    streamStatus === 'connected'
                      ? 'bg-emerald-500 dark:bg-emerald-400'
                      : streamStatus === 'connecting'
                        ? 'bg-amber-400 animate-pulse'
                        : 'bg-stone-500',
                  )}
                />
              </span>
              {streamStatus === 'connected'
                ? t('common.live')
                : streamStatus === 'connecting'
                  ? t('common.reconnecting')
                  : t('common.offline')}
            </NavLink>

            <button
              type="button"
              onClick={toggleTheme}
              className="rounded-full border border-line bg-elevated p-2 text-ink-secondary transition-all hover:border-emerald-500/30 hover:text-ink dark:border-white/[0.09] dark:bg-white/[0.04] dark:hover:text-emerald-300"
              title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
              aria-label="Toggle theme"
            >
              {theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
            </button>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto px-4 py-7 lg:px-9">
          <div className="mx-auto max-w-[1440px]">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
};
