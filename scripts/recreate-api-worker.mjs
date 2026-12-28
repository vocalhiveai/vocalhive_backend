#!/usr/bin/env node
/**
 * Rebuild and recreate the production api and worker containers, then reload nginx.
 * Usage: node scripts/recreate-api-worker.mjs [--no-build] [--help]
 *
 * Nginx resolves the api host name when it starts. Recreating api gives it a new IP address,
 * so nginx must reload after the new container is healthy. This script verifies the result
 * through nginx before it exits.
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const skipBuild = args.includes('--no-build');
const help = args.includes('--help') || args.includes('-h');

if (help) {
  console.log(`Usage: pnpm stack:recreate [-- --no-build]

Builds and recreates the production api and worker containers, waits for all
services to be healthy, reloads nginx so it resolves the new api address, and
checks API health through nginx.

  --no-build   Recreate the containers without rebuilding the images.
  --help       Show this help.`);
  process.exit(0);
}

function run(command, commandArgs, options = {}) {
  const result = spawnSync(command, commandArgs, {
    cwd: ROOT,
    encoding: 'utf8',
    stdio: options.capture ? 'pipe' : 'inherit',
    ...options,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    const detail = options.capture ? (result.stderr || result.stdout || '').trim() : '';
    throw new Error(
      `Command failed (${result.status}): ${command} ${commandArgs.join(' ')}${detail ? `\n${detail}` : ''}`,
    );
  }
  return result.stdout ?? '';
}

function nginxPort() {
  try {
    const output = run('docker', ['compose', 'port', 'nginx', '80'], { capture: true }).trim();
    const firstLine = output.split(/\r?\n/)[0] ?? '';
    const match = firstLine.match(/:(\d+)$/);
    if (match) return match[1];
  } catch {
    // Fall back to the default Compose port below.
  }
  return process.env.HTTP_PORT?.trim() || '80';
}

async function waitForApiThroughNginx(port) {
  const url = `http://127.0.0.1:${port}/api/v1/admin/health`;
  let lastError = 'no response';
  for (let attempt = 1; attempt <= 20; attempt += 1) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
      if (response.ok) {
        console.log(`API health through nginx: HTTP ${response.status} (${url})`);
        return;
      }
      lastError = `HTTP ${response.status}`;
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error(`API health through nginx failed after reload: ${lastError} (${url})`);
}

async function main() {
  if (!skipBuild) {
    console.log('Building api and worker images...');
    run('docker', ['compose', 'build', 'api', 'worker']);
  } else {
    console.log('Skipping image build (--no-build).');
  }

  console.log('Recreating api and worker...');
  run('docker', ['compose', 'up', '-d', '--no-deps', '--force-recreate', 'api', 'worker']);

  console.log('Waiting for services to be healthy...');
  run(process.execPath, ['scripts/wait-for-health.mjs', '--timeout', '180']);

  console.log('Reloading nginx to refresh the api address...');
  run('docker', ['compose', 'exec', '-T', 'nginx', 'nginx', '-t']);
  run('docker', ['compose', 'exec', '-T', 'nginx', 'nginx', '-s', 'reload']);

  await waitForApiThroughNginx(nginxPort());
  console.log('Done: api, worker and nginx are ready.');
}

main().catch((error) => {
  console.error(`ERROR: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
