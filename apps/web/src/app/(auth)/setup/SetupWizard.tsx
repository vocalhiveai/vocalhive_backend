'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Icon } from './icons';
import {
  EMPTY_PROGRESS,
  SETUP_STEPS,
  SetupApiError,
  describeSetupError,
  isSetupLocked,
  setupRequest,
  type SetupProgress,
  type SetupStatus,
  type WizardChoices,
} from './setup-api';
import {
  AdminStep,
  CacheStep,
  DatabaseStep,
  DemoDataStep,
  FinishStep,
  GeneralStep,
  IntegrationsStep,
  RequirementsStep,
  StorageStep,
} from './steps';

type View = 'boot' | 'entry' | 'loading' | 'wizard' | 'locked' | 'fatal';

function getResumeStep(data: SetupStatus): number {
  if (!data.requirementsMet) return 0;
  if (!data.steps.general) return 1;
  if (!data.steps.database) return 2;
  if (!data.steps.cache) return 3;
  if (!data.steps.storage) return 4;
  if (!data.steps.adminAccount) return 5;
  if (!data.steps.integrations) return 6;
  if (!data.steps.demoData) return 7;
  return 8;
}

function SetupAlert({ children }: { children: React.ReactNode }) {
  return (
    <div className="setup-alert setup-alert-danger" role="alert">
      <Icon name="alert" size={16} />
      <div>{children}</div>
    </div>
  );
}

