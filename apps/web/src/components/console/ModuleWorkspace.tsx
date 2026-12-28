'use client';

import type { CSSProperties } from 'react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import type { NavMatch } from '@/lib/contracts';
import { RefreshCw, Sparkles } from 'lucide-react';

export default function ModuleWorkspace({ match }: { match: NavMatch }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const tabParam = searchParams.get('tab');
  const activeTabKey =
    match.tab?.key ??
    (tabParam && match.item.tabs.some((tab) => tab.key === tabParam) ? tabParam : match.item.tabs[0]?.key ?? '');
  const activeTab = match.item.tabs.find((tab) => tab.key === activeTabKey);

  return (
    <div className="console-page" style={{ '--module-accent': match.group.accent } as CSSProperties}>
      <header className="console-page-head">
        <div>
          <span className="console-page-eyebrow">{match.group.label}</span>
          <h1>{match.item.label}</h1>
          <p>
            {activeTab ? `${activeTab.label} · ` : ''}
            {match.group.label} workspace in the VocalHive Super Admin console.
          </p>
        </div>
        <div className="console-page-actions">
          <span className="console-soon-pill">
            <Sparkles size={13} aria-hidden="true" /> Console shell
          </span>
          <button type="button" className="console-btn console-btn-secondary" onClick={() => window.location.reload()}>
            <RefreshCw size={14} aria-hidden="true" /> Refresh
          </button>
        </div>
      </header>

      <nav className="console-tabs" aria-label={`${match.item.label} tabs`}>
        {match.item.tabs.map((tab) => {
          const href = tab.href ?? `${match.item.href}?tab=${tab.key}`;
          const active = tab.key === activeTabKey;
          return (
            <Link
              key={tab.key}
              href={href}
              className={`console-tab ${active ? 'is-active' : ''}`}
              aria-current={active ? 'page' : undefined}
            >
              {tab.label}
            </Link>
          );
        })}
      </nav>

      <section className="console-empty-card">
        <img src="/assets/illustrations/onboarding.svg" alt="" className="console-empty-art" />
        <div className="console-empty-copy">
          <span className="console-page-eyebrow">Connected route</span>
          <h2>{activeTab?.label ?? match.item.label}</h2>
          <p>
            This page uses the shared console frame, breadcrumbs, active navigation and tab routing. The live data
            views and actions for {match.group.label} arrive in the next module phase.
          </p>
          <div className="console-route-chip">
            <span>Route</span>
            <code>{pathname}</code>
          </div>
        </div>
      </section>
    </div>
  );
}
