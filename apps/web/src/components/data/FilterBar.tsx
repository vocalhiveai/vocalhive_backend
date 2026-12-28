'use client';

import type { FormEvent, ReactNode } from 'react';
import { RotateCcw, SlidersHorizontal } from 'lucide-react';

export interface FilterBarProps {
  children: ReactNode;
  onSubmit: () => void;
  onReset?: () => void;
  actions?: ReactNode;
  label?: string;
}

/** Shared filter form for list pages. Pressing Enter applies the filters. */
export default function FilterBar({ children, onSubmit, onReset, actions, label = 'List filters' }: FilterBarProps) {
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onSubmit();
  }

  return (
    <form className="filter-bar" role="search" aria-label={label} onSubmit={submit}>
      <span className="filter-bar-icon" aria-hidden="true">
        <SlidersHorizontal size={15} />
      </span>
      <div className="filter-bar-fields">{children}</div>
      <div className="filter-bar-actions">
        {actions}
        {onReset && (
          <button type="button" className="console-btn console-btn-secondary" onClick={onReset}>
            <RotateCcw size={14} aria-hidden="true" /> Reset
          </button>
        )}
        <button type="submit" className="console-btn console-btn-primary">
          Apply
        </button>
      </div>
    </form>
  );
}
