#!/usr/bin/env node
/**
 * VocalHive asset audit (build.md section 8.7).
 *
 * Fails (exit code 1) when the console references an external font, icon, image,
 * stylesheet or script. Scans source folders and, when present, the built web output.
 *
 * Run: pnpm assets:audit
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Hosts that must never appear as asset sources. */
const EXTERNAL_HOSTS = [
  'fonts.googleapis.com',
  'fonts.gstatic.com',
  'fonts.bunny.net',
  'use.typekit.net',
  'cdnjs.cloudflare.com',
  'unpkg.com',
  'cdn.jsdelivr.net',
  'kit.fontawesome.com',
  'cdn.fontawesome.com',
  'maxcdn.bootstrapcdn.com',
  'code.ionicframework.com',
];

const SOURCE_DIRS = [
  'apps/api/src',
  'apps/worker/src',
  'apps/web/src',
  'packages/contracts/src',
  'packages/ui/src',
  'packages/db/src',
  'packages/config',
];

const BUILD_DIRS = ['apps/web/.next', 'apps/web/out', 'packages/ui/dist'];

const TEXT_EXTENSIONS = new Set([
  '.html',
  '.htm',
  '.css',
  '.js',
  '.mjs',
  '.cjs',
  '.ts',
  '.tsx',
  '.jsx',
  '.json',
  '.webmanifest',
  '.svg',
  '.txt',
]);

const SKIP_DIRS = new Set(['node_modules', '.git', '.turbo', 'cache', 'coverage']);
const MAX_FILE_BYTES = 1_500_000;

/** Patterns for every scanned file (source and build output). */
const COMMON_PATTERNS = [
  { name: 'remote stylesheet link', re: /<link\b[^>]*\bhref=["']https?:\/\//i },
  { name: 'remote script', re: /<script\b[^>]*\bsrc=["']https?:\/\//i },
  { name: 'remote image element', re: /<img\b[^>]*\bsrc=["']https?:\/\//i },
  { name: 'remote @import', re: /@import\s+(?:url\(\s*)?["']?https?:\/\//i },
  // Case-sensitive on purpose: CSS uses lower-case url(); `new URL("https://...")` in JS is not a CSS URL.
  { name: 'remote url() in CSS', re: /(?:^|[^A-Za-z0-9_])url\(\s*["']?https?:\/\// },
];

/** Patterns that only apply to hand-written source (not framework build chunks). */
const SOURCE_ONLY_PATTERNS = [
  { name: 'Google Fonts loader import', re: /next\/font\/google/ },
  {
    name: 'remote image URL literal',
    re: /https?:\/\/[^\s"'`)]+\.(?:png|jpe?g|webp|gif|svg|avif|ico)(?:[?#][^\s"'`)]*)?/i,
  },
];

function walk(dir, files, textOnly = true) {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir)) {
    if (SKIP_DIRS.has(entry)) continue;
    const full = path.join(dir, entry);
    let stats;
    try {
      stats = statSync(full);
    } catch {
      continue;
    }
    if (stats.isDirectory()) {
      walk(full, files, textOnly);
    } else if (stats.isFile()) {
      const ext = path.extname(entry).toLowerCase();
      if (!textOnly || (TEXT_EXTENSIONS.has(ext) && stats.size <= MAX_FILE_BYTES)) files.push(full);
    }
  }
}

function rel(file) {
  return path.relative(ROOT, file).split(path.sep).join('/');
}

function scanFile(file, isSource, findings) {
  const text = readFileSync(file, 'utf8');
  const lines = text.split(/\r?\n/);
  const patterns = isSource ? [...COMMON_PATTERNS, ...SOURCE_ONLY_PATTERNS] : COMMON_PATTERNS;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const lower = line.toLowerCase();
    for (const host of EXTERNAL_HOSTS) {
      if (lower.includes(host)) {
        findings.push({ file: rel(file), line: i + 1, reason: `external host ${host}` });
      }
    }
    for (const pattern of patterns) {
      if (pattern.re.test(line)) {
        findings.push({ file: rel(file), line: i + 1, reason: pattern.name });
      }
    }
  }
}

function countFiles(dir, extension) {
  const files = [];
  walk(path.resolve(ROOT, dir), files, false);
  return files.filter((f) => f.toLowerCase().endsWith(extension)).length;
}

const sourceFiles = [];
for (const dir of SOURCE_DIRS) walk(path.resolve(ROOT, dir), sourceFiles);

const buildFiles = [];
for (const dir of BUILD_DIRS) walk(path.resolve(ROOT, dir), buildFiles);

const findings = [];
for (const file of sourceFiles) scanFile(file, true, findings);
for (const file of buildFiles) scanFile(file, false, findings);

// Remove duplicates (same file, line and reason).
const seen = new Set();
const unique = findings.filter((f) => {
  const key = `${f.file}:${f.line}:${f.reason}`;
  if (seen.has(key)) return false;
  seen.add(key);
  return true;
});

const fontCount = countFiles('packages/ui/src/assets/fonts', '.woff2');
const brandCount = countFiles('packages/ui/src/assets/brand', '.svg');
const logoTileCount = countFiles('packages/ui/src/assets/logos', '.svg');
const illustrationCount = countFiles('packages/ui/src/assets/illustrations', '.svg');

console.log('VocalHive asset audit');
console.log(
  `  Local assets: ${fontCount} font files, ${brandCount} brand SVGs, ${logoTileCount} logo tiles, ${illustrationCount} illustrations`,
);
console.log(`  Scanned: ${sourceFiles.length} source files, ${buildFiles.length} build output files`);

if (unique.length === 0) {
  console.log('  Result: PASS — no external font, icon, image, stylesheet or script links.');
  process.exit(0);
}

console.log(`  Result: FAIL — ${unique.length} external asset reference(s):`);
for (const finding of unique) {
  console.log(`    ${finding.file}:${finding.line}  ${finding.reason}`);
}
process.exit(1);
