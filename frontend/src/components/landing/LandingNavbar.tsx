import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, Github, Menu, X } from 'lucide-react';
import { BrandLogo } from '../ui/BrandLogo';
import { useApp } from '../../contexts/AppContext';

const GITHUB_URL = 'https://github.com/cheranrajamanikam/Agent-Trace-Ai';

const NAV_LINKS = [
  { label: 'Product', href: '#product' },
  { label: 'Features', href: '#features' },
  { label: 'How It Works', href: '#how-it-works' },
  { label: 'Docs', to: '/docs' },
  { label: 'GitHub', href: GITHUB_URL, external: true },
];

export const LandingNavbar: React.FC = () => {
  const { user } = useApp();
  const [open, setOpen] = useState(false);

  return (
    <header className="fixed inset-x-0 top-4 z-50 px-4">
      <div className="mx-auto max-w-5xl">
        <nav
          aria-label="Primary navigation"
          className="flex h-14 items-center justify-between rounded-full border border-white/10 bg-[#111312]/95 px-4 shadow-float backdrop-blur-md sm:px-5"
        >
          <Link to="/" className="shrink-0 focus:outline-none">
            <BrandLogo variant="light" size="sm" />
          </Link>

          <div className="hidden items-center gap-6 md:flex">
            {NAV_LINKS.map((item) =>
              item.to ? (
                <Link
                  key={item.label}
                  to={item.to}
                  className="text-xs font-medium text-stone-300 transition-colors hover:text-white"
                >
                  {item.label}
                </Link>
              ) : (
                <a
                  key={item.label}
                  href={item.href}
                  target={item.external ? '_blank' : undefined}
                  rel={item.external ? 'noreferrer' : undefined}
                  className="inline-flex items-center gap-1 text-xs font-medium text-stone-300 transition-colors hover:text-white"
                >
                  {item.external && <Github className="h-3.5 w-3.5" />}
                  {item.label}
                </a>
              ),
            )}
          </div>

          <div className="hidden items-center gap-2 md:flex">
            {user ? (
              <Link
                to="/app"
                className="inline-flex items-center gap-1.5 rounded-full bg-emerald-400 px-4 py-1.5 text-xs font-semibold text-[#0a1410] transition-colors hover:bg-emerald-300"
              >
                Open Dashboard
                <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
            ) : (
              <>
                <Link
                  to="/auth"
                  className="rounded-full px-3.5 py-1.5 text-xs font-medium text-stone-200 transition-colors hover:text-white"
                >
                  Sign In
                </Link>
                <Link
                  to="/auth"
                  className="inline-flex items-center gap-1 rounded-full bg-white px-4 py-1.5 text-xs font-semibold text-[#111312] transition-colors hover:bg-emerald-100"
                >
                  Explore
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </Link>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            className="rounded-full p-2 text-stone-200 hover:bg-white/10 md:hidden"
            aria-label="Toggle menu"
          >
            {open ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
        </nav>

        {/* Mobile menu */}
        {open && (
          <div className="mt-2 space-y-1 rounded-2xl border border-white/10 bg-[#111312]/95 p-3 shadow-float backdrop-blur-md md:hidden">
            {NAV_LINKS.map((item) =>
              item.to ? (
                <Link
                  key={item.label}
                  to={item.to}
                  onClick={() => setOpen(false)}
                  className="block rounded-xl px-3.5 py-2 text-sm text-stone-200 hover:bg-white/10"
                >
                  {item.label}
                </Link>
              ) : (
                <a
                  key={item.label}
                  href={item.href}
                  target={item.external ? '_blank' : undefined}
                  rel={item.external ? 'noreferrer' : undefined}
                  onClick={() => setOpen(false)}
                  className="block rounded-xl px-3.5 py-2 text-sm text-stone-200 hover:bg-white/10"
                >
                  {item.label}
                </a>
              ),
            )}
            <div className="mt-2 border-t border-white/10 pt-2">
              <Link
                to={user ? '/app' : '/auth'}
                onClick={() => setOpen(false)}
                className="flex w-full items-center justify-center gap-1.5 rounded-full bg-emerald-400 px-4 py-2 text-sm font-semibold text-[#0a1410]"
              >
                {user ? 'Open Dashboard' : 'Sign In / Explore'}
                <ArrowUpRight className="h-4 w-4" />
              </Link>
            </div>
          </div>
        )}
      </div>
    </header>
  );
};
