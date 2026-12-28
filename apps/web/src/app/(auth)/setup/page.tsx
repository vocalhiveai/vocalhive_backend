import type { Metadata } from 'next';
import SetupWizard from './SetupWizard';

export const metadata: Metadata = {
  title: 'Installation Wizard',
  description: 'Run the VocalHive Installation Wizard on a fresh deployment.',
  robots: { index: false, follow: false },
};

export default function SetupPage() {
  return <SetupWizard />;
}
