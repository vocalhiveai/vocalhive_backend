#!/usr/bin/env node
/**
 * Generate docs/mobile-coverage.md from the coverage map in packages/contracts.
 * Run: pnpm docs:coverage (build @vocalhive/contracts first).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mobileCoverage } from '../packages/contracts/dist/coverage.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EXPECTED = { '6.2': 11, '6.3': 11, '6.4': 13, '6.5': 11 };

const sections = [
  ['6.2', 'Vocalhive mobile app → Super Admin'],
  ['6.3', 'Vocal Studio and Music Distribution → Super Admin'],
  ['6.4', 'Mixhive → Super Admin'],
  ['6.5', 'Mobile menus and submenus → Super Admin'],
];

for (const [section, count] of Object.entries(EXPECTED)) {
  const rows = mobileCoverage.filter((row) => row.section === section);
  if (rows.length !== count) {
    throw new Error(`Coverage map section ${section} has ${rows.length} rows; expected ${count}`);
  }
}
for (const row of mobileCoverage) {
  if (row.routes.length === 0) throw new Error(`Coverage row "${row.family}" has no route`);
  for (const route of row.routes) {
    if (!route.startsWith('/')) throw new Error(`Invalid route "${route}" in "${row.family}"`);
  }
}

const lines = [
  '# Mobile coverage map',
  '',
  'Generated from `packages/contracts/src/coverage.ts` by `scripts/mobile-coverage.mjs`. Do not edit by hand; run `pnpm docs:coverage` after changing the coverage map.',
  '',
  `Total rows: ${mobileCoverage.length}. Sections: 6.2 (${EXPECTED['6.2']}), 6.3 (${EXPECTED['6.3']}), 6.4 (${EXPECTED['6.4']}), 6.5 (${EXPECTED['6.5']}).`,
  '',
];

for (const [section, title] of sections) {
  lines.push(`## Section ${section} — ${title}`, '');
  lines.push('| Screen family | Codes | Super Admin route(s) |');
  lines.push('|---|---|---|');
  for (const row of mobileCoverage.filter((item) => item.section === section)) {
    const routes = row.routes.map((route) => `\`${route}\``).join(', ');
    lines.push(`| ${row.family.replace(/\|/g, '\\|')} | ${row.codes.replace(/\|/g, '\\|')} | ${routes} |`);
  }
  lines.push('');
}

lines.push(
  '## Verification',
  '',
  '- Every row of sections 6.2–6.5 is mapped to at least one console route.',
  '- For each row, the mapped route opens with demo data and at least one record or configuration control.',
  '- Static routes are checked by `pnpm --filter @vocalhive/contracts test` (navigation) and by loading each page in the browser during the final coverage audit.',
  '',
);

mkdirSync(path.join(ROOT, 'docs'), { recursive: true });
writeFileSync(path.join(ROOT, 'docs', 'mobile-coverage.md'), `${lines.join('\n')}\n`, 'utf8');
console.log(`Wrote docs/mobile-coverage.md (${mobileCoverage.length} rows)`);
