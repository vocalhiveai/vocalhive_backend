/**
 * Copies packages/ui/src/assets into dist/assets so package consumers
 * (for example the Next.js web app) can import fonts, brand marks and illustrations.
 */
import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const pkgRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = path.join(pkgRoot, 'src', 'assets');
const target = path.join(pkgRoot, 'dist', 'assets');

if (!existsSync(source)) {
  console.log('No UI assets found to copy.');
  process.exit(0);
}

rmSync(target, { recursive: true, force: true });
mkdirSync(path.dirname(target), { recursive: true });
cpSync(source, target, { recursive: true });
console.log('Copied @vocalhive/ui assets to dist/assets');
