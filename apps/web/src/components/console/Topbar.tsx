'use client';

import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { findNavItemByPath, navigation, type NavGroup } from '@/lib/contracts';
import { filterNavigation } from '@/lib/nav-permissions';
import { Bell, ChevronDown, CircleHelp, LogOut, Search, Shield, UserRound, X } from 'lucide-react';
import type { AuthAdmin } from '@/lib/api-client';

interface CommandEntry {
  key: string;
  label: string;
  group: string;
  hint: string;
  href: string;
}

function buildCommands(groups: readonly NavGroup[]): CommandEntry[] {
  return groups.flatMap((group) =>
    group.items.flatMap((item) => {
      const itemEntry: CommandEntry = {
        key: `${group.id}:${item.key}`,
        label: item.label,
        group: group.label,
        hint: 'Page',
        href: item.href,
      };
      const tabEntries = item.tabs
        .filter((tab) => tab.key !== item.tabs[0]?.key || tab.href !== undefined)
        .map<CommandEntry>((tab) => ({
          key: `${group.id}:${item.key}:${tab.key}`,
          label: `${item.label} · ${tab.label}`,
          group: group.label,
          hint: 'Tab',
          href: tab.href ?? `${item.href}?tab=${tab.key}`,
        }));
      return [itemEntry, ...tabEntries];
    }),
  );
}

