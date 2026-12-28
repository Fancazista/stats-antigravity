import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

export interface DaemonVersionRecord {
  id: string;
  version: string;
  pid: number | null;
  observedAt: string;
  sourceKind: 'hub' | 'crash';
}

const CRASH_PID_RE = /^crash_(\d+)_/;

function extractHubAllowlist(raw: string): { version: string; pid: number | null } | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return null;
  }

  // Strict allowlist: read ONLY lsVersion and pid; never touch auth/csrf fields.
  const obj = parsed as { lsVersion?: unknown; pid?: unknown };
  const version = typeof obj.lsVersion === 'string' ? obj.lsVersion.trim() : '';
  if (!version) return null;

  const pid =
    typeof obj.pid === 'number' && Number.isInteger(obj.pid) && obj.pid > 0 ? obj.pid : null;

  return { version, pid };
}

export function loadDaemonVersions(
  daemonDirPath: string,
  crashesDirPath: string,
): DaemonVersionRecord[] {
  const records: DaemonVersionRecord[] = [];

  try {
    for (const filename of readdirSync(daemonDirPath)) {
      if (!filename.startsWith('hub_') || !filename.endsWith('.json')) continue;
      const fullPath = join(daemonDirPath, filename);
      let raw: string;
      let observedAt: string;
      try {
        observedAt = statSync(fullPath).mtime.toISOString();
        raw = readFileSync(fullPath, 'utf8');
      } catch {
        continue;
      }

      const fields = extractHubAllowlist(raw);
      if (!fields) continue;

      records.push({
        id: filename,
        version: fields.version,
        pid: fields.pid,
        observedAt,
        sourceKind: 'hub',
      });
    }
  } catch {
  }

  try {
    for (const filename of readdirSync(crashesDirPath)) {
      if (!filename.startsWith('crash_') || !filename.endsWith('.log')) continue;
      const fullPath = join(crashesDirPath, filename);
      let observedAt: string;
      try {
        observedAt = statSync(fullPath).mtime.toISOString();
      } catch {
        continue;
      }

      const pidMatch = CRASH_PID_RE.exec(filename);
      const pid = pidMatch?.[1] ? Number(pidMatch[1]) : null;

      records.push({
        id: filename,
        version: 'crash',
        pid: pid !== null && Number.isSafeInteger(pid) ? pid : null,
        observedAt,
        sourceKind: 'crash',
      });
    }
  } catch {
  }

  return records;
}