export default function SetupWizard() {
  const router = useRouter();
  const [view, setView] = useState<View>('boot');
  const [token, setToken] = useState('');
  const [tokenInput, setTokenInput] = useState('');
  const [showToken, setShowToken] = useState(false);
  const [tokenError, setTokenError] = useState<string | null>(null);
  const [fatalMessage, setFatalMessage] = useState('');
  const [status, setStatus] = useState<SetupStatus | null>(null);
  const [progress, setProgress] = useState<SetupProgress>(EMPTY_PROGRESS);
  const [currentStep, setCurrentStep] = useState(0);
  const [maxReached, setMaxReached] = useState(0);
  const [choices, setChoices] = useState<WizardChoices>({});
  const [refreshing, setRefreshing] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [redirectTo, setRedirectTo] = useState<string | null>(null);
  const bootedRef = useRef(false);

  const applyStatus = useCallback((data: SetupStatus): boolean => {
    setStatus(data);
    setProgress(data.steps);
    if (data.superAdminEmail) {
      setChoices((previous) => ({
        ...previous,
        adminEmail: previous.adminEmail ?? data.superAdminEmail ?? undefined,
      }));
    }
    if (data.installed || data.steps.complete) {
      setToken('');
      setView('locked');
      return false;
    }
    return true;
  }, []);

  const startSession = useCallback(
    async (rawToken: string) => {
      const value = rawToken.trim();
      setView('loading');
      setTokenError(null);
      setFatalMessage('');
      try {
        const data = await setupRequest<SetupStatus>('/status', value);
        if (!applyStatus(data)) return;
        setToken(value);
        setTokenInput(value);
        setShowToken(false);
        const resume = getResumeStep(data);
        setCurrentStep(resume);
        setMaxReached(resume);
        setStatusError(null);
        setRedirectTo(null);
        setView('wizard');
      } catch (error) {
        if (isSetupLocked(error)) {
          setToken('');
          setView('locked');
          return;
        }
        if (
          error instanceof SetupApiError &&
          (error.code === 'SETUP_TOKEN_INVALID' || error.code === 'SETUP_TOKEN_NOT_CONFIGURED')
        ) {
          setToken('');
          setTokenInput(value);
          setTokenError(describeSetupError(error));
          setView('entry');
          return;
        }
        setToken(value);
        setTokenInput(value);
        setFatalMessage(describeSetupError(error));
        setView('fatal');
      }
    },
    [applyStatus],
  );

  useEffect(() => {
    if (bootedRef.current) return;
    bootedRef.current = true;
    const params = new URLSearchParams(window.location.search);
    const urlToken = params.get('token')?.trim() ?? '';
    if (urlToken) {
      // Keep the token in memory only and remove it from the address bar.
      params.delete('token');
      const query = params.toString();
      window.history.replaceState(
        null,
        '',
        `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`,
      );
      void startSession(urlToken);
    } else {
      setView('entry');
    }
  }, [startSession]);

  const refreshStatus = useCallback(async () => {
    if (!token) return;
    setRefreshing(true);
    setStatusError(null);
    try {
      const data = await setupRequest<SetupStatus>('/status', token);
      setStatus(data);
      setProgress(data.steps);
      if (data.installed || data.steps.complete) {
        setToken('');
        setView('locked');
      }
    } catch (error) {
      if (isSetupLocked(error)) {
        setToken('');
        setView('locked');
        return;
      }
      setStatusError(describeSetupError(error));
    } finally {
      setRefreshing(false);
    }
  }, [token]);

  const handleLocked = useCallback(() => {
    setToken('');
    setView('locked');
  }, []);

  function resetToEntry() {
    setView('entry');
    setToken('');
    setTokenInput('');
    setShowToken(false);
    setTokenError(null);
    setFatalMessage('');
    setStatus(null);
    setProgress(EMPTY_PROGRESS);
    setChoices({});
    setCurrentStep(0);
    setMaxReached(0);
    setStatusError(null);
    setRedirectTo(null);
    router.replace('/setup');
  }

  function handleTokenSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = tokenInput.trim();
    if (!value) {
      setTokenError('Enter the setup token from the installer or the .setup-token file.');
      return;
    }
    void startSession(value);
  }

  function handleStepComplete(stepIndex: number, key: keyof SetupProgress, details?: WizardChoices) {
    if (details) {
      const clean = Object.fromEntries(
        Object.entries(details).filter(([, value]) => value !== undefined),
      ) as WizardChoices;
      if (Object.keys(clean).length > 0) setChoices((previous) => ({ ...previous, ...clean }));
    }
    setProgress((previous) => ({ ...previous, [key]: true }));
    const next = Math.min(stepIndex + 1, SETUP_STEPS.length - 1);
    setCurrentStep(next);
    setMaxReached((previous) => Math.max(previous, next));
    setStatusError(null);
  }

  function handleFinished(target: string) {
    const destination = target.startsWith('/') ? target : `/login?email=${encodeURIComponent(target)}`;
    setRedirectTo(destination);
    router.replace(destination);
  }

  if (redirectTo) {
    return (
      <main className="setup-auth-shell setup-center">
        <div className="setup-card setup-state-card setup-success-state">
          <span className="setup-success-icon">
            <Icon name="check" size={26} />
          </span>
          <span className="setup-eyebrow">Installation complete</span>
          <h1>Setup is finished</h1>
          <p>Setup is locked and the setup token is no longer active. Redirecting you to sign in…</p>
          <a href={redirectTo} className="setup-btn setup-btn-primary">
            Continue to login <Icon name="arrow-right" />
          </a>
        </div>
      </main>
    );
  }

  if (view === 'boot' || view === 'loading') {
    return (
      <main className="setup-auth-shell setup-center">
        <div className="setup-card setup-state-card">
          <span className="setup-spinner setup-spinner-lg" aria-hidden="true" />
          <span className="setup-eyebrow">Installation Wizard</span>
          <h1>Checking setup status…</h1>
          <p>Validating the setup token and reading saved progress.</p>
        </div>
      </main>
    );
  }

  if (view === 'entry') {
    return (
      <main className="setup-auth-shell">
        <div className="setup-entry-grid">
          <section className="setup-brand-panel">
            <div className="setup-brand-glow" aria-hidden="true" />
            <img src="/assets/brand/vocalhive-logo.svg" alt="VocalHive" className="setup-brand-logo" />
            <span className="setup-brand-badge">Private installation</span>
            <h1>Set up your VocalHive control room.</h1>
            <p className="setup-brand-copy">
              Nine short steps connect your database, cache, storage and first Super Admin. Progress is saved on the
              server, so you can resume after a refresh.
            </p>
            <ul className="setup-brand-list">
              <li>
                <span className="setup-brand-list-icon">
                  <Icon name="shield" size={15} />
                </span>
                <span>Token checked on every request</span>
              </li>
              <li>
                <span className="setup-brand-list-icon">
                  <Icon name="key" size={15} />
                </span>
                <span>Secrets encrypted and shown masked only</span>
              </li>
              <li>
                <span className="setup-brand-list-icon">
                  <Icon name="lock" size={15} />
                </span>
                <span>Wizard locks itself after the final step</span>
              </li>
            </ul>
            <p className="setup-brand-foot">Built for self-hosted VocalHive deployments.</p>
          </section>

          <section className="setup-card setup-entry-card">
            <div className="setup-entry-head">
              <span className="setup-eyebrow">Installation Wizard</span>
              <h2>Enter your setup token</h2>
              <p>
                Find the token in the installer output, the <code>.setup-token</code> file or the wizard link printed by
                the installer.
              </p>
            </div>
            {tokenError && <SetupAlert>{tokenError}</SetupAlert>}
            <form className="setup-token-form" onSubmit={handleTokenSubmit} noValidate>
              <label className="setup-field">
                <span className="setup-label">Setup token</span>
                <div className="setup-input-with-action">
                  <input
                    className="setup-input"
                    type={showToken ? 'text' : 'password'}
                    value={tokenInput}
                    onChange={(event) => setTokenInput(event.target.value)}
                    placeholder="Paste the setup token"
                    autoComplete="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    autoFocus
                  />
                  <button
                    type="button"
                    className="setup-input-action"
                    onClick={() => setShowToken((value) => !value)}
                    aria-label={showToken ? 'Hide setup token' : 'Show setup token'}
                  >
                    {showToken ? 'Hide' : 'Show'}
                  </button>
                </div>
              </label>
              <button type="submit" className="setup-btn setup-btn-primary setup-btn-full">
                Open Installation Wizard <Icon name="arrow-right" />
              </button>
            </form>
            <div className="setup-security-note">
              <Icon name="lock" size={15} />
              <span>
                The token stays in this tab&apos;s memory only. It is removed from the address bar after the first
                check and is never saved in browser storage.
              </span>
            </div>
          </section>
        </div>
        <footer className="setup-page-footer">VocalHive Super Admin · Secure setup</footer>
      </main>
    );
  }

  if (view === 'locked') {
    return (
      <main className="setup-auth-shell setup-center">
        <div className="setup-card setup-state-card setup-locked-state">
          <span className="setup-locked-icon">
            <Icon name="lock" size={26} />
          </span>
          <span className="setup-eyebrow">Installation locked</span>
          <h1>This platform is already installed</h1>
          <p>
            Setup is complete, so the Installation Wizard and its setup token no longer work. Sign in with your Super
            Admin account to continue.
          </p>
          <div className="setup-state-actions">
            <a href="/login" className="setup-btn setup-btn-primary">
              Go to login <Icon name="arrow-right" />
            </a>
            <a href="/" className="setup-btn setup-btn-secondary">
              Back to home
            </a>
          </div>
        </div>
      </main>
    );
  }

  if (view === 'fatal') {
    return (
      <main className="setup-auth-shell setup-center">
        <div className="setup-card setup-state-card">
          <span className="setup-check-icon is-fail setup-state-icon-lg">
            <Icon name="alert" size={26} />
          </span>
          <span className="setup-eyebrow">Connection problem</span>
          <h1>Cannot load setup status</h1>
          <SetupAlert>{fatalMessage || 'The setup status could not be loaded.'}</SetupAlert>
          <div className="setup-state-actions">
            <button type="button" className="setup-btn setup-btn-primary" onClick={() => void startSession(token)}>
              <Icon name="refresh" /> Try again
            </button>
            <button type="button" className="setup-btn setup-btn-secondary" onClick={resetToEntry}>
              Use a different token
            </button>
          </div>
        </div>
      </main>
    );
  }

  const completedFlags = [
    Boolean(status?.requirementsMet) && (progress.general || currentStep > 0),
    progress.general,
    progress.database,
    progress.cache,
    progress.storage,
    progress.adminAccount,
    progress.integrations,
    progress.demoData,
    progress.complete,
  ];
  const completedCount = completedFlags.filter(Boolean).length;
  const percent = Math.round((completedCount / SETUP_STEPS.length) * 100);
  const stepMeta = SETUP_STEPS[currentStep] ?? SETUP_STEPS[0]!;

  let stepContent: React.ReactNode;
  switch (currentStep) {
    case 0:
      stepContent = (
        <RequirementsStep
          status={status}
          refreshing={refreshing}
          error={statusError}
          onRetry={refreshStatus}
          onContinue={() => {
            setCurrentStep(1);
            setMaxReached((previous) => Math.max(previous, 1));
            setStatusError(null);
          }}
        />
      );
      break;
    case 1:
      stepContent = (
        <GeneralStep
          token={token}
          alreadyComplete={progress.general}
          initial={choices}
          onComplete={(details) => handleStepComplete(1, 'general', details)}
          onLocked={handleLocked}
        />
      );
      break;
    case 2:
      stepContent = (
        <DatabaseStep
          token={token}
          alreadyComplete={progress.database}
          onComplete={(details) => handleStepComplete(2, 'database', details)}
          onLocked={handleLocked}
        />
      );
      break;
    case 3:
      stepContent = (
        <CacheStep
          token={token}
          alreadyComplete={progress.cache}
          onComplete={(details) => handleStepComplete(3, 'cache', details)}
          onLocked={handleLocked}
        />
      );
      break;
    case 4:
      stepContent = (
        <StorageStep
          token={token}
          alreadyComplete={progress.storage}
          onComplete={(details) => handleStepComplete(4, 'storage', details)}
          onLocked={handleLocked}
        />
      );
      break;
    case 5:
      stepContent = (
        <AdminStep
          token={token}
          alreadyComplete={progress.adminAccount}
          superAdminEmail={status?.superAdminEmail ?? null}
          initial={choices}
          onComplete={(details) => handleStepComplete(5, 'adminAccount', details)}
          onLocked={handleLocked}
        />
      );
      break;
    case 6:
      stepContent = (
        <IntegrationsStep
          token={token}
          alreadyComplete={progress.integrations}
          onComplete={(details) => handleStepComplete(6, 'integrations', details)}
          onLocked={handleLocked}
        />
      );
      break;
    case 7:
      stepContent = (
        <DemoDataStep
          token={token}
          alreadyComplete={progress.demoData}
          initial={choices}
          onComplete={(details) => handleStepComplete(7, 'demoData', details)}
          onLocked={handleLocked}
        />
      );
      break;
    default:
      stepContent = (
        <FinishStep
          token={token}
          status={status}
          progress={progress}
          choices={choices}
          refreshing={refreshing}
          statusError={statusError}
          onRunChecks={refreshStatus}
          onFinished={handleFinished}
          onLocked={handleLocked}
        />
      );
  }

  return (
    <div className="setup-page">
      <header className="setup-topbar">
        <div className="setup-topbar-inner">
          <div className="setup-topbar-brand">
            <img src="/assets/brand/vocalhive-logo.svg" alt="VocalHive" className="setup-topbar-logo" />
            <span className="setup-topbar-divider" aria-hidden="true" />
            <div className="setup-topbar-copy">
              <span className="setup-topbar-title">Installation Wizard</span>
              <span className="setup-topbar-sub">Secure first-run setup</span>
            </div>
          </div>
          <div className="setup-topbar-actions">
            <span className="setup-token-status">
              <Icon name="lock" size={13} /> Token active in memory
            </span>
            <button type="button" className="setup-topbar-change" onClick={resetToEntry}>
              Change token
            </button>
          </div>
        </div>
      </header>

      <main className="setup-wizard-shell">
        <div className="setup-wizard-grid">
          <aside className="setup-card setup-stepper" aria-label="Setup steps">
            <div className="setup-stepper-head">
              <span className="setup-eyebrow">Setup progress</span>
              <strong>
                {completedCount} of {SETUP_STEPS.length} complete
              </strong>
              <div
                className="setup-progress-track"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={percent}
                aria-label="Setup progress"
              >
                <span className="setup-progress-bar" style={{ width: `${percent}%` }} />
              </div>
            </div>
            <ol className="setup-step-list">
              {SETUP_STEPS.map((step, index) => {
                const isCurrent = index === currentStep;
                const isComplete = completedFlags[index] === true;
                const isLocked = index > maxReached;
                return (
                  <li key={step.id}>
                    <button
                      type="button"
                      className={`setup-step-btn ${isCurrent ? 'is-current' : ''} ${
                        isComplete ? 'is-complete' : ''
                      }`}
                      onClick={() => {
                        if (isLocked) return;
                        setCurrentStep(index);
                        setStatusError(null);
                      }}
                      disabled={isLocked}
                      aria-current={isCurrent ? 'step' : undefined}
                    >
                      <span className="setup-step-index">
                        {isComplete && !isCurrent ? <Icon name="check" size={13} /> : index + 1}
                      </span>
                      <span className="setup-step-text">
                        <span className="setup-step-label">{step.short}</span>
                        <span className="setup-step-state">
                          {isCurrent ? 'Current step' : isComplete ? 'Complete' : isLocked ? 'Not reached' : 'Ready'}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ol>
            <div className="setup-stepper-foot">
              <Icon name="shield" size={15} />
              <span>Setup routes close as soon as installation finishes.</span>
            </div>
          </aside>

          <section className="setup-card setup-step-card">
            <div className="setup-step-head">
              <div>
                <span className="setup-eyebrow">
                  Step {currentStep + 1} of {SETUP_STEPS.length}
                </span>
                <h1 className="setup-step-title">{stepMeta.title}</h1>
                <p className="setup-step-desc">{stepMeta.description}</p>
              </div>
              {currentStep > 0 && (
                <button
                  type="button"
                  className="setup-btn setup-btn-ghost setup-back"
                  onClick={() => setCurrentStep((value) => Math.max(0, value - 1))}
                >
                  <Icon name="arrow-left" /> Back
                </button>
              )}
            </div>
            {stepContent}
          </section>

          <aside className="setup-side">
            <section className="setup-card setup-summary">
              <span className="setup-eyebrow">Installation summary</span>
              <h2 className="setup-side-title">Your setup</h2>
              <dl className="setup-side-list">
                <div>
                  <dt>Platform</dt>
                  <dd>{choices.platformName ?? 'Not saved yet'}</dd>
                </div>
                <div>
                  <dt>Super Admin</dt>
                  <dd>{choices.adminEmail ?? status?.superAdminEmail ?? 'Not created yet'}</dd>
                </div>
                <div>
                  <dt>Integrations</dt>
                  <dd>{choices.integrationsSummary ?? (progress.integrations ? 'Complete' : 'Pending')}</dd>
                </div>
                <div>
                  <dt>Data</dt>
                  <dd>
                    {choices.demoMode === 'empty'
                      ? 'Start empty'
                      : progress.demoData
                        ? 'Complete'
                        : 'Pending'}
                  </dd>
                </div>
              </dl>
            </section>
            <section className="setup-card setup-help">
              <span className="setup-eyebrow">Good to know</span>
              <ul>
                <li>Secrets are encrypted and returned masked only.</li>
                <li>Failed checks keep the step open.</li>
                <li>Finish locks setup and opens sign in with the Super Admin email.</li>
              </ul>
            </section>
          </aside>
        </div>
        <footer className="setup-page-footer">VocalHive · Secure installation</footer>
      </main>
    </div>
  );
}
