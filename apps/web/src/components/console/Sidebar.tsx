'use client';

import { useEffect, useRef, useState, type CSSProperties } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { findNavItemByPath, navigation } from '@/lib/contracts';
import { ChevronDown, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { filterNavigation } from '@/lib/nav-permissions';
import { NAV_ICONS } from './icons';

const COLLAPSED_KEY = 'vh.sidebar.collapsed';
const CLOSED_GROUPS_KEY = 'vh.sidebar.closedGroups';

function persistClosedGroups(groups: Record<string, boolean>) {
  try {
    window.localStorage.setItem(CLOSED_GROUPS_KEY, JSON.stringify(groups));
  } catch {
    // Storage may be blocked; the toggle still works for this page.
  }
}

export default function Sidebar({ permissions }: { permissions: readonly string[] }) {
  const pathname = usePathname();
  const match = findNavItemByPath(pathname);
  const groups = filterNavigation(navigation, permissions);
  const [collapsed, setCollapsed] = useState(false);
  const [closedGroups, setClosedGroups] = useState<Record<string, boolean>>({});
  const navRef = useRef<HTMLElement | null>(null);
  const lastPathRef = useRef<string | null>(null);
  const activeGroupId = match?.group.id;

  useEffect(() => {
    try {
      if (window.localStorage.getItem(COLLAPSED_KEY) === '1') setCollapsed(true);
      const stored = window.localStorage.getItem(CLOSED_GROUPS_KEY);
      if (stored) {
        const parsed: unknown = JSON.parse(stored);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          const next = { ...(parsed as Record<string, boolean>) };
          // The active group opens on load so the current page stays visible.
          if (activeGroupId) delete next[activeGroupId];
          setClosedGroups(next);
        }
      }
    } catch {
      // Ignore unavailable or malformed localStorage values.
    }
    // Restore saved UI state once on mount.
  }, []);

  function toggleCollapsed() {
    setCollapsed((previous) => {
      const next = !previous;
      try {
        window.localStorage.setItem(COLLAPSED_KEY, next ? '1' : '0');
      } catch {
        // Storage may be blocked; the toggle still works for this page.
      }
      return next;
    });
  }

  // On navigation, open the active group, then keep the active item visible inside the nav.
  useEffect(() => {
    if (!activeGroupId) return;
    const pathChanged = lastPathRef.current !== pathname;
    lastPathRef.current = pathname;
    if (pathChanged && closedGroups[activeGroupId]) {
      setClosedGroups((previous) => {
        if (!previous[activeGroupId]) return previous;
        const next = { ...previous, [activeGroupId]: false };
        persistClosedGroups(next);
        return next;
      });
      return;
    }
    const nav = navRef.current;
    const active = nav?.querySelector<HTMLElement>('.console-item.is-active');
    if (!nav || !active) return;
    const navRect = nav.getBoundingClientRect();
    const itemRect = active.getBoundingClientRect();
    if (itemRect.top < navRect.top) nav.scrollTop -= navRect.top - itemRect.top + 8;
    else if (itemRect.bottom > navRect.bottom) nav.scrollTop += itemRect.bottom - navRect.bottom + 8;
  }, [pathname, collapsed, closedGroups, activeGroupId]);

  function toggleGroup(groupId: string) {
    setClosedGroups((previous) => {
      const next = { ...previous, [groupId]: !previous[groupId] };
      persistClosedGroups(next);
      return next;
    });
  }

  return (
    <aside className={`console-sidebar ${collapsed ? 'is-collapsed' : ''}`} aria-label="Sidebar">
      <div className="console-sidebar-brand">
        <Link href="/dashboard" className="console-brand-link" aria-label="VocalHive dashboard">
          <img src="/assets/brand/vocalhive-logo.svg" alt="" className="console-brand-logo" />
        </Link>
        <button
          type="button"
          className="console-collapse-btn"
          onClick={toggleCollapsed}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-expanded={!collapsed}
          aria-controls="console-nav"
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {collapsed ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
        </button>
      </div>

      <nav className="console-nav" id="console-nav" aria-label="Super Admin navigation" ref={navRef}>
        {groups.map((group) => {
          const showItems = collapsed || !closedGroups[group.id];
          const hasActive = match?.group.id === group.id;
          const listId = `console-group-${group.id}`;
          const groupLabel = (
            <>
              <span className="console-group-dot" aria-hidden="true" />
              <span className="console-group-label">{group.label}</span>
              <span className="console-group-count">{group.items.length}</span>
              <ChevronDown
                size={14}
                className={`console-group-chevron ${showItems ? 'is-open' : ''}`}
                aria-hidden="true"
              />
            </>
          );
          return (
            <section
              key={group.id}
              className={`console-group ${hasActive ? 'has-active' : ''}`}
              style={{ '--group-accent': group.accent } as CSSProperties}
            >
              {collapsed ? (
                <div className="console-group-toggle" title={group.label}>
                  {groupLabel}
                </div>
              ) : (
                <button
                  type="button"
                  className="console-group-toggle"
                  onClick={() => toggleGroup(group.id)}
                  aria-expanded={showItems}
                  aria-controls={listId}
                  title={group.label}
                >
                  {groupLabel}
                </button>
              )}
              {showItems && (
                <ul className="console-items" id={listId}>
                  {group.items.map((item) => {
                    const Icon = NAV_ICONS[item.icon] ?? NAV_ICONS.shield;
                    const active = hasActive && match?.item.key === item.key;
                    return (
                      <li key={item.key}>
                        <Link
                          href={item.href}
                          className={`console-item ${active ? 'is-active' : ''}`}
                          aria-current={active ? 'page' : undefined}
                          aria-label={collapsed ? item.label : undefined}
                          title={collapsed ? item.label : undefined}
                        >
                          <span className="console-item-icon" aria-hidden="true">
                            <Icon size={16} strokeWidth={1.9} />
                          </span>
                          <span className="console-item-label">{item.label}</span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          );
        })}
      </nav>

      <div className="console-sidebar-foot">
        <span className="console-sidebar-dot" aria-hidden="true" />
        <span>
          {groups.length} of 7 modules available
        </span>
      </div>
    </aside>
  );
}
