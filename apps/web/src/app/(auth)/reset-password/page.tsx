import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'Reset password',
  description: 'Reset a VocalHive Super Admin password.',
  robots: { index: false, follow: false },
};

export default function ResetPasswordPage() {
  return (
    <main className="setup-auth-shell setup-center">
      <div className="setup-card setup-state-card auth-recovery-card">
        <img src="/assets/brand/vocalhive-logo.svg" alt="VocalHive" className="setup-login-logo" />
        <span className="setup-eyebrow">Password reset</span>
        <h1>Reset links are not issued yet</h1>
        <p>
          Password reset by email is not available in this build. Use the documented CLI recovery from the API
          container to set a new password for your account.
        </p>
        <div className="setup-state-actions">
          <Link href="/forgot-password" className="setup-btn setup-btn-primary">
            View recovery steps
          </Link>
          <Link href="/login" className="setup-btn setup-btn-secondary">
            Back to sign in
          </Link>
        </div>
      </div>
    </main>
  );
}
