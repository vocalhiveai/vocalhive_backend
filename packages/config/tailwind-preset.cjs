/**
 * VocalHive Super Admin Tailwind preset.
 * Tokens follow build.md section 8.1 (Design system).
 * Fonts are loaded locally; --font-inter is defined by the web app's local stylesheet.
 */
module.exports = {
  theme: {
    extend: {
      colors: {
        sidebar: {
          from: '#0b1f4b',
          to: '#071634',
          rule: '#1e376f',
          muted: '#8ea4d4',
        },
        brand: {
          DEFAULT: '#ff7a00',
          dark: '#e05e00',
        },
        canvas: '#f4f6fc',
        surface: '#ffffff',
        border: '#e2e8f3',
        ink: {
          DEFAULT: '#0f1f3d',
          muted: '#64748b',
        },
        success: {
          DEFAULT: '#0b815a',
          soft: '#e7f7ef',
        },
        warning: {
          DEFAULT: '#d97706',
          soft: '#fff4e5',
        },
        danger: {
          DEFAULT: '#d92d2d',
          soft: '#fdecec',
        },
        info: {
          DEFAULT: '#1b57d0',
          soft: '#eef3ff',
        },
        accent: {
          purple: '#6d3ee8',
          pink: '#ec4899',
          cyan: '#0891b2',
          teal: '#0ea5a5',
        },
        module: {
          overview: '#2f5be0',
          finance: '#0b815a',
          people: '#6d3ee8',
          content: '#ff7a00',
          engagement: '#ec4899',
          operations: '#0891b2',
          platform: '#4f46e5',
        },
      },
      fontFamily: {
        sans: [
          'var(--font-inter)',
          'Inter',
          'system-ui',
          '-apple-system',
          'Segoe UI',
          'Roboto',
          'sans-serif',
        ],
        mono: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'Consolas', 'monospace'],
      },
      borderRadius: {
        card: '14px',
        control: '10px',
        pill: '999px',
      },
      boxShadow: {
        card: '0 1px 2px rgba(15, 31, 61, 0.04), 0 8px 24px rgba(15, 31, 61, 0.06)',
        'card-lg': '0 4px 12px rgba(15, 31, 61, 0.08), 0 24px 48px rgba(15, 31, 61, 0.12)',
      },
      backgroundImage: {
        'gradient-sidebar': 'linear-gradient(180deg, #0b1f4b 0%, #071634 100%)',
        'gradient-blue': 'linear-gradient(135deg, #3b82f6 0%, #1b57d0 100%)',
        'gradient-amber': 'linear-gradient(135deg, #ffc24b 0%, #f59e0b 100%)',
        'gradient-violet': 'linear-gradient(135deg, #8b5cf6 0%, #6d3ee8 100%)',
        'gradient-rose': 'linear-gradient(135deg, #f472b6 0%, #e11d74 100%)',
        'gradient-teal': 'linear-gradient(135deg, #2dd4bf 0%, #0891b2 100%)',
        'gradient-orange': 'linear-gradient(135deg, #ff9a3d 0%, #ff7a00 100%)',
        'gradient-hero': 'linear-gradient(135deg, #3b6bf0 0%, #1d3fa8 100%)',
      },
      fontSize: {
        // 12 px floor for body-size copy in the console.
        caption: ['12px', { lineHeight: '16px' }],
        body: ['13px', { lineHeight: '20px' }],
        lead: ['14px', { lineHeight: '22px' }],
      },
    },
  },
};
