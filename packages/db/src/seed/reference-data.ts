/**
 * Reference seed data (build.md section 6.6, section 11 Phase 2).
 * Values are data only. Never put external asset URLs here.
 */

export interface PermissionSeed {
  key: string;
  module: string;
  description: string;
  isHighRisk?: boolean;
}

export const permissions: PermissionSeed[] = [
  { key: 'overview.dashboard.view', module: 'overview', description: 'View dashboard overview' },
  { key: 'overview.analytics.view', module: 'overview', description: 'View platform analytics' },
  { key: 'overview.activity.view', module: 'overview', description: 'View real-time activity' },
  { key: 'overview.health.view', module: 'overview', description: 'View system health' },

  { key: 'finance.wallets.view', module: 'finance', description: 'View wallets and transactions' },
  { key: 'finance.wallets.manage', module: 'finance', description: 'Freeze or unfreeze wallets' },
  { key: 'finance.wallets.adjust', module: 'finance', description: 'Credit or debit a wallet', isHighRisk: true },
  { key: 'finance.bill_payments.view', module: 'finance', description: 'View bill payments' },
  { key: 'finance.bill_payments.manage', module: 'finance', description: 'Retry, resolve or refund bill payments', isHighRisk: true },
  { key: 'finance.withdrawals.view', module: 'finance', description: 'View withdrawals' },
  { key: 'finance.withdrawals.approve', module: 'finance', description: 'Approve, reject or pay withdrawals', isHighRisk: true },
  { key: 'finance.gateways.view', module: 'finance', description: 'View payment gateways' },
  { key: 'finance.gateways.manage', module: 'finance', description: 'Configure payment gateways', isHighRisk: true },
  { key: 'finance.revenue.view', module: 'finance', description: 'View wallet and bill payment revenue' },

  { key: 'people.users.view', module: 'people', description: 'View mobile users' },
  { key: 'people.users.manage', module: 'people', description: 'Suspend or reactivate users' },
  { key: 'people.kyc.review', module: 'people', description: 'Review KYC submissions' },
  { key: 'people.creators.view', module: 'people', description: 'View creators' },
  { key: 'people.creators.manage', module: 'people', description: 'Verify, reject, suspend or feature creators' },
  { key: 'people.creator_payouts.view', module: 'people', description: 'View creator payouts' },
  { key: 'people.creator_payouts.manage', module: 'people', description: 'Approve, hold, pay or retry creator payouts', isHighRisk: true },
  { key: 'people.admins.view', module: 'people', description: 'View admin users and invitations' },
  { key: 'people.admins.manage', module: 'people', description: 'Invite, suspend or revoke admin users', isHighRisk: true },
  { key: 'people.roles.view', module: 'people', description: 'View roles and permissions' },
  { key: 'people.roles.manage', module: 'people', description: 'Create roles and assign permissions', isHighRisk: true },

  { key: 'content.vocal_studio.view', module: 'content', description: 'View Vocal Studio data' },
  { key: 'content.vocal_studio.manage', module: 'content', description: 'Manage Vocal Studio generations, models, pricing and quotas' },
  { key: 'content.music_videos.view', module: 'content', description: 'View music videos' },
  { key: 'content.music_videos.manage', module: 'content', description: 'Approve, publish, reject or retry music videos' },
  { key: 'content.music_library.view', module: 'content', description: 'View the music library' },
  { key: 'content.music_library.manage', module: 'content', description: 'Manage tracks, albums, genres, rights and playlists' },
  { key: 'content.distribution.view', module: 'content', description: 'View distribution releases and royalties' },
  { key: 'content.distribution.manage', module: 'content', description: 'Manage releases, stores, splits, takedowns and delivery' },
  { key: 'content.moderation.view', module: 'content', description: 'View moderation cases' },
  { key: 'content.moderation.manage', module: 'content', description: 'Decide moderation cases' },
  { key: 'content.mixhive.view', module: 'content', description: 'View Mixhive data' },
  { key: 'content.mixhive.manage', module: 'content', description: 'Manage Mixhive DJs, bookings, shows, battles, academy, marketplace, business and rescue' },
  { key: 'content.ai_providers.view', module: 'content', description: 'View AI providers and models' },
  { key: 'content.ai_providers.manage', module: 'content', description: 'Configure AI providers and models', isHighRisk: true },

  { key: 'engagement.gifts.view', module: 'engagement', description: 'View gifts and gift transactions' },
  { key: 'engagement.gifts.manage', module: 'engagement', description: 'Manage gift catalogue, categories and transactions' },
  { key: 'engagement.livestreams.view', module: 'engagement', description: 'View livestreams' },
  { key: 'engagement.livestreams.manage', module: 'engagement', description: 'Moderate or end livestreams' },
  { key: 'engagement.messaging.view', module: 'engagement', description: 'View messaging and social reports' },
  { key: 'engagement.messaging.manage', module: 'engagement', description: 'Moderate messages, comments and reports' },
  { key: 'engagement.contests.view', module: 'engagement', description: 'View contests' },
  { key: 'engagement.contests.manage', module: 'engagement', description: 'Manage contests, rounds, submissions, voting, leaderboard and prizes' },
  { key: 'engagement.judges.view', module: 'engagement', description: 'View judges and assignments' },
  { key: 'engagement.judges.manage', module: 'engagement', description: 'Manage judges, assignments, scores and conflicts' },

  { key: 'operations.subscriptions.view', module: 'operations', description: 'View subscription plans and subscribers' },
  { key: 'operations.subscriptions.manage', module: 'operations', description: 'Manage plans, subscriptions and coupons', isHighRisk: true },
  { key: 'operations.notifications.view', module: 'operations', description: 'View notification campaigns and logs' },
  { key: 'operations.notifications.manage', module: 'operations', description: 'Manage notification templates, campaigns and sends' },
  { key: 'operations.support.view', module: 'operations', description: 'View support tickets, help centre and canned replies' },
  { key: 'operations.support.manage', module: 'operations', description: 'Reply to and manage support tickets' },
  { key: 'operations.disputes.view', module: 'operations', description: 'View disputes' },
  { key: 'operations.disputes.manage', module: 'operations', description: 'Resolve disputes and issue refunds', isHighRisk: true },

  { key: 'platform.settings.read', module: 'platform', description: 'View system settings and feature flags' },
  { key: 'platform.settings.write', module: 'platform', description: 'Change system settings and feature flags', isHighRisk: true },
  { key: 'platform.security.view', module: 'platform', description: 'View security center data' },
  { key: 'platform.security.manage', module: 'platform', description: 'Manage sessions, allowlist and 2FA policy', isHighRisk: true },
  { key: 'platform.audit_logs.view', module: 'platform', description: 'View audit logs' },
  { key: 'platform.reports.view', module: 'platform', description: 'View reports and export data' },
  { key: 'platform.monitoring.view', module: 'platform', description: 'View system monitoring' },
  { key: 'platform.error_logs.view', module: 'platform', description: 'View error logs' },
  { key: 'platform.error_logs.manage', module: 'platform', description: 'Manage alert rules and error issues' },
];

