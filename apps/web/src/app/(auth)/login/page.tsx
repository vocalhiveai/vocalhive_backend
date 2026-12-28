import type { Metadata } from 'next';
import LoginForm from './LoginForm';

export const metadata: Metadata = {
  title: 'Sign in',
  description: 'Sign in to the VocalHive Super Admin console.',
  robots: { index: false, follow: false },
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const rawEmail = params.email;
  const email = (Array.isArray(rawEmail) ? rawEmail[0] : rawEmail)?.trim() ?? '';

  return (
    <main className="setup-auth-shell">
      <div className="setup-entry-grid">
        <section className="setup-brand-panel auth-brand-panel">
          <div className="setup-brand-glow" aria-hidden="true" />
          <img src="/assets/brand/vocalhive-logo.svg" alt="VocalHive" className="setup-brand-logo" />
          <span className="setup-brand-badge">Super Admin console</span>
          <h1>Your control room for the whole platform.</h1>
          <p className="setup-brand-copy">
            Track users, finance, content, engagement and operations in one place. Sign in with the Super Admin
            account created during installation.
          </p>
          <ul className="setup-brand-list">
            <li>
              <span className="setup-brand-list-icon">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z" />
                </svg>
              </span>
              <span>Protected by two-factor authentication</span>
            </li>
            <li>
              <span className="setup-brand-list-icon">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <circle cx="12" cy="12" r="9" />
                  <path d="M12 7v5l3 2" />
                </svg>
              </span>
              <span>Every admin action is written to the audit log</span>
            </li>
            <li>
              <span className="setup-brand-list-icon">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="m12 3 1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3Z" />
                </svg>
              </span>
              <span>Live operations across every VocalHive module</span>
            </li>
          </ul>
          <p className="setup-brand-foot">VocalHive Super Admin · Secure sign in</p>
        </section>
        <section className="setup-card setup-entry-card auth-login-panel">
          <LoginForm initialEmail={email} />
        </section>
      </div>
    </main>
  );
}
