'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMutation } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Icon } from '../setup/icons';
import { ApiError, apiRequest, describeApiError, type LoginResult } from '@/lib/api-client';

type Step = 'password' | 'two-factor';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function LoginForm({ initialEmail }: { initialEmail: string }) {
  const router = useRouter();
  const [step, setStep] = useState<Step>('password');
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [totpCode, setTotpCode] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [useRecovery, setUseRecovery] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const login = useMutation({
    mutationFn: (body: Record<string, string>) =>
      apiRequest<LoginResult>('/auth/login', { method: 'POST', body }),
    onSuccess: (data) => {
      toast.success(`Welcome back, ${data.admin.fullName || data.admin.email}.`);
      router.replace('/dashboard');
      router.refresh();
    },
    onError: (caught) => {
      if (caught instanceof ApiError && caught.code === 'TWO_FACTOR_REQUIRED') {
        setStep('two-factor');
        setError(null);
        return;
      }
      setError(describeApiError(caught));
    },
  });

  function submitPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const mail = email.trim().toLowerCase();
    if (!EMAIL_PATTERN.test(mail)) {
      setError('Enter a valid admin email address.');
      return;
    }
    if (password.length === 0) {
      setError('Enter your password.');
      return;
    }
    login.mutate({ email: mail, password });
  }

  function submitTwoFactor(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const mail = email.trim().toLowerCase();
    if (useRecovery) {
      if (recoveryCode.trim().length < 4) {
        setError('Enter a recovery code.');
        return;
      }
      login.mutate({ email: mail, password, recoveryCode: recoveryCode.trim() });
      return;
    }
    if (!/^\d{6}$/.test(totpCode.trim())) {
      setError('Enter the 6-digit code from your authenticator app.');
      return;
    }
    login.mutate({ email: mail, password, totpCode: totpCode.trim() });
  }

  if (step === 'two-factor') {
    return (
      <div className="auth-login-card">
        <div className="setup-entry-head">
          <span className="setup-eyebrow">Two-factor verification</span>
          <h2>Confirm it is you</h2>
          <p>
            Sign in as <strong>{email.trim().toLowerCase()}</strong>. Enter the code from your authenticator app or use a
            recovery code.
          </p>
        </div>
        {error && (
          <div className="setup-alert setup-alert-danger" role="alert">
            <Icon name="alert" size={16} />
            <div>{error}</div>
          </div>
        )}
        <form className="auth-login-form" onSubmit={submitTwoFactor} noValidate>
          {useRecovery ? (
            <label className="setup-field">
              <span className="setup-label">Recovery code</span>
              <input
                className="setup-input"
                value={recoveryCode}
                onChange={(event) => setRecoveryCode(event.target.value)}
                placeholder="Enter a recovery code"
                autoComplete="one-time-code"
                autoFocus
              />
            </label>
          ) : (
            <label className="setup-field">
              <span className="setup-label">Authentication code</span>
              <input
                className="setup-input auth-code-input"
                value={totpCode}
                onChange={(event) => setTotpCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="000000"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                autoFocus
              />
            </label>
          )}
          <button type="submit" className="setup-btn setup-btn-primary setup-btn-full" disabled={login.isPending}>
            {login.isPending ? (
              <>
                <span className="setup-spinner" aria-hidden="true" /> Verifying…
              </>
            ) : (
              <>
                Verify and sign in <Icon name="arrow-right" />
              </>
            )}
          </button>
        </form>
        <div className="auth-login-links">
          <button
            type="button"
            className="auth-text-button"
            onClick={() => {
              setUseRecovery((value) => !value);
              setError(null);
            }}
          >
            {useRecovery ? 'Use authenticator code instead' : 'Use a recovery code'}
          </button>
          <button
            type="button"
            className="auth-text-button"
            onClick={() => {
              setStep('password');
              setError(null);
              setTotpCode('');
              setRecoveryCode('');
            }}
          >
            Back to password
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="auth-login-card">
      <div className="setup-entry-head">
        <span className="setup-eyebrow">Super Admin sign in</span>
        <h2>Welcome back</h2>
        <p>Sign in with your admin account to open the control room.</p>
      </div>
      {error && (
        <div className="setup-alert setup-alert-danger" role="alert">
          <Icon name="alert" size={16} />
          <div>{error}</div>
        </div>
      )}
      <form className="auth-login-form" onSubmit={submitPassword} noValidate>
        <label className="setup-field">
          <span className="setup-label">Email address</span>
          <input
            className="setup-input"
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="admin@example.com"
            autoComplete="username"
            required
            autoFocus={!initialEmail}
          />
        </label>
        <label className="setup-field">
          <span className="setup-label">Password</span>
          <div className="setup-input-with-action">
            <input
              className="setup-input"
              type={showPassword ? 'text' : 'password'}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="Enter your password"
              autoComplete="current-password"
              required
            />
            <button
              type="button"
              className="setup-input-action"
              onClick={() => setShowPassword((value) => !value)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              aria-pressed={showPassword}
            >
              {showPassword ? 'Hide' : 'Show'}
            </button>
          </div>
        </label>
        <div className="auth-login-row">
          <Link href="/forgot-password" className="auth-text-link">
            Forgot password?
          </Link>
        </div>
        <button type="submit" className="setup-btn setup-btn-primary setup-btn-full" disabled={login.isPending}>
          {login.isPending ? (
            <>
              <span className="setup-spinner" aria-hidden="true" /> Signing in…
            </>
          ) : (
            <>
              Sign in <Icon name="arrow-right" />
            </>
          )}
        </button>
      </form>
      <div className="setup-security-note">
        <Icon name="lock" size={15} />
        <span>Access uses secure httpOnly session cookies. Your password is never stored in this browser.</span>
      </div>
    </div>
  );
}