export interface RoleSeed {
  key: string;
  name: string;
  description: string;
  /** Permission key predicates for this role. */
  selects: (permission: PermissionSeed) => boolean;
}

export const roles: RoleSeed[] = [
  {
    key: 'super_admin',
    name: 'Super Admin',
    description: 'Full access. Holds every permission, including high-risk actions.',
    selects: () => true,
  },
  {
    key: 'admin',
    name: 'Admin',
    description: 'Day-to-day administration without high-risk permissions.',
    selects: (p) => !p.isHighRisk,
  },
  {
    key: 'finance_manager',
    name: 'Finance Manager',
    description: 'Wallets, bill payments, withdrawals, gateways and revenue.',
    selects: (p) => p.module === 'finance' || p.key === 'platform.reports.view' || p.key === 'platform.audit_logs.view',
  },
  {
    key: 'content_manager',
    name: 'Content Manager',
    description: 'Studio, library, distribution, gifts and livestreams.',
    selects: (p) =>
      p.module === 'content' ||
      p.key.startsWith('engagement.gifts.') ||
      p.key.startsWith('engagement.livestreams.'),
  },
  {
    key: 'moderation_lead',
    name: 'Moderation Lead',
    description: 'Moderation queue, messaging reports and audit trail.',
    selects: (p) =>
      p.key.startsWith('content.moderation.') ||
      p.key.startsWith('engagement.messaging.') ||
      p.key === 'platform.audit_logs.view',
  },
  {
    key: 'contest_manager',
    name: 'Contest Manager',
    description: 'VR Music Contest, judges and livestreams.',
    selects: (p) =>
      p.key.startsWith('engagement.contests.') ||
      p.key.startsWith('engagement.judges.') ||
      p.key === 'engagement.livestreams.view',
  },
  {
    key: 'support_agent',
    name: 'Support Agent',
    description: 'Support tickets, disputes and user lookup.',
    selects: (p) => p.key.startsWith('operations.support.') || p.key.startsWith('operations.disputes.') || p.key === 'people.users.view',
  },
  {
    key: 'analyst',
    name: 'Analyst',
    description: 'Read-only access to views and reports.',
    selects: (p) => p.key.endsWith('.view') || p.key.endsWith('.read') || p.key === 'platform.reports.view',
  },
];

