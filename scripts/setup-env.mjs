#!/usr/bin/env node
/**
 * Create .env from .env.example with strong generated secrets, or keep an existing .env intact.
 * Usage: node scripts/setup-env.mjs [--force] [--root <dir>] [--quiet]
 */
import { randomBytes } from 'node:crypto';
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = path.resolve(SCRIPT_DIR, '..');

export function parseArgs(argv) {
  const options = { root: DEFAULT_ROOT, force: false, quiet: false, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--force') options.force = true;
    else if (arg === '--quiet' || arg === '-q') options.quiet = true;
    else if (arg === '--help' || arg === '-h') options.help = true;
    else if (arg === '--root') {
      const value = argv[i + 1];
      if (!value) throw new Error('--root requires a directory');
      options.root = path.resolve(value);
      i += 1;
    } else if (arg.startsWith('--root=')) {
      options.root = path.resolve(arg.slice('--root='.length));
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return options;
}

export function parseEnv(content) {
  const map = {};
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const index = trimmed.indexOf('=');
    if (index <= 0) continue;
    const key = trimmed.slice(0, index).trim();
    let value = trimmed.slice(index + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    map[key] = value;
  }
  return map;
}

function setEnvValue(content, key, value) {
  const pattern = new RegExp(`^${key}=.*$`, 'm');
  const line = `${key}=${value}`;
  if (pattern.test(content)) return content.replace(pattern, () => line);
  return `${content.replace(/\s*$/, '')}\n${line}\n`;
}

function isUsableValue(value) {
  return typeof value === 'string' && value.trim().length > 0 && !value.trim().startsWith('replace-with');
}

/** Replace every secret placeholder with a fresh strong random value. */
export function generateEnvContent(template) {
  const values = {
    POSTGRES_PASSWORD: randomBytes(24).toString('hex'),
    REDIS_PASSWORD: randomBytes(24).toString('hex'),
    JWT_ACCESS_SECRET: randomBytes(48).toString('base64url'),
    JWT_REFRESH_SECRET: randomBytes(48).toString('base64url'),
    ENCRYPTION_KEY: randomBytes(32).toString('base64'),
    SETUP_TOKEN: randomBytes(32).toString('base64url'),
  };
  let content = template;
  for (const [key, value] of Object.entries(values)) content = setEnvValue(content, key, value);

  const map = parseEnv(content);
  const user = encodeURIComponent(map.POSTGRES_USER || 'vocalhive');
  const password = encodeURIComponent(map.POSTGRES_PASSWORD);
  const database = encodeURIComponent(map.POSTGRES_DB || 'vocalhive');
  const port = map.POSTGRES_PORT || '5432';
  content = setEnvValue(content, 'DATABASE_URL', `postgres://${user}:${password}@localhost:${port}/${database}`);

  const redisPassword = encodeURIComponent(map.REDIS_PASSWORD);
  const redisPort = map.REDIS_PORT || '6379';
  content = setEnvValue(content, 'REDIS_URL', `redis://:${redisPassword}@localhost:${redisPort}`);
  return { content, values };
}

function writePrivateFile(filePath, content) {
  writeFileSync(filePath, content, { encoding: 'utf8', mode: 0o600 });
  try {
    chmodSync(filePath, 0o600);
  } catch {
    // Some filesystems (for example Windows mounts on WSL) do not support chmod.
  }
}

export function prepareEnv(options) {
  const { root, force, quiet } = options;
  const templatePath = path.join(root, '.env.example');
  const envPath = path.join(root, '.env');
  const tokenPath = path.join(root, '.setup-token');
  if (!existsSync(templatePath)) throw new Error(`Missing template: ${templatePath}`);

  let created = false;
  let token;
  let envContent;
  let message;

  if (existsSync(envPath) && !force) {
    envContent = readFileSync(envPath, 'utf8');
    const map = parseEnv(envContent);
    token = isUsableValue(map.SETUP_TOKEN) ? map.SETUP_TOKEN.trim() : null;
    if (token) writePrivateFile(tokenPath, `${token}\n`);
    message = 'Kept existing .env unchanged (use --force to generate new secrets).';
    if (!token) {
      message += '\nSETUP_TOKEN is missing or still a placeholder. Run with --force or set it in .env.';
    }
  } else {
    const generated = generateEnvContent(readFileSync(templatePath, 'utf8'));
    envContent = generated.content;
    token = generated.values.SETUP_TOKEN;
    writePrivateFile(envPath, envContent);
    writePrivateFile(tokenPath, `${token}\n`);
    created = true;
    message = [
      force && existsSync(envPath)
        ? 'Regenerated .env with new random secrets (values not shown).'
        : 'Created .env from .env.example with random secrets (values not shown).',
      'Keys generated: POSTGRES_PASSWORD, REDIS_PASSWORD, JWT_ACCESS_SECRET, JWT_REFRESH_SECRET, ENCRYPTION_KEY, SETUP_TOKEN.',
      'Wrote .setup-token (mode 0600, gitignored).',
    ].join('\n');
  }

  const map = parseEnv(envContent);
  const webUrl = (map.WEB_URL || 'http://localhost:3000').replace(/\/+$/, '');
  if (!quiet) {
    console.log(message);
    if (token) {
      console.log(`Setup token: ${token}`);
      console.log(`Installation Wizard: ${webUrl}/setup?token=${token}`);
    }
  }
  return { root, envPath, tokenPath, created, token, webUrl };
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    console.log('Usage: node scripts/setup-env.mjs [--force] [--root <dir>] [--quiet]');
    console.log('Creates .env from .env.example with strong random secrets; keeps an existing .env unless --force.');
    return;
  }
  prepareEnv(options);
}

const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  try {
    main();
  } catch (error) {
    console.error(`setup-env: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
