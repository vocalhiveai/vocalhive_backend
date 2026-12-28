#!/usr/bin/env node
/**
 * Wait until every container in a Compose project reports healthy, with a timeout.
 * Usage: node scripts/wait-for-health.mjs [--file docker-compose.dev.yml] [--timeout 240] [--interval 3]
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function parseArgs(argv) {
  const options = { file: null, timeoutSeconds: 240, intervalSeconds: 3, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--file' || arg === '-f') {
      options.file = argv[i + 1] ?? null;
      if (!options.file) throw new Error(`${arg} requires a compose file`);
      i += 1;
    } else if (arg.startsWith('--file=')) {
      options.file = arg.slice('--file='.length);
    } else if (arg === '--timeout') {
      options.timeoutSeconds = Number(argv[i + 1]);
      i += 1;
    } else if (arg.startsWith('--timeout=')) {
      options.timeoutSeconds = Number(arg.slice('--timeout='.length));
    } else if (arg === '--interval') {
      options.intervalSeconds = Number(argv[i + 1]);
      i += 1;
    } else if (arg.startsWith('--interval=')) {
      options.intervalSeconds = Number(arg.slice('--interval='.length));
    } else if (arg === '--help' || arg === '-h') {
      options.help = true;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  if (!Number.isFinite(options.timeoutSeconds) || options.timeoutSeconds <= 0) {
    throw new Error('--timeout must be a positive number of seconds');
  }
  if (!Number.isFinite(options.intervalSeconds) || options.intervalSeconds <= 0) {
    throw new Error('--interval must be a positive number of seconds');
  }
  return options;
}

export function parseComposePs(output) {
  const trimmed = output.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith('[')) {
    const parsed = JSON.parse(trimmed);
    return Array.isArray(parsed) ? parsed : [];
  }
  return trimmed
    .split(/\r?\n/)
    .filter((line) => line.trim().startsWith('{'))
    .map((line) => JSON.parse(line));
}

function containerState(entry) {
  const state = String(entry.State ?? '').toLowerCase();
  const health = String(entry.Health ?? '').toLowerCase();
  const status = String(entry.Status ?? '').toLowerCase();
  if (health === 'healthy') return 'healthy';
  if (health === 'unhealthy') return 'unhealthy';
  if (state === 'exited' || state === 'dead') return state || 'exited';
  if (state === 'running' && !health) return 'healthy';
  if (status.includes('(healthy)')) return 'healthy';
  if (status.includes('(unhealthy)')) return 'unhealthy';
  return health || state || 'starting';
}

export function evaluateServices(entries) {
  const services = entries.map((entry) => ({
    name: entry.Service || entry.Name || 'unknown',
    state: String(entry.State ?? 'unknown'),
    health: String(entry.Health ?? ''),
    status: String(entry.Status ?? ''),
    verdict: containerState(entry),
  }));
  return {
    ready: services.length > 0 && services.every((service) => service.verdict === 'healthy'),
    services,
  };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function composePs(composeFile, cwd) {
  const args = ['compose'];
  if (composeFile) args.push('-f', composeFile);
  args.push('ps', '--format', 'json');
  const result = spawnSync('docker', args, { cwd, encoding: 'utf8' });
  if (result.error) throw new Error(`Could not run docker: ${result.error.message}`);
  if (result.status !== 0) {
    throw new Error(`docker compose ps failed: ${(result.stderr || result.stdout || '').trim()}`);
  }
  return parseComposePs(result.stdout || '');
}

export async function waitForHealth(options = {}) {
  const composeFile = options.composeFile ?? null;
  const cwd = options.cwd ?? process.cwd();
  const timeoutMs = (options.timeoutSeconds ?? 240) * 1000;
  const intervalMs = (options.intervalSeconds ?? 3) * 1000;
  const log = options.log ?? ((line) => console.log(line));
  const started = Date.now();
  let lastLine = '';

  while (true) {
    const entries = composePs(composeFile, cwd);
    const { ready, services } = evaluateServices(entries);
    if (ready) {
      log(`All services healthy: ${services.map((service) => service.name).join(', ')}`);
      return services;
    }
    const summary = services
      .map((service) => `${service.name}=${service.verdict === 'healthy' ? 'healthy' : service.verdict || service.state}`)
      .join(', ');
    if (summary && summary !== lastLine && options.verbose !== false) {
      log(`Waiting for services: ${summary || 'starting containers'}`);
      lastLine = summary;
    }
    if (Date.now() - started >= timeoutMs) {
      const notReady = services
        .filter((service) => service.verdict !== 'healthy')
        .map((service) => `${service.name} (${service.health || service.state || service.status || 'not ready'})`);
      throw new Error(
        `Timed out after ${Math.round(timeoutMs / 1000)}s waiting for healthy services: ${notReady.join(', ') || 'no services found'}`,
      );
    }
    await sleep(intervalMs);
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    console.log('Usage: node scripts/wait-for-health.mjs [--file <compose-file>] [--timeout <seconds>] [--interval <seconds>]');
    return;
  }
  const composeFile = options.file ? path.resolve(options.file) : null;
  await waitForHealth({
    composeFile,
    timeoutSeconds: options.timeoutSeconds,
    intervalSeconds: options.intervalSeconds,
  });
}

const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  main().catch((error) => {
    console.error(`wait-for-health: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  });
}