export interface ReportDefinitionSeed {
  key: string;
  name: string;
  description: string;
  category: string;
}

export const reportDefinitions: ReportDefinitionSeed[] = [
  { key: 'executive', name: 'Executive Report', description: 'Platform-wide KPIs and trends', category: 'overview' },
  { key: 'financial', name: 'Financial Report', description: 'Revenue, wallets, payouts and reconciliation', category: 'finance' },
  { key: 'users', name: 'Users Report', description: 'Signups, activity, retention and KYC', category: 'people' },
  { key: 'creators', name: 'Creators Report', description: 'Creator earnings, payouts and growth', category: 'people' },
  { key: 'wallets', name: 'Wallets Report', description: 'Cash and coin wallet balances and flows', category: 'finance' },
  { key: 'gifting', name: 'Gifting Report', description: 'Gift volume, revenue and top gifts', category: 'engagement' },
  { key: 'livestream', name: 'Livestream Report', description: 'Streams, viewers and gifts during live', category: 'engagement' },
  { key: 'studio', name: 'Vocal Studio Report', description: 'Generations, coin spend and provider cost', category: 'content' },
  { key: 'mixhive', name: 'Mixhive Report', description: 'DJs, bookings, battles and academy', category: 'content' },
  { key: 'music', name: 'Music and Distribution Report', description: 'Streams, releases and royalties', category: 'content' },
  { key: 'contest', name: 'VR Contest Report', description: 'Registrations, votes, judges and prizes', category: 'engagement' },
];

export interface FeeRuleSeed {
  key: string;
  name: string;
  category: string;
  coinAmount?: bigint;
  amountMinor?: bigint;
  ratePercent?: string;
  currency?: string;
  description: string;
}

