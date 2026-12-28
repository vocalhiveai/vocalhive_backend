/**
 * Super Admin navigation tree — single source of truth (build.md section 5).
 *
 * The sidebar, breadcrumbs, page titles, permissions and tests all read from here.
 * 7 groups, 39 top-level items, in the Figma order, with sub-items and tabs.
 */

export type NavGroupId =
  | 'overview'
  | 'finance'
  | 'people-access'
  | 'content-media'
  | 'engagement'
  | 'operations'
  | 'platform';

export interface NavTab {
  key: string;
  label: string;
  /** Present when the tab has its own route (for example /content/vocal-studio/ai-providers). */
  href?: string;
}

export interface NavItem {
  key: string;
  label: string;
  href: string;
  /** Suggested lucide-react icon name for the sidebar. */
  icon: string;
  tabs: readonly NavTab[];
}

export interface NavGroup {
  id: NavGroupId;
  label: string;
  /** Module accent colour from build.md section 8.2. */
  accent: string;
  items: readonly NavItem[];
}

const tab = (key: string, label: string, href?: string): NavTab =>
  href === undefined ? { key, label } : { key, label, href };

const tabs = (entries: ReadonlyArray<readonly [string, string]>): readonly NavTab[] =>
  entries.map(([key, label]) => tab(key, label));

