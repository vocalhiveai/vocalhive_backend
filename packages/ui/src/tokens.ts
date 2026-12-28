/**
 * VocalHive Super Admin design tokens (build.md section 8.1).
 * Keep in sync with packages/config/tailwind-preset.cjs.
 */
export const tokens = {
  color: {
    sidebarFrom: '#0b1f4b',
    sidebarTo: '#071634',
    sidebarRule: '#1e376f',
    sidebarMuted: '#8ea4d4',
    brand: '#ff7a00',
    brandDark: '#e05e00',
    canvas: '#f4f6fc',
    surface: '#ffffff',
    border: '#e2e8f3',
    text: '#0f1f3d',
    textMuted: '#64748b',
    success: '#0b815a',
    successSoft: '#e7f7ef',
    warning: '#d97706',
    warningSoft: '#fff4e5',
    danger: '#d92d2d',
    dangerSoft: '#fdecec',
    info: '#1b57d0',
    infoSoft: '#eef3ff',
    purple: '#6d3ee8',
    pink: '#ec4899',
    cyan: '#0891b2',
    teal: '#0ea5a5',
  },
  moduleAccent: {
    overview: '#2f5be0',
    finance: '#0b815a',
    'people-access': '#6d3ee8',
    'content-media': '#ff7a00',
    engagement: '#ec4899',
    operations: '#0891b2',
    platform: '#4f46e5',
  },
  gradient: {
    blue: 'linear-gradient(135deg, #3b82f6 0%, #1b57d0 100%)',
    amber: 'linear-gradient(135deg, #ffc24b 0%, #f59e0b 100%)',
    violet: 'linear-gradient(135deg, #8b5cf6 0%, #6d3ee8 100%)',
    rose: 'linear-gradient(135deg, #f472b6 0%, #e11d74 100%)',
    teal: 'linear-gradient(135deg, #2dd4bf 0%, #0891b2 100%)',
    orange: 'linear-gradient(135deg, #ff9a3d 0%, #ff7a00 100%)',
    hero: 'linear-gradient(135deg, #3b6bf0 0%, #1d3fa8 100%)',
  },
  font: {
    sans: 'var(--font-inter), Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
    mono: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
    minBodyPx: 12,
  },
  radius: {
    card: '14px',
    control: '10px',
    pill: '999px',
  },
  shadow: {
    card: '0 1px 2px rgba(15, 31, 61, 0.04), 0 8px 24px rgba(15, 31, 61, 0.06)',
    cardLg: '0 4px 12px rgba(15, 31, 61, 0.08), 0 24px 48px rgba(15, 31, 61, 0.12)',
  },
  layout: {
    sidebarWidthPx: 260,
    sidebarCollapsedWidthPx: 72,
    topbarHeightPx: 64,
    contentMaxWidthPx: 1600,
  },
} as const;

export type DesignTokens = typeof tokens;