/** Coin prices, rates and fees from build.md section 6.6 (all editable in admin). */
export const feeRules: FeeRuleSeed[] = [
  { key: 'studio.ai_lyrics', name: 'AI lyrics', category: 'studio', coinAmount: 20n, description: 'AI lyric generation' },
  { key: 'studio.music_generation_standard', name: 'Standard music generation', category: 'studio', coinAmount: 100n, description: 'Standard song generation' },
  { key: 'studio.music_generation_premium', name: 'Premium music generation', category: 'studio', coinAmount: 250n, description: 'Premium song generation' },
  { key: 'studio.voice_generation_personalised', name: 'Personalised voice generation', category: 'studio', coinAmount: 300n, description: 'Generate with a personal voice profile' },
  { key: 'studio.instrumental_or_beat', name: 'Instrumental or beat', category: 'studio', coinAmount: 75n, description: 'Instrumental or beat generation' },
  { key: 'studio.song_extension', name: 'Song extension', category: 'studio', coinAmount: 100n, description: 'Extend an existing song' },
  { key: 'studio.ai_mastering', name: 'AI mastering', category: 'studio', coinAmount: 50n, description: 'AI mastering' },
  { key: 'studio.music_video_tier_1', name: 'Music video tier 1', category: 'studio', coinAmount: 500n, description: 'Music video model tier 1' },
  { key: 'studio.music_video_tier_2', name: 'Music video tier 2', category: 'studio', coinAmount: 900n, description: 'Music video model tier 2' },
  { key: 'studio.music_video_tier_3', name: 'Music video tier 3', category: 'studio', coinAmount: 1800n, description: 'Music video model tier 3' },
  { key: 'studio.music_video_tier_4', name: 'Music video tier 4', category: 'studio', coinAmount: 150n, description: 'Music video model tier 4' },
  { key: 'studio.coin_to_ngn_rate', name: 'V-Coin reference value', category: 'studio', coinAmount: 100n, amountMinor: 10000n, currency: 'NGN', description: 'Reference value used for revenue estimates: 100 V-Coins = ₦100' },
  { key: 'distribution.service_fee', name: 'Distribution service fee', category: 'distribution', coinAmount: 2000n, description: 'V-Coins charged per release submission' },
  { key: 'distribution.royalty_per_stream', name: 'Royalty per stream', category: 'distribution', amountMinor: 100n, currency: 'NGN', description: 'Sample royalty rate of ₦1 per stream' },
  { key: 'mixhive.platform_fee', name: 'Mixhive platform fee', category: 'mixhive', ratePercent: '5', description: 'Platform fee on Mixhive bookings' },
  { key: 'mixhive.deposit_percent', name: 'Mixhive deposit', category: 'mixhive', ratePercent: '30', description: 'Deposit share of a booking total' },
  { key: 'mixhive.commission', name: 'Mixhive commission', category: 'mixhive', ratePercent: '5', description: 'Commission on marketplace and payouts' },
  { key: 'mixhive.hourly_virtual', name: 'Virtual DJ hourly rate', category: 'mixhive', amountMinor: 2500000n, currency: 'NGN', description: 'Sample hourly price for virtual bookings' },
  { key: 'mixhive.hourly_physical', name: 'Physical DJ hourly rate', category: 'mixhive', amountMinor: 4000000n, currency: 'NGN', description: 'Sample hourly price for physical bookings' },
  { key: 'mixhive.hourly_hybrid', name: 'Hybrid DJ hourly rate', category: 'mixhive', amountMinor: 5500000n, currency: 'NGN', description: 'Sample hourly price for hybrid bookings' },
  { key: 'mixhive.addon_lighting', name: 'Lighting and effects add-on', category: 'mixhive', amountMinor: 500000n, currency: 'NGN', description: 'Sample add-on price for a booking' },
  { key: 'wallet.transfer_fee', name: 'Wallet transfer fee', category: 'wallet', ratePercent: '1', description: 'Fee on wallet to wallet transfers' },
  { key: 'wallet.conversion_fee', name: 'Cash to coin conversion fee', category: 'wallet', ratePercent: '1.5', description: 'Fee on cash to V-Coin conversion' },
  { key: 'wallet.withdrawal_fee', name: 'Withdrawal fee', category: 'wallet', amountMinor: 5000n, ratePercent: '0.5', description: 'Fixed plus percentage fee on cash withdrawals' },
  { key: 'bills.airtime_margin', name: 'Airtime provider margin', category: 'bills', ratePercent: '3', description: 'Provider margin on airtime purchases' },
  { key: 'bills.data_margin', name: 'Data provider margin', category: 'bills', ratePercent: '2.5', description: 'Provider margin on data bundles' },
  { key: 'bills.electricity_fee', name: 'Electricity convenience fee', category: 'bills', amountMinor: 10000n, description: 'Convenience fee on electricity bill payments' },
];

