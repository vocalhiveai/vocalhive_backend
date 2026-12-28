'use client';

import { useEffect } from 'react';
import { reportClientError } from '@/lib/report-error';

export default function ConsoleError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    reportClientError(error);
  }, [error]);

  return (
    <div className="console-page">
      <section className="console-empty-card console-error-card" role="alert">
        <img src="/assets/illustrations/error-state.svg" alt="" className="console-empty-art" />
        <div className="console-empty-copy">
          <span className="console-page-eyebrow">Something went wrong</span>
          <h2>This page could not load</h2>
          <p>{error.message || 'An unexpected error occurred while opening this console page.'}</p>
          <div className="console-page-actions">
            <button type="button" className="console-btn console-btn-primary" onClick={reset}>
              Try again
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
