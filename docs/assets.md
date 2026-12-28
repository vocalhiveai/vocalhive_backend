# Local assets — fonts, icons, logos and illustrations

The console serves every font, icon, logo, illustration and image from this repository. It never links to an external font service, icon CDN or image host. This follows `build.md` section 8.7.

## Folders

| Path | Contents |
|---|---|
| `packages/ui/src/assets/fonts/` | Inter 400/500/600/700 (`inter-latin-400-normal.woff2` … `inter-latin-700-normal.woff2`), `OFL.txt`, `FONTSOURCE_PACKAGE_LICENSE.txt` |
| `packages/ui/src/assets/brand/` | `vocalhive-logo-mark.svg`, `vocalhive-logo.svg` (mark + wordmark for dark backgrounds), `vocalhive-wordmark.svg` (for light backgrounds) |
| `packages/ui/src/assets/logos/` | 33 neutral SVG monogram tiles for providers and billers (`mureka.svg`, `paystack.svg`, `mtn.svg`, `airtel.svg`, `glo.svg`, … `nabteb.svg`). The key map is `packages/ui/src/logo-tiles.ts` (`LOGO_TILES`, `findLogoTile`). |
| `packages/ui/src/assets/illustrations/` | `empty-state.svg`, `no-results.svg`, `error-state.svg`, `success-state.svg`, `onboarding.svg` |
| `apps/web/public/fonts/` | Copy of the Inter `.woff2` files and `OFL.txt` served by the web app at `/fonts/...` |
| `apps/web/public/assets/brand/` | Copy of the brand SVGs served at `/assets/brand/...` |
| `apps/web/public/assets/logos/` | Copy of the 33 logo tiles served at `/assets/logos/...` |
| `apps/web/public/assets/illustrations/` | Copy of the illustrations served at `/assets/illustrations/...` |
| `apps/web/public/` | `favicon.ico`, `icon-192.png`, `icon-512.png`, `og-image.png`, `manifest.webmanifest` |

The web app loads Inter through `@font-face` in `apps/web/src/app/globals.css`, using `/fonts/...` local URLs and exposing the `--font-inter` CSS variable. The Tailwind preset in `packages/config/tailwind-preset.cjs` and the tokens in `packages/ui/src/tokens.ts` use `var(--font-inter)`.

During `pnpm build`, `packages/ui` also copies its `src/assets` folder to `dist/assets` so other packages can import them.

## How to add a new asset

1. **Font:** download the `.woff2` (and its licence text) once, store it in `packages/ui/src/assets/fonts/` and copy it to `apps/web/public/fonts/`. Add an `@font-face` rule in `apps/web/src/app/globals.css` (or use `next/font/local` in Phase 6) with `url('/fonts/<file>.woff2')`. Add a row to `docs/assets-licenses.md`.
2. **Icon:** use a `lucide-react` icon in code (the package is bundled at build time). Do not add an icon font or a CDN link.
3. **Brand, provider or biller logo tile:** add an SVG to `packages/ui/src/assets/logos/`, add an entry to `LOGO_TILES` in `packages/ui/src/logo-tiles.ts`, and copy the SVG to `apps/web/public/assets/logos/`. Prefer neutral monogram tiles unless the logo is owned or clearly licensed. Never hotlink a brand site.
4. **Illustration or image:** add the file to `packages/ui/src/assets/illustrations/` (or `apps/web/public/assets/images/`) and reference it with a local path such as `/assets/illustrations/<file>.svg`.
5. **Demo or seed media:** generate it locally or upload it to the S3 bucket in the seed script. Never put an external image URL in seed data.
6. **Favicon, PWA icons, manifest, OG image:** replace files in `apps/web/public/` and update `manifest.webmanifest` if sizes change.

## Audit — `pnpm assets:audit`

`scripts/assets-audit.mjs` scans:

- source folders: `apps/*/src`, `packages/*/src`, `packages/config`
- build output when present: `apps/web/.next`, `apps/web/out`, `packages/ui/dist`

It fails (exit code 1) on:

- external asset hosts (`fonts.googleapis.com`, `fonts.gstatic.com`, `fonts.bunny.net`, `use.typekit.net`, `cdnjs.cloudflare.com`, `unpkg.com`, `cdn.jsdelivr.net`, `kit.fontawesome.com`, `cdn.fontawesome.com`, `maxcdn.bootstrapcdn.com`, `code.ionicframework.com`)
- remote stylesheet links, remote scripts, remote images, remote `@import`, remote `url(http...)` in CSS
- `next/font/google` imports and literal external image URLs in source or seed files

The audit runs at the end of `pnpm check` and must report zero hits before each phase is done.

## Manual offline check (Phase 14)

Build the web app, load it once, switch the browser to offline, then hard-reload from cache. Fonts, icons, logos and images must still render. Check the response headers include the Content Security Policy from section 8.7 (`font-src 'self' data:`).