export const giftCategoryNames = [
  'All Gifts',
  'VH Specials',
  'Signature Collection',
  'Music Vibes',
  'Luxury',
  'Celebration',
  'Fun',
  'Friendship',
] as const;

export const aiProviderSeeds = [
  {
    key: 'mureka',
    name: 'Mureka',
    status: 'active',
    baseUrl: null,
    metadata: { note: 'Active provider. Configure the API key in the Installation Wizard.' },
    models: ['auto', 'mureka-7.6', 'mureka-o2', 'mureka-8', 'mureka-9', 'mureka-9.5'],
  },
  {
    key: 'suno',
    name: 'Suno',
    status: 'awaiting_access',
    baseUrl: null,
    metadata: { note: 'Not enabled · awaiting access. No endpoint is configured.' },
    models: [] as string[],
  },
];

export const subscriptionPlanSeeds = [
  {
    key: 'listener_free',
    name: 'Listener Free',
    description: 'Free listener plan',
    priceMinor: 0n,
    interval: 'monthly',
    trialDays: 0,
    features: { offline: false, adsFree: false, hiFi: false },
  },
  {
    key: 'premium_monthly',
    name: 'Premium Monthly',
    description: 'Ad-free listening, offline downloads and hi-fi audio',
    priceMinor: 250000n,
    interval: 'monthly',
    trialDays: 7,
    features: { offline: true, adsFree: true, hiFi: true },
  },
  {
    key: 'premium_yearly',
    name: 'Premium Yearly',
    description: 'Premium billed yearly',
    priceMinor: 2500000n,
    interval: 'yearly',
    trialDays: 7,
    features: { offline: true, adsFree: true, hiFi: true },
  },
];

export const distributionStoreSeeds = [
  { key: 'spotify', name: 'Spotify', leadTimeDays: 7 },
  { key: 'apple_music', name: 'Apple Music', leadTimeDays: 7 },
  { key: 'youtube_music', name: 'YouTube Music', leadTimeDays: 5 },
  { key: 'boomplay', name: 'Boomplay', leadTimeDays: 5 },
  { key: 'audiomack', name: 'Audiomack', leadTimeDays: 3 },
];

/** Eight VR Music Contest stages (build.md section 6.6). */
export const vrContestStages = [
  { stage: 1, name: 'Stage 1', bracket: 'Top 200', judgeWeight: 100, publicWeight: 0, voteCostCoins: 0 },
  { stage: 2, name: 'Stage 2', bracket: 'Top 100', judgeWeight: 100, publicWeight: 0, voteCostCoins: 0 },
  { stage: 3, name: 'Stage 3', bracket: 'Top 50', judgeWeight: 70, publicWeight: 30, voteCostCoins: 10 },
  { stage: 4, name: 'Stage 4', bracket: 'Top 24', judgeWeight: 60, publicWeight: 40, voteCostCoins: 10 },
  { stage: 5, name: 'Stage 5', bracket: 'Top 12', judgeWeight: 50, publicWeight: 50, voteCostCoins: 20 },
  { stage: 6, name: 'Stage 6', bracket: 'Top 6', judgeWeight: 50, publicWeight: 50, voteCostCoins: 20 },
  { stage: 7, name: 'Stage 7', bracket: 'Top 3', judgeWeight: 40, publicWeight: 60, voteCostCoins: 25 },
  { stage: 8, name: 'Stage 8', bracket: 'Champion', judgeWeight: 50, publicWeight: 50, voteCostCoins: 25 },
];