export const navigation: readonly NavGroup[] = [
  {
    id: 'overview',
    label: 'Overview',
    accent: '#2f5be0',
    items: [
      {
        key: 'dashboard',
        label: 'Dashboard Overview',
        href: '/dashboard',
        icon: 'layout-dashboard',
        tabs: [tab('overview', 'Overview')],
      },
      {
        key: 'analytics',
        label: 'Platform Analytics',
        href: '/analytics',
        icon: 'chart-column',
        tabs: tabs([
          ['growth', 'Growth'],
          ['engagement', 'Engagement'],
          ['retention', 'Retention'],
          ['geography', 'Geography'],
          ['features', 'Features'],
        ]),
      },
      {
        key: 'activity',
        label: 'Real-Time Activity',
        href: '/activity',
        icon: 'activity',
        tabs: tabs([
          ['live-feed', 'Live feed'],
          ['sessions', 'Sessions'],
          ['events', 'Events'],
        ]),
      },
      {
        key: 'health',
        label: 'System Health',
        href: '/health',
        icon: 'heart-pulse',
        tabs: tabs([
          ['services', 'Services'],
          ['uptime', 'Uptime'],
          ['incidents', 'Incidents'],
        ]),
      },
    ],
  },
  {
    id: 'finance',
    label: 'Finance',
    accent: '#0b815a',
    items: [
      {
        key: 'wallet-overview',
        label: 'Wallet Overview',
        href: '/finance/wallets',
        icon: 'wallet',
        tabs: [tab('overview', 'Overview'), tab('transactions', 'Transactions', '/finance/transactions')],
      },
      {
        key: 'cash-wallets',
        label: 'Cash Wallets',
        href: '/finance/wallets/cash',
        icon: 'banknote',
        tabs: tabs([
          ['all', 'All'],
          ['active', 'Active'],
          ['frozen', 'Frozen'],
          ['zero-balance', 'Zero balance'],
        ]),
      },
      {
        key: 'coin-wallets',
        label: 'Coin Wallets',
        href: '/finance/wallets/coin',
        icon: 'coins',
        tabs: tabs([
          ['all', 'All'],
          ['active', 'Active'],
          ['frozen', 'Frozen'],
          ['flagged', 'Flagged'],
        ]),
      },
      {
        key: 'bill-payments',
        label: 'Bill Payments',
        href: '/finance/bill-payments',
        icon: 'receipt-text',
        tabs: tabs([
          ['all', 'All'],
          ['airtime', 'Airtime'],
          ['data', 'Data'],
          ['electricity', 'Electricity'],
          ['tv', 'TV'],
          ['internet', 'Internet'],
          ['education', 'Education'],
          ['betting', 'Betting'],
          ['gift-cards', 'Gift Cards'],
          ['pending', 'Pending'],
          ['failed', 'Failed'],
        ]),
      },
      {
        key: 'withdrawals',
        label: 'Withdrawals',
        href: '/finance/withdrawals',
        icon: 'hand-coins',
        tabs: tabs([
          ['pending', 'Pending'],
          ['approved', 'Approved'],
          ['processing', 'Processing'],
          ['paid', 'Paid'],
          ['rejected', 'Rejected'],
          ['failed', 'Failed'],
        ]),
      },
      {
        key: 'payment-gateways',
        label: 'Payment Gateways',
        href: '/finance/gateways',
        icon: 'credit-card',
        tabs: tabs([
          ['providers', 'Providers'],
          ['channels', 'Channels'],
          ['routing', 'Routing'],
          ['webhooks', 'Webhooks'],
        ]),
      },
      {
        key: 'wallet-revenue',
        label: 'Wallet Revenue',
        href: '/finance/revenue/wallets',
        icon: 'trending-up',
        tabs: tabs([
          ['overview', 'Overview'],
          ['transactions', 'Transactions'],
          ['fees', 'Fees'],
          ['reconciliation', 'Reconciliation'],
        ]),
      },
      {
        key: 'revenue-dashboard',
        label: 'Revenue Dashboard',
        href: '/finance/revenue/bill-payments',
        icon: 'bar-chart-3',
        tabs: tabs([
          ['overview', 'Overview'],
          ['daily-revenue', 'Daily Revenue'],
          ['provider-margins', 'Provider Margins'],
        ]),
      },
    ],
  },
  {
    id: 'people-access',
    label: 'People & Access',
    accent: '#6d3ee8',
    items: [
      {
        key: 'users',
        label: 'Users',
        href: '/people/users',
        icon: 'users',
        tabs: tabs([
          ['all', 'All'],
          ['active', 'Active'],
          ['suspended', 'Suspended'],
          ['kyc-pending', 'KYC Pending'],
        ]),
      },
      {
        key: 'creators',
        label: 'Creators',
        href: '/people/creators',
        icon: 'mic-vocal',
        tabs: tabs([
          ['all', 'All'],
          ['verified', 'Verified'],
          ['pending-approval', 'Pending Approval'],
          ['top-earners', 'Top Earners'],
        ]),
      },
      {
        key: 'creator-payouts',
        label: 'Creator Payouts',
        href: '/people/creator-payouts',
        icon: 'badge-dollar-sign',
        tabs: tabs([
          ['pending', 'Pending'],
          ['approved', 'Approved'],
          ['paid', 'Paid'],
          ['failed', 'Failed'],
        ]),
      },
      {
        key: 'admins',
        label: 'Admin & Staff',
        href: '/people/admins',
        icon: 'user-cog',
        tabs: tabs([
          ['staff', 'Staff'],
          ['invitations', 'Invitations'],
          ['activity', 'Activity'],
        ]),
      },
      {
        key: 'roles',
        label: 'Roles & Permissions',
        href: '/people/roles',
        icon: 'shield-check',
        tabs: tabs([
          ['roles', 'Roles'],
          ['permission-matrix', 'Permission Matrix'],
          ['access-review', 'Access Review'],
        ]),
      },
    ],
  },
  {
    id: 'content-media',
    label: 'Content & Media',
    accent: '#ff7a00',
    items: [
      {
        key: 'vocal-studio',
        label: 'Vocal Studio',
        href: '/content/vocal-studio',
        icon: 'audio-lines',
        tabs: [
          tab('overview', 'Overview'),
          tab('generations', 'Generations'),
          tab('ai-providers', 'AI Providers', '/content/vocal-studio/ai-providers'),
          tab('models-pricing', 'Models & Pricing'),
          tab('voice-profiles', 'Voice Profiles'),
          tab('usage-quotas', 'Usage & Quotas'),
        ],
      },
      {
        key: 'mixhive',
        label: 'Mixhive',
        href: '/content/mixhive',
        icon: 'disc-3',
        tabs: [
          tab('overview', 'Overview'),
          tab('djs', 'DJs & Applications', '/content/mixhive/djs'),
          tab('bookings', 'Bookings', '/content/mixhive/bookings'),
          tab('live-shows', 'Live Shows', '/content/mixhive/live-shows'),
          tab('battles', 'Battles & Contests', '/content/mixhive/battles'),
          tab('academy', 'Academy', '/content/mixhive/academy'),
          tab('marketplace', 'Marketplace', '/content/mixhive/marketplace'),
          tab('business', 'Business', '/content/mixhive/business'),
          tab('rescue', 'Rescue & Reviews', '/content/mixhive/rescue'),
          tab('processing-jobs', 'Processing Jobs'),
          tab('presets', 'Presets'),
          tab('reports', 'Reports'),
        ],
      },
      {
        key: 'music-library',
        label: 'Music Library',
        href: '/content/music-library',
        icon: 'music',
        tabs: tabs([
          ['tracks', 'Tracks'],
          ['albums', 'Albums'],
          ['genres', 'Genres'],
          ['rights-ownership', 'Rights & Ownership'],
          ['playlists', 'Playlists'],
        ]),
      },
      {
        key: 'music-videos',
        label: 'Music Videos',
        href: '/content/music-videos',
        icon: 'film',
        tabs: tabs([
          ['all-videos', 'All Videos'],
          ['processing', 'Processing'],
          ['published', 'Published'],
          ['reported', 'Reported'],
        ]),
      },
      {
        key: 'distribution',
        label: 'Distribution',
        href: '/content/distribution',
        icon: 'upload',
        tabs: tabs([
          ['releases', 'Releases'],
          ['delivery', 'Delivery'],
          ['stores', 'Stores'],
          ['royalties', 'Royalties'],
          ['splits', 'Splits'],
          ['takedowns', 'Takedowns'],
          ['history', 'History'],
        ]),
      },
      {
        key: 'content-moderation',
        label: 'Content Moderation',
        href: '/content/moderation',
        icon: 'shield-alert',
        tabs: tabs([
          ['open-queue', 'Open Queue'],
          ['under-review', 'Under Review'],
          ['resolved', 'Resolved'],
          ['appeals', 'Appeals'],
        ]),
      },
    ],
  },
  {
    id: 'engagement',
    label: 'Engagement',
    accent: '#ec4899',
    items: [
      {
        key: 'gifts',
        label: 'Gifts',
        href: '/engagement/gifts',
        icon: 'gift',
        tabs: [
          tab('gift-catalogue', 'Gift Catalogue'),
          tab('categories-pricing', 'Categories & Pricing', '/engagement/gifts/categories'),
          tab('gift-transactions', 'Gift Transactions'),
        ],
      },
      {
        key: 'livestreams',
        label: 'Livestreams',
        href: '/engagement/livestreams',
        icon: 'radio',
        tabs: tabs([
          ['live-now', 'Live Now'],
          ['scheduled', 'Scheduled'],
          ['history', 'History'],
          ['reports', 'Reports'],
        ]),
      },
      {
        key: 'messaging-social',
        label: 'Messaging & Social',
        href: '/engagement/messaging',
        icon: 'message-square',
        tabs: tabs([
          ['conversations', 'Conversations'],
          ['groups', 'Groups'],
          ['comments', 'Comments'],
          ['reports', 'Reports'],
          ['blocks', 'Blocks'],
        ]),
      },
      {
        key: 'vr-contests',
        label: 'VR Contests',
        href: '/engagement/vr-contests',
        icon: 'trophy',
        tabs: tabs([
          ['contests', 'Contests'],
          ['registrations', 'Registrations'],
          ['rounds', 'Rounds'],
          ['submissions', 'Submissions'],
          ['voting', 'Voting'],
          ['leaderboard', 'Leaderboard'],
          ['prizes', 'Prizes'],
          ['reports', 'Reports'],
        ]),
      },
      {
        key: 'judges',
        label: 'Judges',
        href: '/engagement/judges',
        icon: 'gavel',
        tabs: tabs([
          ['judges', 'Judges'],
          ['assignments', 'Assignments'],
          ['scores', 'Scores'],
          ['conflicts', 'Conflicts'],
        ]),
      },
    ],
  },
  {
    id: 'operations',
    label: 'Operations',
    accent: '#0891b2',
    items: [
      {
        key: 'subscriptions',
        label: 'Subscription Plans',
        href: '/operations/subscriptions',
        icon: 'repeat',
        tabs: [
          tab('plans', 'Plans'),
          tab('subscribers', 'Subscribers'),
          tab('analytics', 'Analytics', '/operations/subscriptions/analytics'),
          tab('billing-events', 'Billing Events'),
          tab('coupons', 'Coupons'),
        ],
      },
      {
        key: 'notifications',
        label: 'Notifications',
        href: '/operations/notifications',
        icon: 'bell',
        tabs: tabs([
          ['compose', 'Compose'],
          ['campaigns', 'Campaigns'],
          ['templates', 'Templates'],
          ['delivery-logs', 'Delivery Logs'],
        ]),
      },
      {
        key: 'customer-support',
        label: 'Customer Support',
        href: '/operations/support',
        icon: 'headphones',
        tabs: tabs([
          ['dashboard', 'Dashboard'],
          ['canned-replies', 'Canned Replies'],
          ['help-centre', 'Help Centre'],
        ]),
      },
      {
        key: 'support-tickets',
        label: 'Support Tickets',
        href: '/operations/support/tickets',
        icon: 'life-buoy',
        tabs: tabs([
          ['all', 'All'],
          ['open', 'Open'],
          ['pending', 'Pending'],
          ['resolved', 'Resolved'],
        ]),
      },
      {
        key: 'disputes',
        label: 'Dispute Centre',
        href: '/operations/disputes',
        icon: 'scale',
        tabs: tabs([
          ['open', 'Open'],
          ['under-review', 'Under Review'],
          ['escalated', 'Escalated'],
          ['resolved', 'Resolved'],
        ]),
      },
    ],
  },
  {
    id: 'platform',
    label: 'Platform',
    accent: '#4f46e5',
    items: [
      {
        key: 'reports',
        label: 'Reports & BI',
        href: '/platform/reports',
        icon: 'file-text',
        tabs: tabs([
          ['executive', 'Executive'],
          ['financial', 'Financial'],
          ['user-analytics', 'User Analytics'],
          ['creator-analytics', 'Creator Analytics'],
          ['wallet-coin', 'Wallet & Coin'],
          ['gifting', 'Gifting'],
          ['livestream', 'Livestream'],
          ['vocal-studio', 'Vocal Studio'],
          ['mixhive', 'Mixhive'],
          ['music', 'Music'],
          ['contest', 'Contest'],
        ]),
      },
      {
        key: 'settings',
        label: 'System Settings',
        href: '/platform/settings',
        icon: 'settings',
        tabs: tabs([
          ['general', 'General'],
          ['branding', 'Branding'],
          ['localization', 'Localization'],
          ['feature-flags', 'Feature Flags'],
          ['payments', 'Payments'],
          ['email-sms', 'Email & SMS'],
          ['storage', 'Storage'],
          ['maintenance', 'Maintenance'],
        ]),
      },
      {
        key: 'security',
        label: 'Security',
        href: '/platform/security',
        icon: 'shield',
        tabs: tabs([
          ['overview', 'Overview'],
          ['sessions', 'Sessions'],
          ['login-attempts', 'Login Attempts'],
          ['ip-allowlist', 'IP Allowlist'],
          ['two-factor-policy', '2FA Policy'],
        ]),
      },
      {
        key: 'monitoring',
        label: 'System Monitoring',
        href: '/platform/monitoring',
        icon: 'monitor-check',
        tabs: tabs([
          ['overview', 'Overview'],
          ['services', 'Services'],
          ['queues', 'Queues'],
          ['database', 'Database'],
          ['redis', 'Redis'],
          ['incidents', 'Incidents'],
        ]),
      },
      {
        key: 'audit-logs',
        label: 'Audit Logs',
        href: '/platform/audit-logs',
        icon: 'scroll-text',
        tabs: tabs([
          ['all', 'All'],
          ['security', 'Security'],
          ['finance', 'Finance'],
          ['content', 'Content'],
        ]),
      },
      {
        key: 'error-logs',
        label: 'Error Logs',
        href: '/platform/error-logs',
        icon: 'bug',
        tabs: tabs([
          ['issues', 'Issues'],
          ['events', 'Events'],
          ['alert-rules', 'Alert Rules'],
        ]),
      },
    ],
  },
];

