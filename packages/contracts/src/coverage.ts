/**
 * Mobile coverage map (build.md section 6).
 * Every mobile family in sections 6.2–6.5 maps to one or more Super Admin routes.
 * docs/mobile-coverage.md is generated from this map by scripts/mobile-coverage.mjs.
 */

export interface CoverageRow {
  section: '6.2' | '6.3' | '6.4' | '6.5';
  family: string;
  codes: string;
  routes: readonly string[];
}

export const mobileCoverage: readonly CoverageRow[] = [
  // 6.2 Vocalhive mobile app
  {
    section: '6.2',
    family: 'Splash and onboarding',
    codes: 'Splash 1–7, A01–A04',
    routes: ['/platform/settings', '/platform/security', '/people/users'],
  },
  {
    section: '6.2',
    family: 'Core app and social',
    codes: '05–18, 18A',
    routes: [
      '/engagement/messaging',
      '/content/moderation',
      '/people/creators',
      '/content/music-library',
      '/engagement/livestreams',
      '/analytics',
    ],
  },
  {
    section: '6.2',
    family: 'Wallets',
    codes: '19–31a, wallet groups A–D',
    routes: [
      '/finance/wallets',
      '/finance/wallets/cash',
      '/finance/wallets/coin',
      '/finance/wallets/[walletId]',
      '/finance/transactions',
      '/finance/withdrawals',
      '/finance/gateways',
      '/finance/revenue/wallets',
    ],
  },
  {
    section: '6.2',
    family: 'KYC, PIN and wallet security',
    codes: 'W01–W24, W58–W63',
    routes: ['/people/users/[id]', '/platform/security', '/finance/withdrawals'],
  },
  {
    section: '6.2',
    family: 'Bill payments and VTU',
    codes: 'W25–W55, W64–W66',
    routes: ['/finance/bill-payments', '/finance/revenue/bill-payments', '/finance/gateways'],
  },
  {
    section: '6.2',
    family: 'Gifts',
    codes: 'G01–G27',
    routes: ['/engagement/gifts', '/engagement/gifts/categories', '/engagement/livestreams', '/platform/reports?report=gifting'],
  },
  {
    section: '6.2',
    family: 'Livestreams',
    codes: '11, 12',
    routes: ['/engagement/livestreams'],
  },
  {
    section: '6.2',
    family: 'VR Music Contest',
    codes: 'C01–C81',
    routes: ['/engagement/vr-contests', '/engagement/judges', '/platform/reports?report=contest'],
  },
  {
    section: '6.2',
    family: "Judges' portal",
    codes: 'J01–J99',
    routes: ['/engagement/judges', '/engagement/vr-contests', '/finance/withdrawals', '/platform/audit-logs'],
  },
  {
    section: '6.2',
    family: 'Music Video Generator',
    codes: 'M01–M24',
    routes: ['/content/music-videos', '/content/vocal-studio', '/content/vocal-studio/ai-providers'],
  },
  {
    section: '6.2',
    family: 'Settings and account',
    codes: 'GS01–GS60',
    routes: [
      '/operations/support',
      '/operations/support/tickets',
      '/platform/security',
      '/platform/settings',
      '/people/users/[id]',
      '/platform/audit-logs',
    ],
  },

  // 6.3 Vocal Studio and Music Distribution
  {
    section: '6.3',
    family: 'Studio home and songwriting',
    codes: 'S01–S15',
    routes: ['/content/vocal-studio'],
  },
  {
    section: '6.3',
    family: 'Music generation',
    codes: 'S16–S23',
    routes: ['/content/vocal-studio', '/content/vocal-studio/ai-providers', '/finance/transactions'],
  },
  {
    section: '6.3',
    family: 'Voice studio',
    codes: 'S24–S31',
    routes: ['/content/vocal-studio'],
  },
  {
    section: '6.3',
    family: 'Reference audio and player',
    codes: 'S32–S36',
    routes: ['/content/vocal-studio', '/content/music-library'],
  },
  {
    section: '6.3',
    family: 'Editor, mastering and library',
    codes: 'S37–S45',
    routes: ['/content/vocal-studio', '/content/music-library'],
  },
  {
    section: '6.3',
    family: 'Wallet, publishing and settings',
    codes: 'S46–S54',
    routes: ['/finance/revenue/wallets', '/finance/transactions', '/content/moderation', '/content/music-library', '/platform/audit-logs'],
  },
  {
    section: '6.3',
    family: 'Beat generation',
    codes: 'S55–S56',
    routes: ['/content/vocal-studio'],
  },
  {
    section: '6.3',
    family: 'Distribution entry and library',
    codes: 'D01–D03',
    routes: ['/content/distribution', '/content/music-library'],
  },
  {
    section: '6.3',
    family: 'Distribution release wizard',
    codes: 'D04–D15',
    routes: ['/content/distribution', '/content/vocal-studio'],
  },
  {
    section: '6.3',
    family: 'Releases and post-release',
    codes: 'D16–D27',
    routes: ['/content/distribution', '/platform/reports?report=music'],
  },
  {
    section: '6.3',
    family: 'States',
    codes: 'D28–D31',
    routes: ['/content/distribution', '/content/music-library'],
  },

  // 6.4 Mixhive
  {
    section: '6.4',
    family: 'Home, search and account',
    codes: 'S01–S06',
    routes: ['/content/mixhive', '/operations/notifications', '/platform/settings'],
  },
  {
    section: '6.4',
    family: 'DJ onboarding and dashboard',
    codes: 'S07–S21',
    routes: ['/content/mixhive/djs'],
  },
  {
    section: '6.4',
    family: 'Hire a DJ and booking',
    codes: 'S22–S40',
    routes: ['/content/mixhive/bookings'],
  },
  {
    section: '6.4',
    family: 'Stage, rehearsal and events',
    codes: 'S41–S44',
    routes: ['/content/mixhive/live-shows'],
  },
  {
    section: '6.4',
    family: 'Live DJ shows',
    codes: 'S45–S49',
    routes: ['/content/mixhive/live-shows', '/engagement/livestreams'],
  },
  {
    section: '6.4',
    family: 'Battles, contests and collaboration',
    codes: 'S50–S59',
    routes: ['/content/mixhive/battles'],
  },
  {
    section: '6.4',
    family: 'Wallet, coins and gifts',
    codes: 'S60–S67',
    routes: ['/finance/wallets/coin', '/finance/withdrawals', '/finance/transactions', '/engagement/gifts', '/people/creator-payouts'],
  },
  {
    section: '6.4',
    family: 'DJ Academy',
    codes: 'S68–S74',
    routes: ['/content/mixhive/academy'],
  },
  {
    section: '6.4',
    family: 'Equipment marketplace',
    codes: 'S75–S81',
    routes: ['/content/mixhive/marketplace'],
  },
  {
    section: '6.4',
    family: 'Mix library and player',
    codes: 'S82–S84',
    routes: ['/content/mixhive', '/content/music-library'],
  },
  {
    section: '6.4',
    family: 'Mixhive for Business',
    codes: 'S85–S88',
    routes: ['/content/mixhive/business'],
  },
  {
    section: '6.4',
    family: 'Rescue, support and reviews',
    codes: 'S89–S94',
    routes: ['/content/mixhive/rescue', '/operations/support/tickets'],
  },
  {
    section: '6.4',
    family: 'In-app admin preview',
    codes: 'S95–S102',
    routes: [
      '/content/mixhive',
      '/content/mixhive/djs',
      '/content/mixhive/bookings',
      '/finance/withdrawals',
      '/content/mixhive/live-shows',
      '/content/mixhive/battles',
      '/content/mixhive/academy',
      '/content/mixhive/marketplace',
      '/content/mixhive/business',
      '/platform/audit-logs',
    ],
  },

  // 6.5 Mobile menus and submenus
  {
    section: '6.5',
    family: 'Vocalhive footer tabs',
    codes: 'Home, Discover, Create, Contests, More',
    routes: ['/content/moderation', '/content/music-library', '/content/vocal-studio', '/engagement/vr-contests', '/platform/settings', '/operations/support'],
  },
  {
    section: '6.5',
    family: 'Vocalhive Create menu',
    codes: 'Studio, Songwriting, Music Generation, Beat Generation, Mixhive, Gifts',
    routes: ['/content/vocal-studio', '/content/mixhive', '/engagement/gifts'],
  },
  {
    section: '6.5',
    family: 'Studio More menu',
    codes: 'My Studio Library, Studio Wallet, Studio Settings, Help',
    routes: ['/content/music-library', '/finance/revenue/wallets', '/platform/settings', '/operations/support'],
  },
  {
    section: '6.5',
    family: 'Studio provider selector',
    codes: 'Mureka active, Suno awaiting access',
    routes: ['/content/vocal-studio/ai-providers'],
  },
  {
    section: '6.5',
    family: 'Wallet submenu',
    codes: 'Main, cash, V-Coin, buy, transfers, convert, currencies, add money, withdraw, bills, history, PIN, KYC',
    routes: ['/finance/wallets', '/finance/wallets/cash', '/finance/wallets/coin', '/finance/bill-payments', '/finance/withdrawals', '/finance/gateways', '/platform/security'],
  },
  {
    section: '6.5',
    family: 'Contest menu',
    codes: 'Home, 8 stages, dashboard, voting, leaderboard, results, certificates, rules, support',
    routes: ['/engagement/vr-contests', '/engagement/judges'],
  },
  {
    section: '6.5',
    family: 'Settings submenus',
    codes: 'General, help, policies, security, privacy, account, data download, deactivate/delete',
    routes: ['/platform/settings', '/operations/support', '/platform/security', '/people/users/[id]'],
  },
  {
    section: '6.5',
    family: 'Mixhive footer tabs',
    codes: 'Home, Discover, Create, Contests, More',
    routes: ['/content/mixhive', '/content/mixhive/djs', '/content/mixhive/live-shows', '/content/mixhive/battles', '/platform/settings'],
  },
  {
    section: '6.5',
    family: 'Mixhive Create menu',
    codes: 'Start live, hire DJ, upload mix, create battle, collaborate, send gift, Vocalhive tools',
    routes: ['/content/mixhive/live-shows', '/content/mixhive/bookings', '/content/mixhive', '/content/mixhive/battles', '/engagement/gifts', '/content/vocal-studio'],
  },
  {
    section: '6.5',
    family: 'Mixhive More / account menu',
    codes: 'Screens, notification centre, role switch, settings',
    routes: ['/content/mixhive', '/operations/notifications', '/people/roles', '/platform/settings'],
  },
  {
    section: '6.5',
    family: 'Mixhive in-app admin tabs',
    codes: 'Overview, users/DJs, verification, bookings/disputes, payouts, live/content, catalog, pricing, battles, contests, academy, marketplace, business, notifications, analytics/audit',
    routes: ['/content/mixhive', '/engagement/vr-contests', '/finance/withdrawals', '/operations/notifications', '/platform/audit-logs'],
  },
];
