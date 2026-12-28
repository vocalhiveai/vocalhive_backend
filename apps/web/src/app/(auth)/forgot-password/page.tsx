import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'Forgot password',
  description: 'Recover access to the VocalHive Super Admin console.',
  robots: { index: false, follow: false },
};

export default function ForgotPasswordPage() {
  return (
    <main className="setup-auth-shell setup-center">
      <div className="setup-card setup-state-card auth-recovery-card">
        <img src="/assets/brand/vocalhive-logo.svg" alt="VocalHive" className="setup-login-logo" />
        <span className="setup-eyebrow">Password recovery</span>
        <h1>Recover Super Admin access</h1>
        <p>
          Self-service email reset is not enabled yet. A Super Admin with server access can reset an admin password
          from the API container.
        </p>
        <div className="auth-command-box">
          <code>pnpm --filter @vocalhive/api admin:reset-password -- --email &lt;email&gt;</code>
        </div>
        <p className="setup-hint">
          The command clears lockout, revokes active sessions and writes an audit row. Without a password argument it
          prints a generated password once.
        </p>
        <div className="setup-state-actions">
          <Link href="/login" className="setup-btn setup-btn-primary">
            Back to sign in
          </Link>
        </div>
      </div>
    </main>
  );
}
