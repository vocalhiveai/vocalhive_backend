# Asset licences

Every local asset has a source and a licence record. Add a row here whenever an asset is added.

## Fonts

| Asset | Files | Source | Downloaded | Licence |
|---|---|---|---|---|
| Inter 400 / 500 / 600 / 700 (Latin subset) | `inter-latin-400-normal.woff2`, `inter-latin-500-normal.woff2`, `inter-latin-600-normal.woff2`, `inter-latin-700-normal.woff2` | npm package `@fontsource/inter@6.0.0` (fontsource.org; Inter by The Inter Project Authors, https://github.com/rsms/inter) | 2026-12-25 | SIL Open Font License 1.1 — full text in `packages/ui/src/assets/fonts/OFL.txt` (also fetched from https://raw.githubusercontent.com/google/fonts/main/ofl/inter/OFL.txt on 2026-12-25) |
| Inter (OFL licence text) | `OFL.txt` | Google Fonts repository `ofl/inter/OFL.txt` | 2026-12-25 | SIL Open Font License 1.1 |
| Fontsource package licence | `FONTSOURCE_PACKAGE_LICENSE.txt` | `@fontsource/inter@6.0.0` package `LICENSE` | 2026-12-25 | MIT (fontsource packaging) |

The font files are distributed under the SIL Open Font License 1.1. The licence text is stored next to the fonts and in `apps/web/public/fonts/OFL.txt`.

## Brand assets

| Asset | Files | Source | Licence |
|---|---|---|---|
| VocalHive logo mark (hexagon + microphone) | `packages/ui/src/assets/brand/vocalhive-logo-mark.svg` | Redrawn for this project from the brand direction in the Figma file "Vocalhive New UI" (page Vocalstudio `141:31918`, logo layers) | Project-owned |
| VocalHive logo lockup (mark + wordmark, dark background) | `packages/ui/src/assets/brand/vocalhive-logo.svg` | Redrawn for this project (mark from above; wordmark set in local Inter with system-ui fallback) | Project-owned |
| VocalHive wordmark (light background) | `packages/ui/src/assets/brand/vocalhive-wordmark.svg` | Redrawn for this project (wordmark set in local Inter with system-ui fallback) | Project-owned |
| Favicon, PWA icons (192, 512), social preview image | `apps/web/public/favicon.ico`, `icon-192.png`, `icon-512.png`, `og-image.png` | Generated locally from the VocalHive mark on 2026-12-25 (Pillow 13); OG image text was rendered with the local Windows Segoe UI font into pixels | Project-owned |
| Web manifest | `apps/web/public/manifest.webmanifest` | Written for this project | Project-owned |

## Logo tiles (providers and billers)

| Asset | Files | Source | Licence |
|---|---|---|---|
| 33 neutral monogram tiles: Mureka, Paystack, MTN, Airtel, Glo, 9mobile, Ikeja Electric, Eko Electric, Abuja Electric, Kano Electric, Kaduna Electric, Jos Electric, Ibadan Electric, Enugu Electric, Port Harcourt Electric, Benin Electric, Yola Electric, Other DisCo, DStv, GOtv, StarTimes, Spectranet, Smile, FibreOne, ipNX, Bet9ja, SportyBet, BetKing, NairaBET, WAEC, NECO, JAMB, NABTEB | `packages/ui/src/assets/logos/<key>.svg` and copies in `apps/web/public/assets/logos/` | Created locally for this project as neutral coloured initial tiles (no official logos or trademarks are copied) | Project-owned |

The tiles only show a coloured square with the name initials. Replace a tile with an official logo only when the brand owner's usage terms allow it, and record the source and permission here.

## Illustrations

| Asset | Files | Source | Licence |
|---|---|---|---|
| Empty state, no results, error state, success state, onboarding | `packages/ui/src/assets/illustrations/empty-state.svg`, `no-results.svg`, `error-state.svg`, `success-state.svg`, `onboarding.svg` and copies in `apps/web/public/assets/illustrations/` | Created locally for this project using the design tokens in `build.md` section 8.1 | Project-owned |

## Icons in code (from Phase 6)

| Asset | Package | Licence |
|---|---|---|
| UI icons | `lucide-react` (npm dependency, bundled at build time by Next.js) | ISC License (plus MIT for parts derived from Feather Icons) |

No icon fonts and no CDN links are used.

## Emails and PDFs (from Phase 13)

Email templates and PDF exports embed the VocalHive logo as an inline attachment or data URI. No remote image URLs are used.