export interface NavMatch {
  group: NavGroup;
  item: NavItem;
  tab?: NavTab;
}

/** Every top-level navigation item in tree order (39 items). */
export function allNavItems(): NavItem[] {
  return navigation.flatMap((group) => group.items);
}

/** Every static route in the tree: item routes plus routed tabs. */
export function allNavRoutes(): string[] {
  const routes: string[] = [];
  for (const item of allNavItems()) {
    routes.push(item.href);
    for (const itemTab of item.tabs) {
      if (itemTab.href !== undefined) routes.push(itemTab.href);
    }
  }
  return routes;
}

function normalisePath(pathname: string): string {
  const withoutQuery = pathname.split(/[?#]/)[0] ?? '';
  if (withoutQuery.length > 1 && withoutQuery.endsWith('/')) return withoutQuery.slice(0, -1);
  return withoutQuery === '' ? '/' : withoutQuery;
}

function matches(candidate: string, pathname: string): boolean {
  return pathname === candidate || pathname.startsWith(`${candidate}/`);
}

/**
 * Find the sidebar entry for a pathname. Supports dynamic detail routes
 * (for example /people/users/123 -> Users) and routed tabs
 * (for example /content/vocal-studio/ai-providers -> Vocal Studio / AI Providers).
 */
export function findNavItemByPath(pathname: string): NavMatch | null {
  const path = normalisePath(pathname);
  let best: { match: NavMatch; length: number } | null = null;

  for (const group of navigation) {
    for (const item of group.items) {
      if (matches(item.href, path) && (best === null || item.href.length > best.length)) {
        best = { match: { group, item }, length: item.href.length };
      }
      for (const itemTab of item.tabs) {
        if (
          itemTab.href !== undefined &&
          matches(itemTab.href, path) &&
          (best === null || itemTab.href.length > best.length)
        ) {
          best = { match: { group, item, tab: itemTab }, length: itemTab.href.length };
        }
      }
    }
  }

  return best?.match ?? null;
}
