import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { repoRoot } from '@vocalhive/db';

/** Read the local brand mark used by notification and report emails. */
export function localLogo(): Buffer | null {
  for (const candidate of [
    join(repoRoot, 'apps', 'web', 'public', 'assets', 'brand', 'vocalhive-logo-mark.svg'),
    join(process.cwd(), 'apps', 'web', 'public', 'assets', 'brand', 'vocalhive-logo-mark.svg'),
  ]) {
    if (existsSync(candidate)) return readFileSync(candidate);
  }
  return null;
}

/** Build a simple branded email with a CID logo (no remote asset host). */
export function brandedEmailHtml(input: { title: string; body: string; footer?: string }): {
  html: string;
  attachments: Array<{ filename: string; content: Buffer; contentType: string; cid: string }>;
} {
  const logo = localLogo();
  const attachments = logo
    ? [{ filename: 'vocalhive-logo.svg', content: logo, contentType: 'image/svg+xml', cid: 'vocalhive-logo' }]
    : [];
  const image = logo ? '<img src="cid:vocalhive-logo" alt="VocalHive" width="44" height="44" style="display:block;margin-bottom:12px" />' : '';
  const html = `<!doctype html>
<html><body style="margin:0;padding:24px;background:#f4f6fc;font-family:Arial,sans-serif;color:#0f1f3d">
  <div style="max-width:620px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f3;border-radius:14px;padding:28px">
    ${image}
    <h1 style="margin:0 0 12px;font-size:20px;color:#0f1f3d">${escapeHtml(input.title)}</h1>
    <div style="font-size:14px;line-height:1.6;color:#334155">${escapeHtml(input.body).replace(/\n/g, '<br />')}</div>
    <p style="margin:24px 0 0;font-size:12px;color:#64748b">${escapeHtml(input.footer ?? 'VocalHive Super Admin')}</p>
  </div>
</body></html>`;
  return { html, attachments };
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
