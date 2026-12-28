'use client';

import { useEffect } from 'react';
import { reportClientError } from '@/lib/report-error';

export default function GlobalError({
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
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: '100vh',
          display: 'grid',
          placeItems: 'center',
          padding: 24,
          fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
          color: '#0f1f3d',
          background: '#f4f6fc',
        }}
      >
        <div
          style={{
            maxWidth: 520,
            padding: 32,
            border: '1px solid #e2e8f3',
            borderRadius: 16,
            background: '#ffffff',
            textAlign: 'center',
          }}
        >
          <h1 style={{ margin: '0 0 10px', fontSize: 22 }}>VocalHive console could not load</h1>
          <p style={{ margin: '0 0 20px', color: '#64748b', fontSize: 14, lineHeight: 1.5 }}>
            {error.message || 'An unexpected error occurred.'}
          </p>
          <button
            type="button"
            onClick={reset}
            style={{
              padding: '10px 18px',
              border: 0,
              borderRadius: 10,
              background: '#e05e00',
              color: '#ffffff',
              fontSize: 14,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Try again
          </button>
        </div>
      </body>
    </html>
  );
}