export default function Topbar({
  admin,
  permissions,
  onLogout,
  loggingOut,
}: {
  admin: AuthAdmin;
  permissions: readonly string[];
  onLogout: () => void;
  loggingOut: boolean;
}) {
  const commands = useMemo(
    () => buildCommands(filterNavigation(navigation, permissions)),
    [permissions],
  );
  const router = useRouter();
  const pathname = usePathname();
  const match = findNavItemByPath(pathname);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);
  const paletteInputRef = useRef<HTMLInputElement | null>(null);
  const paletteWasOpen = useRef(false);
  const searchTriggerRef = useRef<HTMLButtonElement | null>(null);
  const avatarButtonRef = useRef<HTMLButtonElement | null>(null);
  const menuWasOpen = useRef(false);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPaletteOpen((value) => !value);
        setMenuOpen(false);
      }
      if (event.key === 'Escape') {
        setPaletteOpen(false);
        setMenuOpen(false);
      }
      }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (paletteOpen) {
      paletteWasOpen.current = true;
      paletteInputRef.current?.focus();
    } else {
      setQuery('');
      if (paletteWasOpen.current) {
        paletteWasOpen.current = false;
        searchTriggerRef.current?.focus();
      }
    }
  }, [paletteOpen]);

  useEffect(() => {
    if (menuOpen) {
      menuWasOpen.current = true;
    } else if (menuWasOpen.current) {
      menuWasOpen.current = false;
      avatarButtonRef.current?.focus();
    }
  }, [menuOpen]);

  const results = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return commands.slice(0, 9);
    return commands
      .filter((entry) => `${entry.label} ${entry.group} ${entry.hint}`.toLowerCase().includes(needle))
      .slice(0, 14);
  }, [commands, query]);

  const lastResultIndex = Math.max(results.length - 1, 0);
  const activeResultIndex = Math.min(activeIndex, lastResultIndex);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, paletteOpen]);

  function closePalette() {
    setPaletteOpen(false);
  }

  function openCommand(entry: CommandEntry | undefined) {
    if (!entry) return;
    closePalette();
    router.push(entry.href);
  }

  function onPaletteKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((index) => Math.min(Math.min(index, lastResultIndex) + 1, lastResultIndex));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((index) => Math.max(Math.min(index, lastResultIndex) - 1, 0));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      openCommand(results[activeResultIndex]);
    }
  }

  function onPaletteDialogKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'Tab') return;
    const focusable = Array.from(
      event.currentTarget.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled])'),
    );
    if (focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  const initials = (admin.fullName || admin.email)
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
  const roleLabel = admin.roles[0]?.name ?? admin.roles[0]?.key ?? 'Admin';
  const tab = match?.tab;

  return (
    <>
      <header className="console-topbar">
        <nav className="console-breadcrumbs" aria-label="Breadcrumb">
          {match ? (
            <>
              <span className="console-crumb-group">{match.group.label}</span>
              <span className="console-crumb-sep" aria-hidden="true">
                /
              </span>
              <Link href={match.item.href} className="console-crumb-link">
                {match.item.label}
              </Link>
              {tab && (
                <>
                  <span className="console-crumb-sep" aria-hidden="true">
                    /
                  </span>
                  <span className="console-crumb-current">{tab.label}</span>
                </>
              )}
            </>
          ) : (
            <span className="console-crumb-current">Console</span>
          )}
        </nav>

        <div className="console-topbar-actions">
          <button
            ref={searchTriggerRef}
            type="button"
            className="console-search-trigger"
            onClick={() => setPaletteOpen(true)}
            aria-haspopup="dialog"
            aria-expanded={paletteOpen}
          >
            <Search size={15} aria-hidden="true" />
            <span>Search pages and tabs</span>
            <kbd>Ctrl K</kbd>
          </button>
          <Link href="/operations/notifications" className="console-icon-btn" aria-label="Notifications" title="Notifications">
            <Bell size={18} />
            <span className="console-notify-dot" aria-hidden="true" />
          </Link>
          <Link href="/operations/support" className="console-icon-btn" aria-label="Help and support" title="Help and support">
            <CircleHelp size={18} />
          </Link>
          <div className="console-avatar-wrap">
            <button
              ref={avatarButtonRef}
              type="button"
              className="console-avatar-btn"
              onClick={() => setMenuOpen((value) => !value)}
              aria-expanded={menuOpen}
              aria-controls="console-account-menu"
            >
              <span className="console-avatar" aria-hidden="true">
                {initials || <UserRound size={16} />}
              </span>
              <span className="console-avatar-copy">
                <strong>{admin.fullName || admin.email}</strong>
                <span>{roleLabel}</span>
              </span>
              <ChevronDown size={14} aria-hidden="true" />
            </button>
            {menuOpen && (
              <>
                <button
                  type="button"
                  className="console-menu-backdrop"
                  aria-label="Close account menu"
                  onClick={() => setMenuOpen(false)}
                />
                <div className="console-avatar-menu" id="console-account-menu">
                  <div className="console-avatar-menu-head">
                    <strong>{admin.fullName || 'Admin'}</strong>
                    <span>{admin.email}</span>
                    <span className="console-role-badge">
                      <Shield size={12} /> {roleLabel}
                    </span>
                  </div>
                  <Link href="/platform/security" className="console-menu-item" onClick={() => setMenuOpen(false)}>
                    <Shield size={15} /> Security and sessions
                  </Link>
                  <button
                    type="button"
                    className="console-menu-item is-danger"
                    onClick={() => {
                      setMenuOpen(false);
                      onLogout();
                    }}
                    disabled={loggingOut}
                  >
                    <LogOut size={15} /> {loggingOut ? 'Signing out…' : 'Sign out'}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </header>

      {paletteOpen && (
        <div className="console-palette-backdrop" role="presentation" onClick={closePalette}>
          <div
            className="console-palette"
            role="dialog"
            aria-modal="true"
            aria-label="Command palette"
            onClick={(event) => event.stopPropagation()}
            onKeyDown={onPaletteDialogKeyDown}
          >
            <div className="console-palette-search">
              <Search size={18} aria-hidden="true" />
              <input
                ref={paletteInputRef}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={onPaletteKeyDown}
                placeholder="Jump to a page or tab…"
                aria-label="Search pages and tabs"
                role="combobox"
                aria-expanded={true}
                aria-autocomplete="list"
                aria-controls="console-palette-results"
                aria-activedescendant={results[activeResultIndex] ? `console-palette-item-${activeResultIndex}` : undefined}
              />
              <button type="button" className="console-palette-close" onClick={closePalette} aria-label="Close command palette">
                <X size={16} aria-hidden="true" />
              </button>
            </div>
            <div className="console-palette-results" id="console-palette-results" role="listbox">
              {results.length === 0 ? (
                <div className="console-palette-empty">No pages match “{query}”.</div>
              ) : (
                results.map((entry, index) => (
                  <Link
                    key={entry.key}
                    id={`console-palette-item-${index}`}
                    href={entry.href}
                    role="option"
                    aria-selected={index === activeResultIndex}
                    className={`console-palette-item ${index === activeResultIndex ? 'is-active' : ''}`}
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={closePalette}
                  >
                    <span>
                      <strong>{entry.label}</strong>
                      <small>{entry.group}</small>
                    </span>
                    <span className="console-palette-hint">{entry.hint}</span>
                  </Link>
                ))
              )}
            </div>
            <div className="console-palette-foot">
              <span>
                <kbd>Enter</kbd> open
              </span>
              <span>
                <kbd>Esc</kbd> close
              </span>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
