# Mobile coverage map

Generated from `packages/contracts/src/coverage.ts` by `scripts/mobile-coverage.mjs`. Do not edit by hand; run `pnpm docs:coverage` after changing the coverage map.

Total rows: 46. Sections: 6.2 (11), 6.3 (11), 6.4 (13), 6.5 (11).

## Section 6.2 — Vocalhive mobile app → Super Admin

| Screen family | Codes | Super Admin route(s) |
|---|---|---|
| Splash and onboarding | Splash 1–7, A01–A04 | `/platform/settings`, `/platform/security`, `/people/users` |
| Core app and social | 05–18, 18A | `/engagement/messaging`, `/content/moderation`, `/people/creators`, `/content/music-library`, `/engagement/livestreams`, `/analytics` |
| Wallets | 19–31a, wallet groups A–D | `/finance/wallets`, `/finance/wallets/cash`, `/finance/wallets/coin`, `/finance/wallets/[walletId]`, `/finance/transactions`, `/finance/withdrawals`, `/finance/gateways`, `/finance/revenue/wallets` |
| KYC, PIN and wallet security | W01–W24, W58–W63 | `/people/users/[id]`, `/platform/security`, `/finance/withdrawals` |
| Bill payments and VTU | W25–W55, W64–W66 | `/finance/bill-payments`, `/finance/revenue/bill-payments`, `/finance/gateways` |
| Gifts | G01–G27 | `/engagement/gifts`, `/engagement/gifts/categories`, `/engagement/livestreams`, `/platform/reports?report=gifting` |
| Livestreams | 11, 12 | `/engagement/livestreams` |
| VR Music Contest | C01–C81 | `/engagement/vr-contests`, `/engagement/judges`, `/platform/reports?report=contest` |
| Judges' portal | J01–J99 | `/engagement/judges`, `/engagement/vr-contests`, `/finance/withdrawals`, `/platform/audit-logs` |
| Music Video Generator | M01–M24 | `/content/music-videos`, `/content/vocal-studio`, `/content/vocal-studio/ai-providers` |
| Settings and account | GS01–GS60 | `/operations/support`, `/operations/support/tickets`, `/platform/security`, `/platform/settings`, `/people/users/[id]`, `/platform/audit-logs` |

## Section 6.3 — Vocal Studio and Music Distribution → Super Admin

| Screen family | Codes | Super Admin route(s) |
|---|---|---|
| Studio home and songwriting | S01–S15 | `/content/vocal-studio` |
| Music generation | S16–S23 | `/content/vocal-studio`, `/content/vocal-studio/ai-providers`, `/finance/transactions` |
| Voice studio | S24–S31 | `/content/vocal-studio` |
| Reference audio and player | S32–S36 | `/content/vocal-studio`, `/content/music-library` |
| Editor, mastering and library | S37–S45 | `/content/vocal-studio`, `/content/music-library` |
| Wallet, publishing and settings | S46–S54 | `/finance/revenue/wallets`, `/finance/transactions`, `/content/moderation`, `/content/music-library`, `/platform/audit-logs` |
| Beat generation | S55–S56 | `/content/vocal-studio` |
| Distribution entry and library | D01–D03 | `/content/distribution`, `/content/music-library` |
| Distribution release wizard | D04–D15 | `/content/distribution`, `/content/vocal-studio` |
| Releases and post-release | D16–D27 | `/content/distribution`, `/platform/reports?report=music` |
| States | D28–D31 | `/content/distribution`, `/content/music-library` |

## Section 6.4 — Mixhive → Super Admin

