import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { logError } from './log.ts';

const MAX_APP_HTML_BYTES = 10 * 1024 * 1024;

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function fallbackHtml(reason: string): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Stats</title>
  <style>
    body {
      margin: 0;
      padding: 24px;
      font-family: var(--font-sans, system-ui, -apple-system, sans-serif);
      background: var(--color-background-primary, #111317);
      color: var(--color-text-primary, #e6e8ec);
      line-height: 1.5;
    }
    .card {
      max-width: 560px;
      padding: 20px;
      border-radius: 10px;
      background: var(--color-background-secondary, #1a1d24);
      border: 1px solid var(--color-border-primary, #2b303b);
    }
    h1 { margin: 0 0 8px; font-size: 16px; }
    p { margin: 8px 0; font-size: 13px; color: var(--color-text-secondary, #a8b0bf); }
    code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; }
  </style>
</head>
<body>
  <div class="card">
    <h1>Stats UI not built</h1>
    <p>${escapeHtml(reason)}</p>
    <p>Build the UI bundle with <code>bun run build:ui</code> or set <code>--ui-html=&lt;path&gt;</code> / <code>STATS_APP_HTML</code>.</p>
  </div>
</body>
</html>`;
}

function resolveUiHtmlPath(explicitPath?: string): { path: string | null; reason: string } {
  const configured = explicitPath ?? (process.env.STATS_APP_HTML?.trim() || undefined);
  if (configured) {
    const resolved = resolve(configured);
    if (existsSync(resolved)) {
      return { path: resolved, reason: '' };
    }
    return { path: null, reason: `Configured UI HTML file not found: ${resolved}` };
  }

  const baseDirs = new Set<string>([import.meta.dir]);
  const argv1 = process.argv[1];
  if (argv1) baseDirs.add(dirname(resolve(argv1)));

  const candidates = new Set<string>();
  for (const dir of baseDirs) {
    candidates.add(join(dir, 'app.html'));
    candidates.add(join(dir, 'dist', 'app.html'));
    candidates.add(resolve(dir, '../../../dist/app.html'));
  }

  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return { path: candidate, reason: '' };
    }
  }

  return {
    path: null,
    reason: `Could not locate dist/app.html (checked: ${Array.from(candidates).join(', ')}).`,
  };
}

export function loadAppHtml(explicitPath?: string): string {
  const { path, reason } = resolveUiHtmlPath(explicitPath);
  if (!path) {
    logError(reason);
    return fallbackHtml(reason);
  }

  try {
    const html = readFileSync(path, 'utf8');
    const byteLength = Buffer.byteLength(html, 'utf8');
    if (byteLength === 0) {
      const msg = `UI HTML file is empty: ${path}`;
      logError(msg);
      return fallbackHtml(msg);
    }
    if (byteLength > MAX_APP_HTML_BYTES) {
      const msg = `UI HTML file exceeds 10 MiB limit (${byteLength} bytes): ${path}`;
      logError(msg);
      return fallbackHtml(msg);
    }
    return html;
  } catch (err) {
    const msg = `Failed to read UI HTML file ${path}: ${err instanceof Error ? err.message : String(err)}`;
    logError(msg);
    return fallbackHtml(msg);
  }
}