| Screen family | Codes | Super Admin route(s) |
|---|---|---|
| Home, search and account | S01–S06 | `/content/mixhive`, `/operations/notifications`, `/platform/settings` |
| DJ onboarding and dashboard | S07–S21 | `/content/mixhive/djs` |
| Hire a DJ and booking | S22–S40 | `/content/mixhive/bookings` |
| Stage, rehearsal and events | S41–S44 | `/content/mixhive/live-shows` |
| Live DJ shows | S45–S49 | `/content/mixhive/live-shows`, `/engagement/livestreams` |
| Battles, contests and collaboration | S50–S59 | `/content/mixhive/battles` |
| Wallet, coins and gifts | S60–S67 | `/finance/wallets/coin`, `/finance/withdrawals`, `/finance/transactions`, `/engagement/gifts`, `/people/creator-payouts` |
| DJ Academy | S68–S74 | `/content/mixhive/academy` |
| Equipment marketplace | S75–S81 | `/content/mixhive/marketplace` |
| Mix library and player | S82–S84 | `/content/mixhive`, `/content/music-library` |
| Mixhive for Business | S85–S88 | `/content/mixhive/business` |
| Rescue, support and reviews | S89–S94 | `/content/mixhive/rescue`, `/operations/support/tickets` |
| In-app admin preview | S95–S102 | `/content/mixhive`, `/content/mixhive/djs`, `/content/mixhive/bookings`, `/finance/withdrawals`, `/content/mixhive/live-shows`, `/content/mixhive/battles`, `/content/mixhive/academy`, `/content/mixhive/marketplace`, `/content/mixhive/business`, `/platform/audit-logs` |

## Section 6.5 — Mobile menus and submenus → Super Admin

| Screen family | Codes | Super Admin route(s) |
|---|---|---|
| Vocalhive footer tabs | Home, Discover, Create, Contests, More | `/content/moderation`, `/content/music-library`, `/content/vocal-studio`, `/engagement/vr-contests`, `/platform/settings`, `/operations/support` |
| Vocalhive Create menu | Studio, Songwriting, Music Generation, Beat Generation, Mixhive, Gifts | `/content/vocal-studio`, `/content/mixhive`, `/engagement/gifts` |
| Studio More menu | My Studio Library, Studio Wallet, Studio Settings, Help | `/content/music-library`, `/finance/revenue/wallets`, `/platform/settings`, `/operations/support` |
| Studio provider selector | Mureka active, Suno awaiting access | `/content/vocal-studio/ai-providers` |
| Wallet submenu | Main, cash, V-Coin, buy, transfers, convert, currencies, add money, withdraw, bills, history, PIN, KYC | `/finance/wallets`, `/finance/wallets/cash`, `/finance/wallets/coin`, `/finance/bill-payments`, `/finance/withdrawals`, `/finance/gateways`, `/platform/security` |
| Contest menu | Home, 8 stages, dashboard, voting, leaderboard, results, certificates, rules, support | `/engagement/vr-contests`, `/engagement/judges` |
| Settings submenus | General, help, policies, security, privacy, account, data download, deactivate/delete | `/platform/settings`, `/operations/support`, `/platform/security`, `/people/users/[id]` |
| Mixhive footer tabs | Home, Discover, Create, Contests, More | `/content/mixhive`, `/content/mixhive/djs`, `/content/mixhive/live-shows`, `/content/mixhive/battles`, `/platform/settings` |
| Mixhive Create menu | Start live, hire DJ, upload mix, create battle, collaborate, send gift, Vocalhive tools | `/content/mixhive/live-shows`, `/content/mixhive/bookings`, `/content/mixhive`, `/content/mixhive/battles`, `/engagement/gifts`, `/content/vocal-studio` |
| Mixhive More / account menu | Screens, notification centre, role switch, settings | `/content/mixhive`, `/operations/notifications`, `/people/roles`, `/platform/settings` |
| Mixhive in-app admin tabs | Overview, users/DJs, verification, bookings/disputes, payouts, live/content, catalog, pricing, battles, contests, academy, marketplace, business, notifications, analytics/audit | `/content/mixhive`, `/engagement/vr-contests`, `/finance/withdrawals`, `/operations/notifications`, `/platform/audit-logs` |

## Verification

- Every row of sections 6.2–6.5 is mapped to at least one console route.
- For each row, the mapped route opens with demo data and at least one record or configuration control.
- Static routes are checked by `pnpm --filter @vocalhive/contracts test` (navigation) and by loading each page in the browser during the final coverage audit.

